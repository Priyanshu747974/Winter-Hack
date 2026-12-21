# Night Rider

**Ride Smarter. Stay Safer.**

**Live website: [main.dfl6r5v901nlh.amplifyapp.com](https://main.dfl6r5v901nlh.amplifyapp.com/)**

A safety co-pilot for night delivery riders across **India** (plains, coastal cities and hills). Night Rider scores five winter and road hazards, ranks real road routes by safety rather than distance alone, runs obstacle detection on the rider's own phone with low-visibility voice alerts, speaks warnings in Hindi and English, lets riders report hazards by voice, and runs consented safety check-in sessions that alert trusted contacts when a rider may be in trouble.

Built for **WeMakeDevs x AWS Winter Hacks 2026**, and deployed on AWS (Amplify, API Gateway, ECS Fargate, RDS PostgreSQL, Polly, SNS, S3, CloudWatch).

---

## Live Demo

| What | Link |
| --- | --- |
| Website | https://main.dfl6r5v901nlh.amplifyapp.com/ |
| API docs (Swagger) | https://yppjaqwd73.execute-api.ap-south-1.amazonaws.com/docs |
| Source code | https://github.com/Priyanshu747974/Winter-Hack |

Try it in under a minute:

1. Open the website and create a rider on **New Rider** (phone number required, PIN optional).
2. Open the **Shift Planner** and search any Indian city to see tonight's safest riding hours.
3. Open the **Route Planner**, pick a start and an end, and compare the routes ranked by safety.
4. Start a **Safety Session** to hear spoken warnings and get 60-minute "Are you safe?" check-ins.

---

## Table of Contents

1. [Live Demo](#live-demo)
2. [Problem Statement](#problem-statement)
3. [Objectives & Key Features](#objectives--key-features)
4. [How Night Rider Uses AWS](#how-night-rider-uses-aws)
5. [Technology Stack](#technology-stack)
6. [System Architecture](#system-architecture)
7. [Project Structure](#project-structure)
8. [Prerequisites](#prerequisites)
9. [Quick Start (Fresh Setup)](#quick-start-fresh-setup)
10. [Environment Configuration](#environment-configuration)
11. [API Overview](#api-overview)
12. [External Integrations & AWS Status](#external-integrations--aws-status)
13. [Testing & Verification](#testing--verification)
14. [Troubleshooting](#troubleshooting)
15. [Deployment Considerations](#deployment-considerations)
16. [Safety Disclaimer](#safety-disclaimer)

---

## Problem Statement

Every winter, night delivery riders in India ride through conditions that ordinary navigation apps ignore: dense fog that drops visibility below 200 m, wind chill made worse by riding speed, black ice on wet hill roads, snowfall and road closures in the mountains, and extreme PM2.5 pollution in the plains. Those apps optimise for the fastest route, not for how exposed the rider is. Riders usually discover how dangerous a night is only after they are already on the road, and if they get stuck or hurt, nobody may know.

Night Rider answers three questions before and during every shift: **When is it safest to ride tonight? Which road is safest? Who gets told if something goes wrong?**

## Objectives & Key Features

- **Five-Hazard Risk Scoring & Safe Speed Guidance:** Computes `Ride Risk = max(fog, chill, ice, snow, air)` (0–100; green `0–34`, amber `35–69`, red `70–100`) and suggests a safe maximum riding speed (`recommended_speed_kmh` and `speed_advice`) from live visibility, black ice, snowfall, severe wind chill and terrain.
- **Pan-India Coverage & Comparisons:** Search any city, town or street in India by name or GPS (plus 24 seeded cities and hill hubs), compare any two locations side by side (`a_lat/a_lon` vs `b_lat/b_lon`; reports `"clear"` when `ride_risk == 0`), and view hourly forecasts with a collapsible methodology panel.
- **Risk-Aware Route Planning:** Uses real OpenStreetMap road routes (via OSRM), splits each route into ~1 km segments, and scores every segment for the time the rider will actually reach it, using weather, elevation, slope, hill mode and active rider hazard reports. Alternatives are ranked by safety rules. Points can snap up to `MAX_WAYPOINT_SNAP_M=4000` m (with a `data_quality.notes` warning whenever a point snaps more than 300 m). Includes a live 60 s condition refresh, 15 s nearby hazard and obstacle polling, spoken guidance and a safe-speed summary card.
- **Night Shift Planner & Pan-India Logs:** Finds the safest continuous working window and the windows to avoid between 6 PM and 8 AM, and keeps proof-of-conditions shift logs for any location in India (`lat`/`lon`/`location_name` or a seeded `zone_id`).
- **On-Device Obstacle Detection & Low-Visibility Alerts:** Live camera and photo analysis runs entirely in the browser with TensorFlow.js + COCO-SSD, so no photo or video ever leaves the phone. Nearby anonymous obstacle detections and hazard reports are polled every 15 seconds, a low-visibility caution banner appears below 500 m, and Hindi/English alerts are spoken automatically even when fog hides obstacles from the camera.
- **Road Hazard Reporting:** Report hazards by tap or by voice (the rider confirms or corrects before saving). Reports appear on an interactive Leaflet map and warn other riders nearby.
- **Simple, Secure Sign-In:** Rider access tokens (`nrt_...`, stored SHA-256 hashed in PostgreSQL) are kept in `localStorage` and never shown in the UI. Riders can set an optional 4–6 digit PIN (stored with salted `scrypt`) to sign in from any device via `POST /api/v1/riders/login` (**New Rider / Sign In** tabs on `/onboarding`). Expired sessions (`401`) clear cleanly without retry loops. Phone numbers are required and normalised to E.164 (`+91XXXXXXXXXX`) for riders and trusted contacts.
- **Live Safety Sessions, Voice Co-Pilot & Check-ins:** Separate consent for location and for notifications; live GPS with automatic spoken hazard, safe-speed and obstacle warnings during a session; a 60-minute "Are you safe?" check-in shown on every page; inactivity checks; pause (max 120 min), break (max 60 min), resume and end; a full audit trail; and a manual SOS that streams live GPS to `POST /api/v1/alerts/{id}/location`.
- **Trusted Contacts & Notifications:** Up to 3 consented contacts with phone number (and email when chosen), masked destinations, verification tracking, and honest status (`accepted` is never shown as confirmed delivery).
- **Voice Warnings & Audio:** Hindi (`hi`) and English (`en`) warnings and spoken obstacle alerts via Amazon Polly (neural voice Kajal), with an automatic fallback to the browser's `SpeechSynthesis` (best `hi-IN`/`en-IN` voice, with safety timeouts). Placeholder mock audio is never labelled as real audio, and real cached Polly MP3s (`provider: "cache"`) play directly.

---

## How Night Rider Uses AWS

The live website runs fully on AWS in the **Mumbai region (`ap-south-1`)**, created with Terraform in [infra/](infra).

| AWS service | What it does in Night Rider |
| --- | --- |
| **AWS Amplify Hosting** | Builds and serves the React website from this repository |
| **Amazon API Gateway** | Public HTTPS entry point for the API |
| **Amazon ECR + ECS (Fargate)** | Stores and runs the FastAPI backend container |
| **Amazon RDS for PostgreSQL 16** | Stores riders, hazard reports, shift logs, safety sessions, check-ins and alerts |
| **Amazon Polly** | Speaks hazard, safe-speed and obstacle warnings in Hindi and English |
| **Amazon SNS** | Sends safety alerts and missed check-in alerts to trusted contacts by email |
| **Amazon S3** | Stores generated Polly audio so repeated warnings are not paid for twice |
| **AWS Secrets Manager, IAM** | Keeps the database password and keys out of code, with least-privilege access |
| **Amazon CloudWatch + AWS Budgets** | Logs, alarms and a monthly cost alert |

Every AWS call has a fallback (Polly → browser speech, SNS → logged alert), so the app keeps working if a service is throttled. For local development, all AWS services run in **MOCK mode** and need no AWS account.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, httpx, APScheduler, boto3 |
| **Database** | PostgreSQL 16 (Amazon RDS in production; Docker Compose with a persistent volume locally) |
| **Frontend** | React 19, Vite 6, TypeScript 5.8, Tailwind CSS v4, React Router DOM v7, Axios, TanStack React Query v5, Leaflet / React Leaflet, Recharts, React Hook Form, Zod, TensorFlow.js (`@tensorflow/tfjs`, `@tensorflow-models/coco-ssd`), Lucide React, Sonner |
| **External Data** | Open-Meteo (weather, air quality, elevation), OSRM (road routing), Nominatim (geocoding), OpenStreetMap tiles |
| **AWS** | Amplify, API Gateway, ECR, ECS Fargate, RDS, Polly, SNS, S3, Secrets Manager, CloudWatch, Budgets (MOCK mode locally) |
| **Infrastructure & CI** | Terraform, Docker, GitHub Actions |
| **Testing / Linting** | pytest, pytest-asyncio, respx, ruff (backend); TypeScript `tsc`, ESLint, Vite build (frontend) |

---

## System Architecture

### Production (AWS)

```text
Rider's phone (browser)
  │
  ▼
AWS Amplify Hosting ── React + Vite + TypeScript website
  │                    On-device TF.js COCO-SSD (only detection metadata is sent)
  │  HTTPS (Bearer token kept silently in localStorage)
  ▼
Amazon API Gateway
  │
  ▼
Amazon ECS Fargate ── FastAPI container (image in Amazon ECR)
  ├── Amazon RDS PostgreSQL 16     (all app data)
  ├── Amazon Polly → Amazon S3     (Hindi/English voice warnings, cached)
  ├── Amazon SNS                   (trusted-contact safety alerts)
  ├── Amazon CloudWatch            (logs and alarms)
  └── Open-Meteo, OSRM, Nominatim  (weather, roads, place search)
```

### Local development

```text
React + Vite + TypeScript (http://127.0.0.1:5173)
  │  Axios + TanStack Query (Bearer token managed silently in localStorage)
  │  On-device TF.js COCO-SSD (live camera / photo inference — metadata only sent)
  ▼
FastAPI v0.3 API (http://127.0.0.1:8001/api/v1)
  ├── Thin API routers (16 modules, 62 routes)
  ├── Services (risk engine, weather, routing, segmentation, ranking,
  │             shift planner, voice, safety check-ins, contacts, scheduler)
  ├── Repositories (SQLAlchemy ORM queries)
  ├── AWS Gateways (Polly / SNS / S3 — MOCK by default, REAL via env config)
  └── APScheduler (30 s safety sweep + 6 h retention cleanup)
  │
  ▼
PostgreSQL 16 (docker-compose.v03.yml, port 5433 -> 5432, volume pgdata_v03)
```

- **Backend architecture:** Strict separation between `api/routes/` (validation + HTTP), `services/` (business logic), `repositories/` (SQL), `models/` (SQLAlchemy tables) and `schemas/` (Pydantic contracts). The risk engine is pure Python with no I/O, which makes it fully unit-testable.
- **Frontend architecture:** Modular SPA under `frontend/src/` separating API services (`api/services/`), strict API types (`api/types.ts`), auth and preferences context (`context/RiderContext.tsx`), lazy-loaded pages (`pages/`), and reusable UI, map and voice components (`components/`).
- **Database architecture:** 15 tables managed only by Alembic migrations:
  - *Initial schema (`f8a7cc9d30ac`):* `zones`, `riders`, `risk_grid`, `hazard_reports`, `shift_logs`, `safety_alerts`
  - *Voice & safety schema (`cb2e9c358eca`):* `rider_credentials`, `safety_sessions`, `safety_checkins`, `trusted_contacts`, `notification_events`, `detection_events`, `voice_warning_events`, `safety_audit_events`
  - *Trusted contact phone (`9c4d1e2f3a4b`):* adds `trusted_contacts.phone`
  - *Pan-India shift logs (`b7e3f1a2c9d0`):* makes `shift_logs.zone_id` nullable and adds `lat`, `lon`, `location_name`
  - *Cross-device PIN sign-in (`c8f1a2b3d4e5`):* adds nullable `riders.pin_hash` (salted `scrypt`)
  - *One rider per phone number (`d2a4b6c8e0f1`):* unique `riders.phone`, `rider_credentials.last_used_at`; numbers removed from older duplicates are kept in `rider_phone_conflicts`
  - Plus `alembic_version`.

---

## Project Structure

```text
.
├── backend/
│   ├── alembic/                 # Alembic env & migrations (f8a7cc9d30ac..d2a4b6c8e0f1)
│   ├── app/
│   │   ├── api/                 # Dependencies & 16 FastAPI route modules
│   │   ├── core/                # Config, errors, logging, rate limit, security, zones
│   │   ├── database/            # Engine/session, Base, zone seed script
│   │   ├── integrations/aws/    # Polly, SNS, S3/local audio gateways (MOCK/REAL)
│   │   ├── models/              # SQLAlchemy ORM models
│   │   ├── repositories/        # Database query layer
│   │   ├── schemas/             # Pydantic request/response contracts
│   │   ├── scripts/             # Utility scripts (e.g. pregenerate_voice.py)
│   │   ├── services/            # Business logic & background scheduler
│   │   ├── utils/               # Geo/polyline helpers
│   │   └── main.py              # FastAPI app factory & lifespan
│   ├── docs/                    # AWS_SETUP.md & route example response JSON
│   ├── scripts/                 # Test DB init SQL
│   ├── tests/                   # 285 automated pytest tests
│   ├── Dockerfile
│   ├── alembic.ini
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── .env.example             # Local settings
│   └── .env.prod.example        # Production settings, explained
├── docker/
│   └── v03/
│       ├── .env.example         # Template for PostgreSQL v0.3 credentials
│       └── create-test-db.sql   # Creates nightrider_v03_test on first boot
├── frontend/
│   ├── public/                  # Favicon and static assets
│   ├── src/                     # React + TypeScript source code
│   ├── tests/                   # Route guidance tests
│   ├── .env.example             # VITE_API_BASE_URL template
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig*.json
│   └── vite.config.ts
├── infra/                       # Terraform for AWS
├── scripts/                     # Release and live-check scripts (PowerShell)
├── .github/workflows/ci.yml     # Tests on every push and pull request
├── amplify.yml, customHttp.yml  # Website build and security headers
├── docker-compose.v03.yml       # Persistent PostgreSQL 16 service for v0.3 (port 5433)
├── docker-compose.yml           # Legacy PostgreSQL template (port 5432)
├── render.yaml                  # Render blueprint (Docker API + Postgres free tier)
└── README.md
```

---

## Prerequisites

You only need these to run Night Rider on your own machine. To just try it, use the [live website](https://main.dfl6r5v901nlh.amplifyapp.com/).

- **Python 3.12** (if another Python version is on PATH, use `py -3.12` or `python3.12`)
- **Node.js 20+** and **npm** (Node.js 24 for `npm test`)
- **Docker Desktop** (or a local PostgreSQL 16 server)
- Internet access for live Open-Meteo weather/air/elevation, OSRM routing, Nominatim geocoding and OpenStreetMap tiles (the automated backend tests run fully offline)

---

## Quick Start (Fresh Setup)

### 1. Clone the repository

```bash
git clone https://github.com/Priyanshu747974/Winter-Hack.git
cd Winter-Hack
```

### 2. Configure environment files

**Linux / macOS:**
```bash
cp docker/v03/.env.example docker/v03/.env
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

**Windows (PowerShell):**
```powershell
Copy-Item docker/v03/.env.example docker/v03/.env
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env
```

Then update:
- `docker/v03/.env` — set your local `POSTGRES_PASSWORD`.
- `backend/.env` — set `DATABASE_URL` to match your v0.3 database credentials and port (`5433` when using `docker-compose.v03.yml`):
  ```env
  DATABASE_URL=postgresql+psycopg://nr_v03:<your-password>@127.0.0.1:5433/nightrider_v03
  AWS_MODE=mock
  ```
- `frontend/.env` — point to your backend URL (must include `/api/v1`):
  ```env
  VITE_API_BASE_URL=http://127.0.0.1:8001/api/v1
  ```

### 3. Start PostgreSQL 16 (Docker Compose)

```bash
docker compose -f docker-compose.v03.yml --env-file docker/v03/.env up -d
```

This creates a fresh PostgreSQL 16 container (`night-rider-v03-db`) on `127.0.0.1:5433` with a persistent volume (`pgdata_v03`) and initialises both `nightrider_v03` and `nightrider_v03_test`.

### 4. Set up and start the backend (FastAPI)

**Windows (PowerShell):**
```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m app.database.seed
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

**Linux / macOS:**
```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.database.seed
uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

Verify the backend:
- Health: http://127.0.0.1:8001/api/v1/health
- Swagger UI: http://127.0.0.1:8001/docs
- Integrations status: http://127.0.0.1:8001/api/v1/integrations/status

### 5. Set up and start the frontend (Vite)

Open a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Open: **http://localhost:5173**

### Stopping services safely

Press `Ctrl+C` in the backend and frontend terminals, then stop PostgreSQL without deleting data:

```bash
docker compose -f docker-compose.v03.yml --env-file docker/v03/.env stop
```

> Do **not** run `docker compose down -v` unless you intentionally want to erase the local database volume.

---

## Environment Configuration

All real `.env` files are git-ignored. Safe templates are provided:

| Template | Purpose |
| --- | --- |
| `docker/v03/.env.example` | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` for Docker PostgreSQL 16 |
| `backend/.env.example` | Database URL, CORS origins, routing/weather/geocoding settings, `AWS_MODE=mock`, Polly/SNS/audio storage settings, safety intervals, rate limits |
| `backend/.env.prod.example` | Production settings for AWS, each one explained |
| `frontend/.env.example` | `VITE_API_BASE_URL` (backend URL including `/api/v1`) |

Key defaults for local development:
- `AWS_MODE=mock` — no AWS credentials or charges needed.
- `CORS_ORIGINS=["http://localhost:5173","http://127.0.0.1:5173"]` — preconfigured for the Vite dev server.
- `SAFETY__SCHEDULER=apscheduler` — runs the in-process check-in sweep every 30 s.
- `ALERT_NOTIFIER=log` — logs manual SOS alerts locally (set `sns` to send them to consented trusted contacts).

---

## API Overview

Base prefix: `/api/v1` (62 paths in total; interactive docs at `/docs`, live at [API docs](https://yppjaqwd73.execute-api.ap-south-1.amazonaws.com/docs)):

| Area | Endpoints | Auth |
| --- | --- | --- |
| Health & Zones | `GET /health`, `GET /integrations/status`, `GET /zones`, `GET /zones/{zone_id}` | Public |
| Weather | `GET /weather/current`, `GET /weather/hourly` (accepts `zone` or `lat`/`lon`) | Public |
| Risk | `GET /risk/current`, `GET /risk/hourly`, `GET /risk/explain`, `GET /risk/compare` (`zones` or `a_lat/a_lon`/`b_lat/b_lon`), `GET /risk/methodology` | Public |
| Shift Planner & Logs | `GET /shift/plan`, `POST /shift/logs` (`zone_id` or `lat`/`lon`/`location_name`), `GET /shift/logs/{id}`, `POST /shift/logs/{id}/end` | Plan public, logs Bearer (own) |
| Routing & Geocoding | `POST /route/alternatives`, `POST /route/generate`, `POST /route/risk`, `GET /route/geocode`, `GET /route/reverse-geocode` | Public |
| Hazards | `POST /hazards`, `GET /hazards/nearby`, `GET /hazards/{id}` | Reading public, reporting Bearer |
| Riders & Tokens | `POST /riders` (requires valid `phone`; optional 4–6 digit `pin`; returns one-time `access_token`), `POST /riders/login` (phone + PIN sign-in, rate-limited), `POST /riders/logout`, `GET/PATCH /riders/{id}`, `POST /riders/{id}/access-token`, legacy contact/alerts/shift-logs | Bearer (own profile only); sign-up and sign-in public |
| Manual Alerts | `POST /alerts`, `GET /alerts/{id}`, `POST /alerts/{id}/location`, `PATCH /alerts/{id}/status` | Bearer (own) |
| Voice | `POST /voice/warnings`, `POST /voice/hazard-report/parse`, `POST /voice/hazard-report` (`POST /voice/obstacle-alert` IP rate-limited, `GET /voice/phrases`, `GET /voice/audio/{id}.mp3` public) | Mixed |
| Safety Sessions | `POST /safety/sessions`, `GET /safety/sessions/active`, `GET /safety/sessions/{id}`, `/pause`, `/break`, `/resume`, `/end`, `/events`, `POST /safety/location-update`, `GET /safety/checkins/pending`, `POST /safety/checkins/{id}/confirm` | Bearer |
| Trusted Contacts & Notifications | `GET/POST /trusted-contacts` (requires valid `phone`), `PATCH/DELETE /{id}`, `/refresh-verification`, `/resend-verification`, `/test`, `GET /notifications` | Bearer |
| Detection Events | `POST /detection-events`, `GET /detection-events` (`GET /detection-events/nearby` public, anonymous) | Mixed |
| Internal Hooks | `POST /internal/safety/sweep`, `POST /internal/maintenance/cleanup` | `X-Internal-Key` (returns `404` if unset) |

**Riding speed:** `riding_speed_kmh` adds wind chill to the risk score. `/risk/current`, `/risk/hourly`, `/shift/plan` and `/route/alternatives` use 30 km/h when it is left out (`RISK__CHILL__RIDING_SPEED_KMH`).

**Another rider's data** answers `404`, the same as data that does not exist.

*Note: GeoJSON geometries returned by `/route/alternatives` and `/route/generate` use `[lon, lat]` order; all other coordinate objects use `{ lat, lon }`.*

---

## External Integrations & AWS Status

| Service | Live website | Local default | Notes |
| --- | --- | --- | --- |
| **Open-Meteo** | Live | Live (no key needed) | Weather, PM2.5 air quality and elevation forecasts (~5 km grid) |
| **OSRM** | Live | Live public demo server | Real road geometries; rate-limited (~1 req/s), car profile only, no SLA |
| **Nominatim** | Live | Live public server | Place search and reverse geocoding; rate-limited (~1 req/s) |
| **Amazon Polly** | Real | **MOCK** (`AWS_MODE=mock`) | Locally returns placeholder MP3 audio and the website falls back to browser `SpeechSynthesis`. Set `POLLY_MODE=real` for the Kajal voice (`hi-IN`, neural). |
| **Amazon SNS** | Real (email) | **MOCK** (`AWS_MODE=mock`) | Locally auto-confirms email contacts (`NOTIFY__MOCK_AUTO_CONFIRM=true`) and records alerts as `accepted` (`delivery_confirmed: false`). Set `SNS_MODE=real` for real emails. SMS to Indian numbers is off (needs DLT registration). |
| **Amazon S3** | Real | Local disk (`AUDIO_STORAGE=local`) | Locally, audio is written under `backend/var/audio/` (git-ignored). Use `s3` for container deployments. |

See [backend/docs/AWS_SETUP.md](backend/docs/AWS_SETUP.md) to configure real AWS services without committing credentials.

---

## Testing & Verification

### Backend (`pytest` — 285 tests, offline / MOCK AWS)

```powershell
cd backend
$env:TEST_DATABASE_URL="postgresql+psycopg://nr_v03:<your-password>@127.0.0.1:5433/nightrider_v03_test"
.\.venv\Scripts\python.exe -m pytest -q
```

All tests force `APP_ENV=test` and `AWS_MODE=mock`, and real AWS calls are refused in tests. External weather, routing and geocoding providers are mocked.

### Frontend checks

```bash
cd frontend
npm run typecheck   # tsc -b
npm run lint        # eslint .
npm test            # route guidance tests (Node 24)
npm run build       # tsc -b && vite build
```

GitHub Actions ([ci.yml](.github/workflows/ci.yml)) runs these checks on every push and pull request.

---

## Troubleshooting

| Issue | Solution |
| --- | --- |
| **Backend fails to start / `DATABASE_URL` error** | Make sure `backend/.env` exists and `DATABASE_URL` matches `docker/v03/.env`. |
| **Port `5432` or `5433` already in use** | Change the host port in `docker-compose.v03.yml` (e.g. `127.0.0.1:5434:5432`) and update `DATABASE_URL` in `backend/.env`. |
| **Frontend shows "Unable to connect to Night Rider"** | Check that FastAPI is running at the URL in `frontend/.env` (`VITE_API_BASE_URL`, including `/api/v1`). |
| **`401 Unauthorized` on Safety/Voice/Contacts** | Register a rider on `/onboarding` (the session token is managed automatically in `localStorage`). |
| **`422` on Route Planner** | Departure time must include a timezone offset and be between 1 h in the past and 48 h ahead; coordinates must be inside India. |
| **Python version errors on Windows** | Use `py -3.12` instead of `python` when creating `backend/.venv`. |
| **Mock audio is silent** | Expected in `AWS_MODE=mock`. Use the browser speech button or set `POLLY_MODE=real`. Delete `backend/var/audio/` once after switching to REAL mode. |

---

## Deployment Considerations

### Option A: Production on AWS (used by the live website)

Terraform in [infra/](infra) creates Amplify, API Gateway, one ECS Fargate task, RDS PostgreSQL 16, S3, SNS, secrets, alarms and a budget, for about 28 USD a month before tax.

```powershell
cd infra; terraform init; terraform apply -var backend_running=false; cd ..
.\scripts\deploy_backend.ps1
.\scripts\deploy_frontend.ps1
.\scripts\verify_live.ps1
```

The full guide, with permissions, monitoring, costs, limits and troubleshooting, is in [backend/docs/AWS_SETUP.md](backend/docs/AWS_SETUP.md#9-production-on-aws).

### Option B: Low-cost demo with simulated voice and alerts (Render + Amplify)

- Connect this repository to **Render** using [render.yaml](render.yaml). It deploys the API container and a free PostgreSQL database and runs the migrations.
- Deploy `frontend/` on **AWS Amplify Hosting** with `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`, and add the Amplify address to `CORS_ORIGINS` on Render.
- Free Render services sleep when idle (about 30 to 60 s for the first request). No real alert emails are sent.

---

## Safety Disclaimer

Night Rider is a **safety monitoring assistant, not an emergency service**. It cannot detect every accident or guarantee route safety. Risk thresholds are first-version guidance estimates and are **not scientifically validated**. In an emergency, call **112**.
