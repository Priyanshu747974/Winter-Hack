"""REAL-mode boto3 code paths, exercised with botocore Stubber.

Stubber intercepts every call inside botocore, so no request ever leaves the
machine: no AWS account, no network, no charges."""

import io
import json

import boto3
import pytest
from botocore.response import StreamingBody
from botocore.stub import ANY, Stubber

from app.core.config import get_settings
from app.integrations.aws.audio_storage import S3AudioStore, make_audio_store
from app.integrations.aws.polly import BotoPolly, MockPolly, SpeechSynthesisError, make_polly
from app.integrations.aws.session import AwsConfigurationError, make_client
from app.integrations.aws.sns import BotoSns, MockSns, make_sns

TOPIC = "arn:aws:sns:ap-south-1:123456789012:night-rider-safety-alerts"


def client(service):
    return boto3.client(
        service, region_name="ap-south-1", aws_access_key_id="testing", aws_secret_access_key="testing"
    )


def test_polly_real_call_shape():
    polly = client("polly")
    audio = b"\xff\xfbREAL"
    with Stubber(polly) as stub:
        stub.add_response(
            "synthesize_speech",
            {"AudioStream": StreamingBody(io.BytesIO(audio), len(audio)), "ContentType": "audio/mpeg"},
            {
                "Text": "क्या आप सुरक्षित हैं?",
                "TextType": "text",
                "VoiceId": "Kajal",
                "Engine": "neural",
                "LanguageCode": "hi-IN",
                "OutputFormat": "mp3",
            },
        )
        result = BotoPolly(polly).synthesize(
            "क्या आप सुरक्षित हैं?", voice_id="Kajal", engine="neural", language_code="hi-IN"
        )
        stub.assert_no_pending_responses()
    assert result.audio == audio and result.provider == "polly"


def test_polly_real_error_becomes_fallback_error():
    polly = client("polly")
    with Stubber(polly) as stub:
        stub.add_client_error("synthesize_speech", "ThrottlingException", "Rate exceeded")
        with pytest.raises(SpeechSynthesisError, match="ThrottlingException"):
            BotoPolly(polly).synthesize("x", voice_id="Kajal", engine="neural", language_code="hi-IN")


def test_sns_subscribe_publish_and_status():
    sns = client("sns")
    sub_arn = TOPIC + ":abc"
    with Stubber(sns) as stub:
        stub.add_response(
            "subscribe",
            {"SubscriptionArn": sub_arn},
            {
                "TopicArn": TOPIC,
                "Protocol": "email",
                "Endpoint": "family@example.com",
                "Attributes": {"FilterPolicy": json.dumps({"contact_id": ["c1"]})},
                "ReturnSubscriptionArn": True,
            },
        )
        stub.add_response(
            "get_subscription_attributes",
            {"Attributes": {"PendingConfirmation": "true"}},
            {"SubscriptionArn": sub_arn},
        )
        stub.add_response(
            "get_subscription_attributes",
            {"Attributes": {"PendingConfirmation": "false"}},
            {"SubscriptionArn": sub_arn},
        )
        stub.add_response(
            "publish",
            {"MessageId": "m-1"},
            {
                "TopicArn": TOPIC,
                "Subject": "NIGHT RIDER SAFETY ALERT: Ravi",
                "Message": ANY,
                "MessageAttributes": {"contact_id": {"DataType": "String", "StringValue": "c1"}},
            },
        )
        gw = BotoSns(sns, TOPIC)
        sub = gw.subscribe_email("family@example.com", "c1", "r1")
        assert sub.status == "pending_confirmation" and sub.subscription_arn == sub_arn
        assert gw.subscription_status(sub_arn) == "pending_confirmation"
        assert gw.subscription_status(sub_arn) == "verified"
        res = gw.publish_to_contact("c1", "NIGHT RIDER SAFETY ALERT: Ravi", "body")
        stub.assert_no_pending_responses()
    assert res.accepted and res.message_id == "m-1"


def test_sns_publish_failure_is_reported_not_raised():
    sns = client("sns")
    with Stubber(sns) as stub:
        stub.add_client_error("publish", "InternalError", "boom")
        res = BotoSns(sns, TOPIC).publish_to_contact("c1", "s", "m")
    assert not res.accepted and res.error.startswith("InternalError")


def test_sns_expired_subscription():
    sns = client("sns")
    with Stubber(sns) as stub:
        stub.add_client_error("get_subscription_attributes", "NotFound", "gone")
        assert BotoSns(sns, TOPIC).subscription_status(TOPIC + ":old") == "expired"


def test_s3_audio_store():
    s3 = client("s3")
    with Stubber(s3) as stub:
        stub.add_client_error("head_object", "404", "Not Found", http_status_code=404)
        stub.add_response(
            "put_object",
            {},
            {"Bucket": "b", "Key": "voice/" + "a" * 32 + ".mp3", "Body": b"mp3", "ContentType": "audio/mpeg"},
        )
        store = S3AudioStore(s3, "b", "voice/", 600)
        assert store.exists("a" * 32) is False
        store.put("a" * 32, b"mp3", "audio/mpeg")
        stub.assert_no_pending_responses()
    assert "X-Amz-Signature" in store.url("a" * 32)  # presigned locally, no network


def test_s3_links_use_the_regional_address(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    s3 = make_client(get_settings().model_copy(update={"aws_profile": None}), "s3")
    url = S3AudioStore(s3, "bucket-name", "voice/", 600).url("a" * 32)  # signed locally, no network
    assert url.startswith(f"https://bucket-name.s3.ap-south-1.amazonaws.com/voice/{'a' * 32}.mp3?")
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in url


def test_default_is_mock_and_real_is_refused_in_tests():
    s = get_settings()
    assert s.aws_mode == "mock"
    assert isinstance(make_polly(s), MockPolly) and isinstance(make_sns(s), MockSns)
    with pytest.raises(AwsConfigurationError, match="APP_ENV=test"):
        make_polly(s.model_copy(update={"polly_mode": "real"}))
    with pytest.raises(AwsConfigurationError, match="APP_ENV=test"):
        make_sns(s.model_copy(update={"aws_mode": "real"}))
    with pytest.raises(AwsConfigurationError):
        make_polly(s.model_copy(update={"aws_mode": "sometimes"}))
    with pytest.raises(AwsConfigurationError):
        make_audio_store(s.model_copy(update={"audio_storage": "s3", "audio_s3_bucket": "b"}))


def test_settings_have_no_credential_fields():
    fields = set(get_settings().model_dump())
    assert not {f for f in fields if "secret" in f or "access_key" in f}


def test_integrations_status_never_leaks_secrets(client):
    import os

    r = client.get("/api/v1/integrations/status")
    assert r.status_code == 200
    body = r.json()
    assert (
        body["polly"].startswith("mock")
        and body["sns"].startswith("mock")
        and body["audio_storage"] == "local"
    )
    assert os.environ["AWS_SECRET_ACCESS_KEY"] not in r.text
