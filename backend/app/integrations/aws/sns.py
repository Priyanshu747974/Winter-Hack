"""Notification gateway: MockSns (offline) and BotoSns (Amazon SNS).

How email works with SNS: SNS cannot email an address directly. The address is
subscribed to one topic and must click the confirmation link AWS sends. SNS
allows one subscription per address, so riders who share a contact also share
its subscription and its confirmation. The subscription has a filter policy on
a key made from the address, and each alert is published with that key, so one
publish reaches exactly one address. A successful publish means SNS *accepted* the message, not that it was
delivered: SNS delivery-status logging does not cover email subscriptions.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Protocol

from app.core.config import Settings
from app.integrations.aws.session import AwsConfigurationError, check_mode, make_client, safe_error

logger = logging.getLogger(__name__)

PENDING = "pending_confirmation"
VERIFIED = "verified"
FAILED = "failed"
EXPIRED = "expired"


@dataclass(frozen=True)
class PublishResult:
    accepted: bool
    message_id: str | None = None
    error: str | None = None


@dataclass(frozen=True)
class SubscriptionResult:
    status: str  # pending_confirmation | verified | failed
    subscription_arn: str | None = None
    error: str | None = None


def recipient_key(email: str) -> str:
    """Stable key for an address, so the address itself is not put in message attributes."""
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()[:32]


class NotificationGateway(Protocol):
    provider: str

    def subscribe_email(self, email: str, contact_id: str, rider_id: str) -> SubscriptionResult: ...

    def subscription_status(self, subscription_arn: str | None) -> str: ...

    def unsubscribe(self, subscription_arn: str | None) -> None: ...

    def publish_to_contact(self, email: str, subject: str, message: str) -> PublishResult: ...

    def publish_sms(self, phone: str, message: str) -> PublishResult: ...


@dataclass
class MockSns:
    """Records everything in memory and in the log. Never touches the network."""

    auto_confirm: bool = True
    provider: str = "mock"
    published: list[dict[str, str]] = field(default_factory=list)
    subscriptions: dict[str, str] = field(default_factory=dict)  # arn -> status
    fail_publish: int = 0  # tests: fail the next N publishes

    def subscribe_email(self, email: str, contact_id: str, rider_id: str) -> SubscriptionResult:
        arn = f"arn:mock:sns:local:000000000000:night-rider-safety-alerts:{uuid.uuid4()}"
        status = VERIFIED if self.auto_confirm else PENDING
        self.subscriptions[arn] = status
        logger.info("MOCK SNS: subscribed contact %s (%s)", contact_id, status)
        return SubscriptionResult(status, arn)

    def confirm(self, arn: str) -> None:
        """Simulate the contact clicking the AWS confirmation link."""
        self.subscriptions[arn] = VERIFIED

    def subscription_status(self, subscription_arn: str | None) -> str:
        if not subscription_arn:
            return FAILED
        return self.subscriptions.get(subscription_arn, EXPIRED)

    def unsubscribe(self, subscription_arn: str | None) -> None:
        if subscription_arn:
            self.subscriptions.pop(subscription_arn, None)

    def _publish(self, target: str, subject: str, message: str) -> PublishResult:
        if self.fail_publish > 0:
            self.fail_publish -= 1
            logger.warning("MOCK SNS: simulated publish failure for %s", target)
            return PublishResult(False, error="MockFailure: simulated SNS error")
        message_id = f"mock-{uuid.uuid4()}"
        self.published.append(
            {"target": target, "subject": subject, "message": message, "message_id": message_id}
        )
        logger.warning("MOCK SNS publish to %s: nothing was sent", target)
        return PublishResult(True, message_id)

    def publish_to_contact(self, email: str, subject: str, message: str) -> PublishResult:
        return self._publish(f"contact:{recipient_key(email)}", subject, message)

    def publish_sms(self, phone: str, message: str) -> PublishResult:
        return self._publish("sms", "", message)


class BotoSns:
    provider = "sns"

    def __init__(self, client: Any, topic_arn: str) -> None:
        self.client = client
        self.topic_arn = topic_arn

    def subscribe_email(self, email: str, contact_id: str, rider_id: str) -> SubscriptionResult:
        try:
            resp = self.client.subscribe(
                TopicArn=self.topic_arn,
                Protocol="email",
                Endpoint=email,
                Attributes={"FilterPolicy": json.dumps({"recipient": [recipient_key(email)]})},
                ReturnSubscriptionArn=True,
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("SNS subscribe failed: %s", safe_error(exc))
            return SubscriptionResult(FAILED, None, safe_error(exc))
        arn = resp.get("SubscriptionArn")
        try:
            status = self.subscription_status(arn)  # already confirmed if another rider shares the contact
        except Exception:  # noqa: BLE001 - logged there; refresh-verification checks again later
            status = PENDING
        if status not in (PENDING, VERIFIED):
            status = PENDING
        logger.info("SNS subscribe contact %s -> %s", contact_id, status)
        return SubscriptionResult(status, arn)

    def subscription_status(self, subscription_arn: str | None) -> str:
        if not subscription_arn:
            return FAILED
        try:
            attrs = self.client.get_subscription_attributes(SubscriptionArn=subscription_arn)["Attributes"]
        except Exception as exc:  # noqa: BLE001
            code = getattr(exc, "response", {}).get("Error", {}).get("Code")
            if code == "NotFound":  # unconfirmed subscriptions are deleted by AWS after ~3 days
                return EXPIRED
            logger.warning("SNS get_subscription_attributes failed: %s", safe_error(exc))
            raise
        return PENDING if attrs.get("PendingConfirmation") == "true" else VERIFIED

    def unsubscribe(self, subscription_arn: str | None) -> None:
        if not subscription_arn:
            return
        try:
            self.client.unsubscribe(SubscriptionArn=subscription_arn)
        except Exception as exc:  # noqa: BLE001 - a pending subscription cannot be removed; AWS expires it
            logger.info("SNS unsubscribe skipped: %s", safe_error(exc))

    def publish_to_contact(self, email: str, subject: str, message: str) -> PublishResult:
        started = time.perf_counter()
        try:
            resp = self.client.publish(
                TopicArn=self.topic_arn,
                Subject=subject[:100],
                Message=message,
                MessageAttributes={"recipient": {"DataType": "String", "StringValue": recipient_key(email)}},
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning("SNS publish failed: %s", safe_error(exc))
            return PublishResult(False, error=safe_error(exc))
        logger.info("SNS publish accepted in %.0f ms", (time.perf_counter() - started) * 1000)
        return PublishResult(True, resp.get("MessageId"))

    def publish_sms(self, phone: str, message: str) -> PublishResult:
        try:
            resp = self.client.publish(PhoneNumber=phone, Message=message)
        except Exception as exc:  # noqa: BLE001
            logger.warning("SNS SMS publish failed: %s", safe_error(exc))
            return PublishResult(False, error=safe_error(exc))
        return PublishResult(True, resp.get("MessageId"))


def make_sns(settings: Settings) -> NotificationGateway:
    if check_mode("SNS", settings.sns_effective_mode, settings) == "real":
        if not settings.sns_topic_arn:
            raise AwsConfigurationError("SNS REAL mode needs SNS_TOPIC_ARN")
        return BotoSns(make_client(settings, "sns"), settings.sns_topic_arn)
    return MockSns(auto_confirm=settings.notify.mock_auto_confirm)
