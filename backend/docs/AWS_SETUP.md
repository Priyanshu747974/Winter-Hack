# Switching Night Rider from MOCK to REAL AWS (Polly and SNS)

Everything works without AWS: `AWS_MODE=mock` is the default. Do this guide only when
you are ready to hear real Polly audio and receive real SNS emails. Nothing here
deploys the backend; it still runs on your laptop.

> Cost: Polly and SNS email are pay-per-use and small at hackathon scale (a few
> short sentences, a few emails). Set a billing alarm anyway (step 1).
> Automated tests never use REAL mode: with `APP_ENV=test` the app refuses it.

## 1. One-time AWS account setup (console)

1. Sign in to the AWS console, region **Asia Pacific (Mumbai) `ap-south-1`**.
2. Billing → Budgets → create a small monthly budget with an email alert.
3. IAM → Users → create a user `night-rider-dev` (no console access).
4. Attach this inline policy (least privilege). Replace `<account-id>`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "Polly", "Effect": "Allow", "Action": "polly:SynthesizeSpeech", "Resource": "*" },
    {
      "Sid": "SnsSafetyTopic",
      "Effect": "Allow",
      "Action": [
        "sns:Publish",
        "sns:Subscribe",
        "sns:Unsubscribe",
        "sns:GetSubscriptionAttributes",
        "sns:ListSubscriptionsByTopic"
      ],
      "Resource": "arn:aws:sns:ap-south-1:<account-id>:night-rider-safety-alerts"
    },
    { "Sid": "SnsUnsubscribeBySubscriptionArn", "Effect": "Allow", "Action": ["sns:Unsubscribe", "sns:GetSubscriptionAttributes"],
      "Resource": "arn:aws:sns:ap-south-1:<account-id>:night-rider-safety-alerts:*" }
  ]
}
```

5. Create an **access key** for that user (use case: CLI). You will type it into the
   AWS CLI once; it is stored in your user profile folder, **not** in the project.

## 2. Configure credentials on Windows (once)

Install the AWS CLI v2 (MSI installer from AWS), then in PowerShell:

```powershell
aws configure --profile night-rider
# AWS Access Key ID:     <paste>
# AWS Secret Access Key: <paste>
# Default region name:   ap-south-1
# Default output format: json

aws sts get-caller-identity --profile night-rider   # must print your account id
```

The keys live in `C:\Users\<you>\.aws\credentials`. Never copy them into `.env`,
code, screenshots or git. boto3 finds them through the profile name.

## 3. Create the SNS topic

```powershell
aws sns create-topic --name night-rider-safety-alerts --region ap-south-1 --profile night-rider
# -> copy the TopicArn it prints
```

## 4. Point the backend at real AWS

In `backend/.env` (your local copy, git-ignored):

```
AWS_MODE=real
AWS_PROFILE=night-rider
AWS_REGION=ap-south-1
SNS_TOPIC_ARN=arn:aws:sns:ap-south-1:<account-id>:night-rider-safety-alerts
```

You can switch one service at a time instead: keep `AWS_MODE=mock` and set
`POLLY_MODE=real` (voice only) or `SNS_MODE=real` (alerts only).

Restart `uvicorn`, then open `GET http://127.0.0.1:8001/api/v1/integrations/status` (or port `8000` when running inside Docker).
It should say `polly: real (polly)` and `sns: real (sns)`. It never shows keys.

## 5. Test Polly

```powershell
python -m app.scripts.pregenerate_voice
```

Each line should say `ok`. Then call `POST /api/v1/voice/warnings` in Swagger with
`{"scores": {"fog": 90}}` (Authorize with your rider token) and open the returned
`audio.url` in the browser: you should hear Kajal speak Hindi.

Optional check from the CLI:

```powershell
aws polly synthesize-speech --voice-id Kajal --engine neural --language-code hi-IN `
  --output-format mp3 --text "क्या आप सुरक्षित हैं?" test.mp3 --profile night-rider --region ap-south-1
```

**Important:** audio cached in MOCK mode is silent and cached by sentence (the backend returns
`provider: "mock"` for mock cache hits so the UI falls back to browser speech). After switching to
REAL, delete the folder `backend/var/audio/` once so real Polly audio is generated and served with
`provider: "polly"` / `"cache"`.

> **India SMS note:** Sending real Amazon SNS SMS to `+91` numbers requires DLT registration in
> India. Without DLT, use email notifications in real mode or keep `AWS_MODE=mock` for hackathon demos.

## 6. Test SNS (email)

1. `POST /api/v1/trusted-contacts` with your own second email address and `"consent": true`.
   Status is `pending_confirmation`.
2. Open that inbox, find "AWS Notification - Subscription Confirmation", click **Confirm subscription**.
3. `POST /api/v1/trusted-contacts/{id}/refresh-verification` → `verified`.
4. `POST /api/v1/trusted-contacts/{id}/test` → status `accepted`; the email arrives within a minute.
5. Full flow with short timings (add to `.env`, restart):
   ```
   SAFETY__CHECKIN_INTERVAL_MIN=1
   SAFETY__RESPONSE_WINDOW_MIN=1
   SAFETY__REMINDER_WINDOW_MIN=1
   ```
   Start a session with `consent_notify_contacts: true` and a `lat`/`lon`, do not confirm,
   and about 3 minutes later the safety alert email arrives. Confirm the check-in and an
   "all clear" email follows. Remove the short timings afterwards.

What "accepted" means: SNS took the message. SNS does not report delivery for email
subscriptions, so the API never claims `delivered` for email.

## 7. Go back to MOCK

Set `AWS_MODE=mock` (or remove the REAL lines) and restart. Nothing else changes.

## 8. Deployment Options

### Option A: Single AWS Service (Amplify) + Render Blueprint
- Deploy the backend container and PostgreSQL database via the root `render.yaml` Blueprint
  (keep `AWS_MODE=mock` for zero-cost hackathon demos, or add AWS env vars when ready).
- Deploy `frontend/` on **AWS Amplify Hosting** with `VITE_API_BASE_URL` pointing to your Render URL
  and add the Amplify domain to `CORS_ORIGINS`.

### Option B: Full AWS Stack (ECS + RDS + S3)
- ECS task role with the same policy as step 1, plus `s3:PutObject`/`s3:GetObject` on
  `arn:aws:s3:::<bucket>/voice/*` if `AUDIO_STORAGE=s3`. No keys in the container: leave
  `AWS_PROFILE` and all key variables unset and boto3 uses the task role.
- `AUDIO_STORAGE=s3`, `AUDIO_S3_BUCKET=<private bucket>` (container disks are temporary).
- Either keep exactly one task with `SAFETY__SCHEDULER=apscheduler`, or set
  `SAFETY__SCHEDULER=external`, `INTERNAL_API_KEY=<from Secrets Manager>` and create an
  EventBridge Scheduler rule (rate 1 minute) that calls
  `POST https://<api>/api/v1/internal/safety/sweep` with header `X-Internal-Key`
  (via an API destination or a tiny Lambda). The sweep is idempotent and multi-instance safe.
- `alembic upgrade head && python -m app.database.seed` against RDS before starting the new version.
