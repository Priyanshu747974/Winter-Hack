"""Hindi voice warnings and voice hazard reports (v0.3)."""

from datetime import UTC, datetime

from fastapi import APIRouter, Request, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse

from app.api.deps import (
    AudioStoreDep,
    CurrentRiderDep,
    DbDep,
    RiskServiceDep,
    SettingsDep,
    VoiceDep,
    get_rate_limiter,
    rate_limit,
)
from app.core.errors import NotFoundError, ValidationFailedError
from app.integrations.aws.audio_storage import LocalAudioStore, valid_audio_id
from app.repositories import safety_repo
from app.schemas.hazard import HazardCreate, HazardOut, ReportSource
from app.schemas.voice import (
    CategoryCandidate,
    HazardParseOut,
    ObstacleAlertIn,
    PhraseOut,
    SpokenText,
    TranscriptIn,
    VoiceHazardOut,
    VoiceHazardSubmit,
    VoiceWarningRequest,
    VoiceWarningResponse,
)
from app.services import hazard_service, speech_service
from app.services.risk_service import resolve_location
from app.services.voice_phrases import CATEGORY_LABELS, PHRASES, confirmation_text, obstacle_alert_text

router = APIRouter(prefix="/voice", tags=["voice (v0.3)"])


def _in_coverage(settings, lat: float, lon: float) -> None:
    min_lat, max_lat, min_lon, max_lon = settings.routing_coverage_bbox
    if not (min_lat <= lat <= max_lat and min_lon <= lon <= max_lon):
        raise ValidationFailedError("Location is outside the supported service area")


@router.post(
    "/warnings",
    response_model=VoiceWarningResponse,
    summary="Hindi voice warnings for the current risk",
    dependencies=[rate_limit("voice_per_min")],
)
async def voice_warnings(
    body: VoiceWarningRequest,
    rider: CurrentRiderDep,
    db: DbDep,
    settings: SettingsDep,
    voice: VoiceDep,
    risk: RiskServiceDep,
) -> VoiceWarningResponse:
    """Picks warnings from risk scores the backend already produces. Give `scores` (from
    /risk or /route/alternatives), or `zone`, or `lat`+`lon` to have the current risk
    computed. Warnings given to this rider within the cooldown are listed in `suppressed`."""
    language = (
        (body.language.value if body.language else None) or rider.language or settings.voice.default_language
    )
    ride_risk = level = None
    if body.scores is not None:
        scores, source = body.scores.model_dump(), "client"
    elif body.zone or (body.lat is not None and body.lon is not None):
        loc = resolve_location(body.zone, body.lat, body.lon)
        a = await risk.current(loc, rider.riding_speed_kmh)
        scores, source, ride_risk, level = dict(a.scores), "computed", a.ride_risk, a.level.value
    elif body.route_level is not None:
        scores, source = {}, "client"
    else:
        raise ValidationFailedError("Give 'scores', 'zone', 'lat'+'lon', or 'route_level'")
    if ride_risk is None and scores:
        ride_risk = max(scores.values())
    now = datetime.now(UTC)
    warnings, suppressed = await run_in_threadpool(
        voice.build_warnings,
        db,
        rider.id,
        scores,
        body.route_level.value if body.route_level else None,
        language,
        body.include_audio,
        now,
        body.lat,
        body.lon,
    )
    return VoiceWarningResponse(
        risk_source=source, ride_risk=ride_risk, level=level, warnings=warnings, suppressed=suppressed
    )


@router.get("/phrases", response_model=list[PhraseOut], summary="Fixed phrases and their cached audio")
def phrases(voice: VoiceDep, language: str = "hi") -> list[PhraseOut]:
    """Lists the fixed phrases. `audio` is set only for phrases already in the cache
    (run `python -m app.scripts.pregenerate_voice`); this endpoint never calls Polly."""
    if language not in ("hi", "en"):
        raise ValidationFailedError("language must be 'hi' or 'en'")
    out = []
    for key, p in PHRASES.items():
        audio = voice.audio_for(p.text(language), language, generate=False)
        out.append(
            PhraseOut(
                key=key,
                text=p.text(language),
                language=language,
                audio=audio,
                fallback=None if audio else "speech_synthesis",
            )
        )
    return out


@router.get(
    "/audio/{audio_id}.mp3",
    response_class=FileResponse,
    summary="Play stored audio (local storage only)",
    responses={200: {"content": {"audio/mpeg": {}}}},
)
def audio_file(audio_id: str, store: AudioStoreDep) -> FileResponse:
    if not isinstance(store, LocalAudioStore) or not valid_audio_id(audio_id) or not store.exists(audio_id):
        raise NotFoundError("Audio not found")
    return FileResponse(
        store.path(audio_id), media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=86400"}
    )


@router.post(
    "/hazard-report/parse",
    response_model=HazardParseOut,
    summary="Suggest a hazard category from a transcript (saves nothing)",
    dependencies=[rate_limit("voice_per_min")],
)
def parse_hazard(
    body: TranscriptIn, rider: CurrentRiderDep, settings: SettingsDep, voice: VoiceDep
) -> HazardParseOut:
    """Step 1 of a voice report. Speech-to-text happens on the device; send the text.
    The answer is only a suggestion: show it to the rider to confirm or correct."""
    _in_coverage(settings, body.lat, body.lon)
    result = speech_service.classify(body.transcript)
    language = rider.language or "hi"
    return HazardParseOut(
        transcript=body.transcript,
        suggested_category=result.category,
        confidence=result.confidence,
        matched=result.matched,
        alternatives=[
            CategoryCandidate(category=c, label_hi=CATEGORY_LABELS[c][0], matched=m)
            for c, m in result.alternatives
        ],
        confirmation=voice.speak("hazard_confirm", confirmation_text(result.category, language), language),
        lat=body.lat,
        lon=body.lon,
    )


@router.post(
    "/hazard-report",
    response_model=VoiceHazardOut,
    status_code=status.HTTP_201_CREATED,
    summary="Save a rider-confirmed voice hazard report",
    dependencies=[rate_limit("voice_per_min")],
)
def submit_voice_hazard(
    body: VoiceHazardSubmit, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, voice: VoiceDep
) -> VoiceHazardOut:
    """Step 2. Requires `confirmed: true`. Saved through the existing hazard reporting
    (same table, same expiry rules, visible in /hazards/nearby) with source `voice`."""
    if not body.confirmed:
        raise ValidationFailedError("The rider must confirm the category before the report is saved")
    _in_coverage(settings, body.lat, body.lon)
    if body.session_id is not None:
        s = safety_repo.get_session(db, body.session_id)
        if s is None or s.rider_id != rider.id:
            raise NotFoundError(f"Safety session {body.session_id} not found")
    suggested = speech_service.classify(body.transcript).category
    hazard = hazard_service.create_report(
        db,
        HazardCreate(
            rider_id=rider.id,
            type=body.category,
            severity=body.severity,
            lat=body.lat,
            lon=body.lon,
            note=body.transcript[:280],
            source=ReportSource.voice,
        ),
        settings,
    )
    language = rider.language or "hi"
    return VoiceHazardOut(
        hazard=HazardOut.model_validate(hazard),
        corrected=body.category.value != suggested,
        suggested_category=suggested,
        confirmation=voice.phrase("hazard_saved", language),
    )


@router.post(
    "/obstacle-alert",
    response_model=SpokenText,
    summary="Spoken Hindi/English warning for a detected or nearby obstacle",
)
def obstacle_alert(
    body: ObstacleAlertIn,
    request: Request,
    settings: SettingsDep,
    voice: VoiceDep,
) -> SpokenText:
    """Returns spoken audio (Amazon Polly when enabled, otherwise browser speech fallback)."""
    client = request.client.host if request.client else "unknown"
    get_rate_limiter(request).check(
        f"obstacle_alert:{client}", settings.rate_limits.voice_per_min, 60.0
    )
    text = obstacle_alert_text(
        body.category, body.distance_m, body.language.value, low_visibility=body.low_visibility
    )
    key = f"obstacle_{body.category}_{'lowvis' if body.low_visibility else 'std'}"
    return voice.speak(key, text, body.language.value, with_audio=True)
