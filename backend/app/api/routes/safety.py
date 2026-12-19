"""Safety sessions, check-ins and location updates (v0.3).

Night Rider is a safety monitoring and escalation assistant, not an emergency
service: inactivity or a missed check-in is a *possible* concern, never proof."""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, status

from app.api.deps import CurrentRiderDep, DbDep, SettingsDep, SnsDep, VoiceDep, rate_limit
from app.core.errors import NotFoundError
from app.models import SafetyCheckin, SafetySession
from app.repositories import safety_repo
from app.schemas.safety import (
    AuditEventOut,
    CheckinOut,
    LocationUpdate,
    LocationUpdateOut,
    PauseIn,
    SessionOut,
    SessionStart,
)
from app.services import checkin_service, inactivity_service
from app.services import safety_session_service as sessions
from app.services.voice_service import VoiceService

router = APIRouter(prefix="/safety", tags=["rider safety (v0.3)"])


def now_utc() -> datetime:
    return datetime.now(UTC)


def checkin_out(
    c: SafetyCheckin | None, voice: VoiceService | None, language: str = "hi"
) -> CheckinOut | None:
    if c is None:
        return None
    out = CheckinOut.model_validate(c)
    if c.status in ("prompted", "reminded", "escalated") and c.responded_at is None:
        key = "checkin_prompt" if c.status == "prompted" else "checkin_reminder"
        if voice is not None:
            spoken = voice.phrase(key, language)
            out.message, out.prompt_audio = spoken.text, spoken.audio
    return out


def session_out(
    db, s: SafetySession, voice: VoiceService | None, settings, language: str = "hi"
) -> SessionOut:
    open_c = safety_repo.open_checkin(db, s.id)
    if open_c is None:
        pending = [c for c in safety_repo.pending_checkins_for_rider(db, s.rider_id) if c.session_id == s.id]
        open_c = pending[0] if pending else None
    contacts = safety_repo.notifiable_contacts(db, s.rider_id, "missed_checkin", settings.notify.sms_enabled)
    warnings = []
    if s.status != "ended":
        if s.consent_notify_at is None:
            warnings.append(
                "Contact notification is off for this session: nobody will be alerted if you do not respond."
            )
        elif not contacts:
            warnings.append("No verified trusted contact: nobody will be alerted if you do not respond.")
    base = {c.name: getattr(s, c.name) for c in SafetySession.__table__.columns}
    return SessionOut(
        **base,
        open_checkin=checkin_out(open_c, voice, language),
        notifiable_contacts=len(contacts),
        warnings=warnings,
    )


@router.post(
    "/sessions",
    response_model=SessionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Start a safety session",
)
def start_session(
    body: SessionStart, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, voice: VoiceDep
) -> SessionOut:
    """Needs `consent_location: true`. The first check-in is due after the configured
    interval (60 minutes by default)."""
    s = sessions.start(db, rider, body, now_utc(), settings)
    return session_out(db, s, voice, settings, rider.language)


@router.get("/sessions/active", response_model=SessionOut, summary="The rider's open session")
def active_session(rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, voice: VoiceDep) -> SessionOut:
    s = safety_repo.open_session(db, rider.id)
    if s is None:
        raise NotFoundError("No open safety session")
    return session_out(db, s, voice, settings, rider.language)


@router.get("/sessions/{session_id}", response_model=SessionOut, summary="Session status")
def get_session(
    session_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, voice: VoiceDep
) -> SessionOut:
    return session_out(db, sessions.get_owned(db, rider, session_id), voice, settings, rider.language)


@router.post("/sessions/{session_id}/pause", response_model=SessionOut, summary="Pause monitoring")
def pause_session(
    session_id: uuid.UUID,
    body: PauseIn,
    rider: CurrentRiderDep,
    db: DbDep,
    settings: SettingsDep,
    sns: SnsDep,
    voice: VoiceDep,
) -> SessionOut:
    s = sessions.pause(db, rider, session_id, body.minutes, "paused", now_utc(), settings, sns)
    return session_out(db, s, voice, settings, rider.language)


@router.post("/sessions/{session_id}/break", response_model=SessionOut, summary="Report taking a break")
def take_break(
    session_id: uuid.UUID,
    body: PauseIn,
    rider: CurrentRiderDep,
    db: DbDep,
    settings: SettingsDep,
    sns: SnsDep,
    voice: VoiceDep,
) -> SessionOut:
    s = sessions.pause(db, rider, session_id, body.minutes, "on_break", now_utc(), settings, sns)
    return session_out(db, s, voice, settings, rider.language)


@router.post("/sessions/{session_id}/resume", response_model=SessionOut, summary="Resume monitoring")
def resume_session(
    session_id: uuid.UUID,
    rider: CurrentRiderDep,
    db: DbDep,
    settings: SettingsDep,
    sns: SnsDep,
    voice: VoiceDep,
) -> SessionOut:
    s = sessions.resume(db, rider, session_id, now_utc(), settings, sns)
    return session_out(db, s, voice, settings, rider.language)


@router.post("/sessions/{session_id}/end", response_model=SessionOut, summary="End the session")
def end_session(
    session_id: uuid.UUID,
    rider: CurrentRiderDep,
    db: DbDep,
    settings: SettingsDep,
    sns: SnsDep,
    voice: VoiceDep,
) -> SessionOut:
    s = sessions.end(db, rider, session_id, now_utc(), settings, sns)
    return session_out(db, s, voice, settings, rider.language)


@router.get("/sessions/{session_id}/events", response_model=list[AuditEventOut], summary="Audit trail")
def session_events(session_id: uuid.UUID, rider: CurrentRiderDep, db: DbDep) -> list:
    sessions.get_owned(db, rider, session_id)
    return safety_repo.audit_for_session(db, session_id)


@router.post(
    "/location-update",
    response_model=LocationUpdateOut,
    summary="Send location and movement",
    dependencies=[rate_limit("location_per_min")],
)
def location_update(
    body: LocationUpdate, rider: CurrentRiderDep, db: DbDep, settings: SettingsDep, voice: VoiceDep
) -> LocationUpdateOut:
    """Only the latest location is kept. Long stillness while the session is active
    starts an "are you safe?" check-in; it never alerts anyone by itself."""
    now = now_utc()
    s, accepted, moved, note, started = sessions.location_update(db, rider, body, now, settings)
    minutes = inactivity_service.stationary_minutes(s, now)
    open_c = safety_repo.open_checkin(db, s.id)
    return LocationUpdateOut(
        session_id=s.id,
        session_status=s.status,
        accepted=accepted,
        moved=moved,
        stationary_min=round(minutes, 1) if minutes is not None else None,
        inactivity_threshold_min=settings.safety.inactivity_threshold_min,
        concern="possible_inactivity"
        if started or (open_c is not None and open_c.kind == "inactivity" and open_c.status != "scheduled")
        else "none",
        open_checkin=checkin_out(open_c, voice, rider.language),
        note=note,
    )


@router.get("/checkins/pending", response_model=list[CheckinOut], summary="Check-ins waiting for the rider")
def pending_checkins(rider: CurrentRiderDep, db: DbDep, voice: VoiceDep) -> list[CheckinOut]:
    """Poll this every ~30 s while a session is open. Each item carries the Hindi prompt
    and its audio."""
    return [
        checkin_out(c, voice, rider.language) for c in safety_repo.pending_checkins_for_rider(db, rider.id)
    ]


@router.post("/checkins/{checkin_id}/confirm", response_model=CheckinOut, summary="Confirm 'I am safe'")
def confirm_checkin(
    checkin_id: uuid.UUID,
    rider: CurrentRiderDep,
    db: DbDep,
    settings: SettingsDep,
    sns: SnsDep,
    voice: VoiceDep,
) -> CheckinOut:
    """Idempotent. If contacts were already alerted, they get one 'rider is safe' message."""
    c = safety_repo.get_checkin(db, checkin_id)
    if c is None:
        raise NotFoundError(f"Check-in {checkin_id} not found")
    s = sessions.get_owned(db, rider, c.session_id, lock=True)
    c = checkin_service.confirm(db, s, checkin_id, now_utc(), settings, sns)
    out = checkin_out(c, None)
    thanks = voice.phrase("checkin_thanks", rider.language)
    out.message, out.prompt_audio = thanks.text, thanks.audio
    return out
