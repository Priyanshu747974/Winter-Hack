"""Application settings.

All configuration comes from environment variables (or a local `.env` file).
Nothing secret is hard-coded here: database credentials, API keys and so on
must be provided through the environment.

Risk thresholds are configurable too. Nested values use a double underscore,
for example:  RISK__FOG__RED_BELOW_M=150
"""

from functools import lru_cache

from pydantic import BaseModel, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


# --------------------------------------------------------------------------- #
# Risk thresholds (first version, NOT scientifically validated).
# See ARCHITECTURE.md section 7 and backend/README.md "Scoring methodology".
# --------------------------------------------------------------------------- #
class FogThresholds(BaseModel):
    clear_m: float = 1000.0  # at or above this visibility the fog score is 0
    amber_below_m: float = 500.0  # moderate fog starts (IMD)
    red_below_m: float = 200.0  # dense fog starts (IMD)
    max_below_m: float = 50.0  # very dense fog -> score 100


class ChillThresholds(BaseModel):
    riding_speed_kmh: float = 30.0  # default speed added to the wind
    comfortable_c: float = 10.0  # feels-like at or above this -> score 0
    amber_below_c: float = 5.0
    red_below_c: float = 0.0
    max_below_c: float = -10.0


class IceThresholds(BaseModel):
    freeze_c: float = 1.0  # air temperature at or below which ice can form
    watch_c: float = 3.0  # between freeze_c and watch_c ice is "possible"
    hard_freeze_c: float = -2.0  # wet road at or below this -> near-max score
    wet_rain_6h_mm: float = 0.2  # rain in previous 6 h that counts as "wet"
    humid_pct: float = 90.0
    hill_grade_pct: float = 6.0  # grade above which a road counts as a slope
    hill_elevation_m: float = 1000.0  # elevation above which hill mode turns on


class SnowThresholds(BaseModel):
    red_above_cm_h: float = 0.5
    max_at_cm_h: float = 2.0
    freezing_level_margin_m: float = 100.0


class AirThresholds(BaseModel):
    clean_below: float = 60.0  # PM2.5 µg/m³ at or below -> score 0
    amber_from: float = 150.0
    red_above: float = 250.0
    max_at: float = 400.0


class LevelBands(BaseModel):
    amber_from: int = 35  # 0-34 green
    red_from: int = 70  # 35-69 amber, 70-100 red


class RiskThresholds(BaseModel):
    fog: FogThresholds = Field(default_factory=FogThresholds)
    chill: ChillThresholds = Field(default_factory=ChillThresholds)
    ice: IceThresholds = Field(default_factory=IceThresholds)
    snow: SnowThresholds = Field(default_factory=SnowThresholds)
    air: AirThresholds = Field(default_factory=AirThresholds)
    levels: LevelBands = Field(default_factory=LevelBands)


# --------------------------------------------------------------------------- #
# Voice and rider safety (added in v0.3). Nested env vars use "__", e.g.
#   VOICE__FOG_MIN=70   SAFETY__CHECKIN_INTERVAL_MIN=60   NOTIFY__MAX_ATTEMPTS=3
# --------------------------------------------------------------------------- #
class VoiceSettings(BaseModel):
    # A hazard score at or above its threshold produces a spoken warning.
    fog_min: int = 70
    chill_min: int = 35
    ice_min: int = 70
    snow_min: int = 70
    air_min: int = 35
    route_warn_level: str = "red"  # a chosen route at this level (or worse) gets a warning
    max_warnings: int = 2  # per request, most severe first
    cooldown_min: int = 10  # same warning for the same rider is not repeated inside this
    default_language: str = "hi"


class SafetySettings(BaseModel):
    checkin_interval_min: float = 60.0  # periodic "are you safe?" confirmation
    response_window_min: float = 5.0  # prompt -> reminder
    reminder_window_min: float = 5.0  # reminder -> escalation
    inactivity_threshold_min: float = 20.0  # no movement this long = possible concern
    movement_distance_m: float = 75.0  # moved further than this from the anchor point = moving
    movement_speed_kmh: float = 5.0  # reported speed at or above this = moving
    max_location_accuracy_m: float = 100.0  # worse fixes are not used to judge movement
    max_pause_min: int = 120
    max_break_min: int = 60
    # "apscheduler": in-process job (local / one instance); "external": something else
    # (EventBridge Scheduler) calls POST /internal/safety/sweep; "off": nothing runs.
    scheduler: str = "apscheduler"
    sweep_interval_s: int = 30
    stale_sending_min: int = 10  # a notification stuck in "sending" this long is retried
    consent_version: str = "v1"
    retention_days_events: int = 30  # detections, voice warnings, old session locations
    retention_days_audit: int = 180  # audit trail and notification records


class NotificationSettings(BaseModel):
    max_contacts: int = 3
    max_attempts: int = 3
    retry_backoff_s: int = 60  # doubled after each failed attempt
    sms_enabled: bool = False  # SMS to Indian numbers needs DLT registration; email is the default
    # Set only after the sender ID and templates are registered; production refuses SMS without it.
    sms_dlt_registered: bool = False
    mock_auto_confirm: bool = True  # MOCK mode: new email contacts count as confirmed at once
    send_all_clear: bool = True  # tell contacts when the rider confirms after an escalation


class RateLimits(BaseModel):
    """Limits kept in this process, so they apply per app instance (see core/rate_limit.py)."""

    location_per_min: int = 30
    voice_per_min: int = 20
    detection_per_min: int = 60
    contact_test_per_hour: int = 5
    contact_add_per_hour: int = 10  # each one makes AWS send a confirmation email
    hazard_per_min: int = 20
    alert_per_hour: int = 30
    # Without sign-in: per address. Mobile networks put many riders behind one address.
    token_claim_per_hour: int = 10
    signup_per_ip_per_hour: int = 60
    login_per_ip_per_hour: int = 120
    obstacle_per_ip_per_min: int = 60
    # Sign-in attempts for one phone number, whatever address they come from.
    login_per_phone_per_hour: int = 10
    login_per_phone_per_day: int = 30


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        env_nested_delimiter="__",
        extra="ignore",
    )

    app_name: str = "Night Rider API"
    app_env: str = "local"  # local | test | staging | prod (prod checks core/production.py at start)
    version: str = "0.3.0"
    log_level: str = "INFO"
    log_format: str = "text"  # text | json (one object per line, for CloudWatch)

    # Required: no default, so the app refuses to start without it.
    database_url: str

    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    timezone: str = "Asia/Kolkata"

    # Open-Meteo
    open_meteo_forecast_url: str = "https://api.open-meteo.com/v1/forecast"
    open_meteo_air_url: str = "https://air-quality-api.open-meteo.com/v1/air-quality"
    open_meteo_elevation_url: str = "https://api.open-meteo.com/v1/elevation"
    http_timeout_s: float = 10.0
    weather_cache_ttl_s: int = 1800  # 30 minutes

    # Routing: "straight" (no external call) or "osrm"
    routing_provider: str = "straight"
    osrm_base_url: str = "https://router.project-osrm.org"
    segment_length_km: float = 1.0
    plains_speed_kmh: float = 25.0
    hill_speed_kmh: float = 18.0

    # Road routing for /route/generate and /route/alternatives (always OSRM, never a
    # straight line). OSRM_BASE_URL above is shared with the legacy OsrmRouter.
    osrm_profile: str = "driving"  # profile name in the OSRM URL
    osrm_allowed_profiles: list[str] = ["driving"]  # profiles a request may ask for
    osrm_timeout_s: float = 10.0
    osrm_max_alternatives: int = 3
    route_cache_ttl_s: int = 600  # identical route requests reuse the OSRM answer
    # Multiply OSRM durations by this (OSRM car speeds are optimistic for a loaded
    # two-wheeler on a winter night). 1.0 = use OSRM as is.
    route_duration_factor: float = 1.0
    max_route_km: float = 150.0  # longer routes are rejected (bounds segment count)
    max_route_points: int = 20000  # geometry vertices per route
    max_departure_ahead_h: int = 48  # forecast horizon we trust for ETAs
    max_departure_past_h: int = 1
    max_waypoint_snap_m: float = 4000.0  # pickup/drop further than this from a road = outside coverage
    # Supported service area (min_lat, max_lat, min_lon, max_lon). Default: India.
    routing_coverage_bbox: tuple[float, float, float, float] = (6.0, 37.6, 68.0, 97.5)

    # Elevation: "open-meteo" (reuses the weather provider's elevation API),
    # "opentopodata" (any Open Topo Data compatible server) or "none" (disabled).
    elevation_provider: str = "open-meteo"
    opentopodata_url: str = "https://api.opentopodata.org/v1/srtm90m"
    elevation_cache_ttl_s: int = 86400  # terrain does not change; 24 h
    elevation_cache_max_entries: int = 50000

    # Geocoding (Nominatim-compatible). The public server allows ~1 request/second.
    geocoder_url: str = "https://nominatim.openstreetmap.org"
    geocoder_country_codes: str = "in"
    geocoder_user_agent: str = "night-rider-backend/0.2"
    geocoder_cache_ttl_s: int = 86400
    geocoder_min_interval_s: float = 1.0

    # Hazards
    hazard_default_ttl_min: int = 30
    hazard_closure_ttl_min: int = 180
    hazard_segment_radius_m: float = 300.0

    risk: RiskThresholds = Field(default_factory=RiskThresholds)

    # ---------------- AWS (v0.3). MOCK by default: no credentials, no network. ---------------- #
    # Credentials are NEVER settings. In REAL mode boto3 uses its standard provider chain:
    # environment variables, AWS_PROFILE / ~/.aws, SSO, or the ECS task / EC2 instance role.
    aws_mode: str = "mock"  # mock | real
    polly_mode: str | None = None  # optional override for Polly only: mock | real
    sns_mode: str | None = None  # optional override for SNS only: mock | real
    aws_region: str = "ap-south-1"
    aws_profile: str | None = None  # a named profile from `aws configure` (optional)
    aws_connect_timeout_s: float = 3.0
    aws_read_timeout_s: float = 10.0
    aws_max_attempts: int = 3

    polly_voice_id: str = "Kajal"
    polly_engine: str = "neural"
    polly_language_code: str = "hi-IN"
    polly_english_language_code: str = "en-IN"

    sns_topic_arn: str | None = None  # required in REAL mode

    # Where generated audio is kept: "local" (a folder) or "s3" (a private bucket).
    audio_storage: str = "local"
    audio_local_dir: str = "var/audio"
    audio_s3_bucket: str | None = None
    audio_s3_prefix: str = "voice/"
    audio_url_ttl_s: int = 3600  # presigned URL lifetime (s3)
    public_base_url: str = ""  # prefix for audio URLs, e.g. https://api.example.com ("" = relative)

    # POST /alerts (manual SOS): "log" (v0.2 behaviour) or "sns" (send to consented contacts).
    alert_notifier: str = "log"
    # Name of the header in which a trusted proxy puts the caller's address. The proxy must
    # overwrite it on every request; leave unset when the app is reached directly.
    client_ip_header: str | None = None
    # A rider token nobody used for this many days stops working (0 = never).
    token_idle_days: int = 30
    # Riders created before v0.3 have no token and may claim one with their rider id.
    # Keep this off on any deployment that started with v0.3 or later.
    legacy_token_claim: bool = True
    # Protects POST /internal/*. Unset = internal endpoints are disabled.
    internal_api_key: SecretStr | None = None

    detection_min_confidence: float = 0.5

    voice: VoiceSettings = Field(default_factory=VoiceSettings)
    safety: SafetySettings = Field(default_factory=SafetySettings)
    notify: NotificationSettings = Field(default_factory=NotificationSettings)
    rate_limits: RateLimits = Field(default_factory=RateLimits)

    @property
    def polly_effective_mode(self) -> str:
        return (self.polly_mode or self.aws_mode).lower()

    @property
    def sns_effective_mode(self) -> str:
        return (self.sns_mode or self.aws_mode).lower()


@lru_cache
def get_settings() -> Settings:
    """Return the cached settings object (read once per process)."""
    return Settings()  # type: ignore[call-arg]
