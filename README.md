# Night Rider

**Ride Smarter. Stay Safer.**

A safety co-pilot for night delivery riders across **India** (plains, coastal cities, and hills). Night Rider scores five winter & road hazards, ranks real road routes by safety rather than distance alone, runs on-device browser obstacle detection with low-visibility voice alerts, provides Hindi/English spoken warnings and voice hazard reporting, and manages consented safety check-in sessions with trusted-contact escalation.

---

## Table of Contents

1. [Problem Statement](#problem-statement)
2. [Objectives & Key Features](#objectives--key-features)
3. [Technology Stack](#technology-stack)
4. [System Architecture](#system-architecture)
5. [Project Structure](#project-structure)
6. [Prerequisites](#prerequisites)
7. [Quick Start (Fresh Setup)](#quick-start-fresh-setup)
8. [Environment Configuration](#environment-configuration)
9. [API Overview](#api-overview)
10. [External Integrations & AWS Status](#external-integrations--aws-status)
11. [Testing & Verification](#testing--verification)
12. [Troubleshooting](#troubleshooting)
13. [Deployment Considerations](#deployment-considerations)
14. [Safety Disclaimer](#safety-disclaimer)

---

## Problem Statement

Night delivery riders in North India face severe winter hazards: dense fog reducing visibility below 200 m, freezing wind chill amplified by riding speed, black ice on wet hill roads, snowfall/closures in mountain regions, and extreme PM2.5 air pollution. Standard navigation apps optimize for travel time rather than rider exposure.

## Objectives & Key Features

- **Five-Hazard Risk Scoring & Safe Speed Guidance:** Computes `Ride Risk = max(fog, chill, ice, snow, air)` (0–100; green `0–34`, amber `35–69`, red `70–100`) and automatically suggests a safe maximum riding speed (`recommended_speed_kmh` & `speed_advice`) from live visibility, black ice, snowfall, severe wind chill, and terrain — no manual riding-speed selector required in the UI.
- **Pan-India Coverage & Comparisons:** Search any city, town, or street across India via geocoding or GPS (plus 24 seeded cities and hill hubs), compare any two Indian locations side-by-side (`a_lat/a_lon` vs `b_lat/b_lon`; reports `"clear"` when `ride_risk == 0`), and view hourly forecasts with a collapsible methodology panel.
- **Risk-Aware Route Planning:** Uses OpenStreetMap road routes (via OSRM), splits routes into ~1 km segments, scores each segment at the rider's ETA with weather, elevation, slope, hill mode, and active rider hazard reports, and ranks alternatives by safety rules. Snapping allows up to `MAX_WAYPOINT_SNAP_M=4000` m (with a `data_quality.notes` warning whenever a point snaps > 300 m). Includes live 60 s condition refresh, 15 s nearby hazard/obstacle polling, spoken guidance, and a safe-speed summary card.
- **Night Shift Planner & Pan-India Logs:** Identifies the safest continuous working window and avoid windows between 6 PM and 8 AM, plus proof-of-conditions shift logs for any location in India (`lat`/`lon`/`location_name` or seeded `zone_id`).
- **On-Device Obstacle Detection & Low-Visibility Alerts:** Live camera and photo analysis running locally in the browser using TensorFlow.js + COCO-SSD (no photos/video ever uploaded). Polls anonymous nearby obstacle detections and hazard reports every 15 seconds, surfaces a low-visibility caution banner below 500 m, and speaks Hindi/English alerts automatically even when fog hides obstacles from the camera.
- **Road Hazard Reporting:** Tap and voice-assisted hazard reporting (with explicit rider confirmation/correction before saving) displayed on an interactive Leaflet map.
- **Behind-the-Scenes Authentication, PIN Sign-In & Strict Validation:** Rider access tokens (`nrt_...`, stored SHA-256 hashed in PostgreSQL) are managed transparently in `localStorage` without exposing tokens in the UI. Riders can optionally set a 4–6 digit PIN (stored with salted `scrypt`) to sign in from any device via `POST /api/v1/riders/login` (**New Rider / Sign In** tabs on `/onboarding`). Expired `401` sessions clear cleanly without retry loops. Phone numbers are required and strictly validated/normalized to E.164 (`+91XXXXXXXXXX`) for riders and trusted contacts.
- **Live Safety Sessions, Co-Pilot Voice & Check-ins:** Explicit location consent and separate notification consent, live GPS & auto-voice hazard/safe-speed/obstacle co-pilot during active sessions, periodic 60-minute "Are you safe?" check-ins surfaced globally, inactivity checks, pause (max 120 min) / break (max 60 min) / resume / end lifecycle, audit trail, and manual SOS alerts with live GPS streaming to `POST /api/v1/alerts/{id}/location`.
- **Trusted Contacts & Notifications:** Up to 3 consented contacts storing phone numbers (and email when chosen) with masked destinations, verification tracking, and honest status distinction (`accepted` vs confirmed delivery).
- **Voice Warnings & Audio:** Hindi (`hi`) and English (`en`) warnings and spoken obstacle alerts via Amazon Polly (offline MOCK mode by default) with automatic browser `SpeechSynthesis` fallback (choosing best `hi-IN`/`en-IN` voices with safety timeouts). Cached mock audio is never mislabelled as real audio, while real cached Polly MP3s (`provider: "cache"`) play directly.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Backend** | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, httpx, APScheduler, boto3 |
| **Database** | PostgreSQL 16 (via Docker Compose with persistent volume) |
| **Frontend** | React 19, Vite 6, TypeScript 5.8, Tailwind CSS v4, React Router DOM v7, Axios, TanStack React Query v5, Leaflet / React Leaflet, Recharts, React Hook Form, Zod, TensorFlow.js (`@tensorflow/tfjs`, `@tensorflow-models/coco-ssd`), Lucide React, Sonner |
| **External Data** | Open-Meteo (weather, air quality, elevation), OSRM (road routing), Nominatim (geocoding), OpenStreetMap tiles |
| **AWS Integrations** | Amazon Polly, Amazon SNS, Amazon S3 (optional; **MOCK mode by default**, no AWS account required locally) |
| **Testing / Linting** | pytest, pytest-asyncio, respx, ruff (backend); TypeScript `tsc`, ESLint, Vite build (frontend) |

---

## System Architecture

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

- **Backend architecture:** Strict separation between `api/routes/` (validation + HTTP), `services/` (business logic), `repositories/` (SQL), `models/` (SQLAlchemy tables), and `schemas/` (Pydantic contracts). The risk engine is pure (no I/O).
- **Frontend architecture:** Modular SPA under `frontend/src/` separating API services (`api/services/`), strict API types (`api/types.ts`), auth/preferences context (`context/RiderContext.tsx`), lazy-loaded pages (`pages/`), and reusable UI/map/voice components (`components/`).
- **Database architecture:** 15 tables managed exclusively by Alembic migrations:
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
│   ├── tests/                   # 283 automated pytest tests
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

- **Python 3.12** (if you also have another Python version on PATH, invoke `py -3.12` or `python3.12`)
- **Node.js 20+** and **npm** (Node.js 24 for `npm test`)
- **Docker Desktop** (or a local PostgreSQL 16 server)
- Internet access for live Open-Meteo weather/air/elevation, OSRM routing, Nominatim geocoding, and OpenStreetMap tiles (automated backend tests work completely offline)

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

This creates a fresh PostgreSQL 16 container (`night-rider-v03-db`) on `127.0.0.1:5433` with a persistent volume (`pgdata_v03`) and initializes both `nightrider_v03` and `nightrider_v03_test`.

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
| `frontend/.env.example` | `VITE_API_BASE_URL` (backend URL including `/api/v1`) |

Key defaults for local development:
- `AWS_MODE=mock` — zero AWS credentials or charges required.
- `CORS_ORIGINS=["http://localhost:5173","http://127.0.0.1:5173"]` — preconfigured for Vite dev server.
- `SAFETY__SCHEDULER=apscheduler` — runs the in-process check-in sweep every 30 s.
- `ALERT_NOTIFIER=log` — logs manual SOS alerts locally (set `sns` to route to consented trusted contacts).

---

## API Overview

Base prefix: `/api/v1` (62 paths total; interactive docs at `/docs`):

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
| Voice (v0.3) | `POST /voice/warnings`, `POST /voice/hazard-report/parse`, `POST /voice/hazard-report` (`POST /voice/obstacle-alert` IP rate-limited, `GET /voice/phrases`, `GET /voice/audio/{id}.mp3` public) | Mixed |
| Safety Sessions (v0.3) | `POST /safety/sessions`, `GET /safety/sessions/active`, `GET /safety/sessions/{id}`, `/pause`, `/break`, `/resume`, `/end`, `/events`, `POST /safety/location-update`, `GET /safety/checkins/pending`, `POST /safety/checkins/{id}/confirm` | Bearer |
| Trusted Contacts & Notifications (v0.3) | `GET/POST /trusted-contacts` (requires valid `phone`), `PATCH/DELETE /{id}`, `/refresh-verification`, `/resend-verification`, `/test`, `GET /notifications` | Bearer |
| Detection Events (v0.3) | `POST /detection-events`, `GET /detection-events` (`GET /detection-events/nearby` public, anonymous) | Mixed |
| Internal Hooks | `POST /internal/safety/sweep`, `POST /internal/maintenance/cleanup` | `X-Internal-Key` (returns `404` if unset) |

**Riding speed:** `riding_speed_kmh` adds wind chill to the risk score. `/risk/current`, `/risk/hourly`, `/shift/plan` and `/route/alternatives` all use 30 km/h when it is left out (`RISK__CHILL__RIDING_SPEED_KMH`). The website sends the rider's own value to all four.

**Another rider's data** answers `404`, the same as data that does not exist.

*Note: GeoJSON geometries returned by `/route/alternatives` and `/route/generate` use `[lon, lat]` order; all other coordinate objects use `{ lat, lon }`.*

---

## External Integrations & AWS Status

| Service | Local / Default Status | Notes |
| --- | --- | --- |
| **Open-Meteo** | Live (no key required) | Weather, PM2.5 air quality, and elevation forecasts (~5 km grid) |
| **OSRM** | Live public demo server | Real road geometries; rate-limited (~1 req/s), car profile only, no SLA |
| **Nominatim** | Live public server | Place search & reverse geocoding; rate-limited (~1 req/s) |
| **Amazon Polly** | **MOCK mode** (`AWS_MODE=mock`) | Returns cached placeholder MP3 audio locally; frontend falls back to browser `SpeechSynthesis`. Switch via `POLLY_MODE=real` for Kajal (`hi-IN`, neural). |
| **Amazon SNS** | **MOCK mode** (`AWS_MODE=mock`) | Auto-confirms email contacts locally (`NOTIFY__MOCK_AUTO_CONFIRM=true`) and records alerts as `accepted` (`delivery_confirmed: false`). Switch via `SNS_MODE=real` for real emails. |
| **Amazon S3** | Local disk (`AUDIO_STORAGE=local`) | Audio files written under `backend/var/audio/` (git-ignored). Switch to `s3` for container deployments. |

See [backend/docs/AWS_SETUP.md](backend/docs/AWS_SETUP.md) for configuring real AWS services without committing credentials.

---

## Testing & Verification

### Backend (`pytest` — 283 tests, offline / MOCK AWS)

```powershell
cd backend
$env:TEST_DATABASE_URL="postgresql+psycopg://nr_v03:<your-password>@127.0.0.1:5433/nightrider_v03_test"
.\.venv\Scripts\python.exe -m pytest -q
```

All tests enforce `APP_ENV=test` and `AWS_MODE=mock` — real AWS calls are refused in tests. External weather/routing/geocoding providers are mocked.

### Frontend checks

```bash
cd frontend
npm run typecheck   # tsc -b
npm run lint        # eslint .
npm test            # route guidance tests (Node 24)
npm run build       # tsc -b && vite build
```

---

## Troubleshooting

| Issue | Solution |
| --- | --- |
| **Backend fails to start / `DATABASE_URL` error** | Ensure `backend/.env` exists and `DATABASE_URL` matches `docker/v03/.env`. |
| **Port `5432` or `5433` already in use** | Change the host port mapping in `docker-compose.v03.yml` (e.g. `127.0.0.1:5434:5432`) and update `DATABASE_URL` in `backend/.env`. |
| **Frontend shows "Unable to connect to Night Rider"** | Confirm FastAPI is running on the URL set in `frontend/.env` (`VITE_API_BASE_URL`, including `/api/v1`). |
| **`401 Unauthorized` on Safety/Voice/Contacts** | Register a rider on `/onboarding` (the session token is managed automatically in `localStorage`). |
| **`422` on Route Planner** | Departure time must include a timezone offset and be within 1 h past to 48 h ahead; coordinates must be within India coverage bounds. |
| **Python version errors on Windows** | Use `py -3.12` instead of `python` when creating `backend/.venv`. |
| **Mock audio is silent** | Expected in `AWS_MODE=mock`. Use the browser speech button or configure `POLLY_MODE=real`. Delete `backend/var/audio/` once after switching to REAL mode. |

---

## Deployment Considerations

### Option A: Demo with simulated voice and alerts (Render + Amplify)
- Connect this repository to **Render** using [render.yaml](render.yaml). It deploys the API container and a free PostgreSQL database and runs the migrations.
- Deploy `frontend/` on **AWS Amplify Hosting** with `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api/v1`, and add the Amplify address to `CORS_ORIGINS` on Render.
- Free Render services sleep when idle (about 30 to 60 s for the first request). No real alert emails are sent.

### Option B: Production on AWS
Terraform in [infra/](infra) creates Amplify, API Gateway, one ECS Fargate task, RDS PostgreSQL 16, S3, SNS, secrets, alarms and a budget, for about 28 USD a month before tax.

```powershell
cd infra; terraform init; terraform apply -var backend_running=false; cd ..
.\scripts\deploy_backend.ps1
.\scripts\deploy_frontend.ps1
.\scripts\verify_live.ps1
```

The full guide, with permissions, monitoring, costs, limits and troubleshooting, is in [backend/docs/AWS_SETUP.md](backend/docs/AWS_SETUP.md#9-production-on-aws).

---

## Safety Disclaimer

Night Rider is a **safety monitoring assistant, not an emergency service**. It cannot detect every accident or guarantee route safety. Risk thresholds are first-version guidance estimates and are **not scientifically validated**. In an emergency, call **112**.
