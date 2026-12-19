"""Import every model here so Alembic and `Base.metadata` can see them."""

from app.models.alert import SafetyAlert
from app.models.detection_event import DetectionEvent
from app.models.hazard import HazardReport
from app.models.notification_event import NotificationEvent
from app.models.rider import Rider
from app.models.rider_credential import RiderCredential
from app.models.risk import RiskGrid
from app.models.safety import SafetyAuditEvent, SafetyCheckin, SafetySession
from app.models.shift import ShiftLog
from app.models.trusted_contact import TrustedContact
from app.models.voice_warning import VoiceWarningEvent
from app.models.zone import ZoneRecord

__all__ = [
    "DetectionEvent",
    "HazardReport",
    "NotificationEvent",
    "Rider",
    "RiderCredential",
    "RiskGrid",
    "SafetyAlert",
    "SafetyAuditEvent",
    "SafetyCheckin",
    "SafetySession",
    "ShiftLog",
    "TrustedContact",
    "VoiceWarningEvent",
    "ZoneRecord",
]
