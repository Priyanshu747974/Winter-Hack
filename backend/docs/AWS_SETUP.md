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

### Option B: Full AWS stack

Section 9 describes it. Terraform in `infra/` creates everything.

## 9. Production on AWS

### Architecture

```text
Phone browser
  ├── website  -> Amplify Hosting (static files, HTTPS)
  └── API      -> API Gateway HTTP API (HTTPS, request limits)
                    └── VPC link -> Cloud Map -> one ECS Fargate task (ARM64, 0.25 vCPU, 0.5 GB)
                                                   ├── RDS PostgreSQL 16 (private subnets, TLS)
                                                   ├── Polly (speech) and S3 (private audio bucket)
                                                   ├── SNS (email to trusted contacts)
                                                   └── Open-Meteo, OSRM, Nominatim
```

- The task sits in a public subnet because there is no NAT gateway (it would cost more than everything
  else together). Its security group accepts connections only from the API gateway link.
- The database has no route to the internet and accepts connections only from the task.
- The check-in job (APScheduler) and the request limits live inside the task, so **run exactly one task**.
  EventBridge is not used.

### What you need

- AWS CLI v2 with the `night-rider` profile (section 2), Terraform 1.11 or newer, Docker Desktop, Node.js 24.
- The deploying identity must be able to manage VPC, RDS, ECS, ECR, API Gateway, Cloud Map, Route 53, S3, SNS,
  Secrets Manager, CloudWatch, Budgets, Amplify and the two `night-rider-*` IAM roles. This is far more than
  the running app has: the app uses its own task role, described below.

### First deployment

```powershell
cd infra
copy terraform.tfvars.example terraform.tfvars   # fill in your account id and alert email
terraform init
terraform apply -var backend_running=false       # read the plan before you type yes
cd ..
.\scripts\deploy_backend.ps1
.\scripts\deploy_frontend.ps1
.\scripts\verify_live.ps1
```

Add the `image_tag` line that `deploy_backend.ps1` prints to `terraform.tfvars`. Open the two confirmation
emails from AWS, or cost and outage alerts will not reach you.

If the very first `apply` stops half way, run it again with `-var secrets_version=2` and keep that value, so
that the database and the stored connection address get the same new password.

### Releases

| Change | Command |
| --- | --- |
| Backend | `.\scripts\deploy_backend.ps1`: builds the image, stops the old version, runs migrations, zone seeding and voice preparation in one separate task, then starts the new version. The API is down for a few minutes. |
| Website | `.\scripts\deploy_frontend.ps1` |
| AWS settings | `terraform plan`, then `terraform apply` in `infra/` |

To release the website from GitHub instead, connect the repository in the Amplify console. `amplify.yml` is
ready. GitHub Actions (`.github/workflows/ci.yml`) only tests; it does not deploy and needs no AWS access.

### Settings

Terraform sets every variable in `infra/backend.tf`; `backend/.env.prod.example` lists and explains them.
`DATABASE_URL` and `INTERNAL_API_KEY` come from Secrets Manager. Passwords are generated during `apply` and are
not written to the Terraform state. With `APP_ENV=prod` the app checks its settings when it starts and refuses
to run when one is unsafe: simulated AWS services, the log-only alert notifier, no TLS to the database, a
wildcard or `http://` website address, a short internal key, or SMS without DLT registration.

The state file is on the computer that ran Terraform (`infra/terraform.tfstate`, git-ignored). Back it up: without
it Terraform no longer knows what it created.

### IAM

| Role | May do |
| --- | --- |
| `night-rider-execution` (ECS) | Pull the image, write logs, read the two secrets |
| `night-rider-task` (the app) | `polly:SynthesizeSpeech`; read and write `voice/*` in the audio bucket and list that bucket; publish and manage subscriptions on the safety topic |

Listing the bucket is needed because S3 answers "access denied" instead of "not found" for a missing file
otherwise. No AWS keys are stored in the container.

### Monitoring

| What | Where |
| --- | --- |
| App logs (JSON, 14 days) | CloudWatch log group `/ecs/night-rider-backend` |
| API requests (status and time only) | `/apigateway/night-rider` |
| Alarms by email | API server errors, backend down, database CPU above 80%, less than 3 GB of database storage |
| Cost | Budget alerts at 10 USD spent and when the forecast passes the monthly limit |

Logs leave out tokens, phone numbers, email addresses, positions and query strings.

```powershell
aws logs tail /ecs/night-rider-backend --follow --profile night-rider --region ap-south-1
```

### Costs

About 28 USD a month before tax in Mumbai: database 18, Fargate 5.30, public IPv4 address 3.65, secrets 0.80,
gateway and DNS about 0.55, everything else below 0.50. To pause most of it, run
`terraform apply -var backend_running=false` and stop the database in the RDS console (AWS starts it again after
7 days). To remove everything, first set `deletion_protection = false` in `infra/database.tf`, apply, and then run
`terraform destroy`. This deletes the riders' data; RDS keeps one final snapshot.

### Limits to know

- **SMS to +91 numbers does not work** without DLT registration in India. Alerts go out by email.
- **"Accepted" is not "delivered".** SNS does not report whether an email arrived.
- **A contact gets nothing until they click the link** in the AWS confirmation email.
- **Background location:** a browser stops sending location when the screen is off or another app is open.
- **OSRM and Nominatim** are free public servers: about one request per second, car routes only, no guarantee.
  For real use, run your own or pay for a provider (`OSRM_BASE_URL`, `GEOCODER_URL`).
- **One task:** request limits, route, elevation and place caches are in its memory and start empty after a
  restart. More than one task needs `SAFETY__SCHEDULER=external` with EventBridge calling
  `POST /api/v1/internal/safety/sweep`, and shared storage for the limits.
- **Phone numbers are not verified** by a code, so someone could register a number that is not theirs.
- API Gateway ends a request after 30 seconds.

### Problems

| Sign | Cause and fix |
| --- | --- |
| API answers 503 | The task is not running. Read the app log; a "Refusing to start" message names the setting to fix. |
| `deploy_backend.ps1` says the database task failed | Read the app log. The backend stays stopped until the script succeeds. |
| Website says "Unable to connect" | Check `/api/v1/health`, then that the website address is in `CORS_ORIGINS` (custom domains: `extra_cors_origins`). |
| Voice uses the phone's own voice | The app could not reach Polly or S3: look for `Polly` or `S3` warnings in the app log. |
| Contact stays "pending confirmation" | They have not clicked the AWS email. Check spam, then use Resend. |
