# Night Rider — Frontend

React + Vite + TypeScript frontend for **Night Rider Backend v0.3**, a winter safety co-pilot for night delivery riders in North India.

Tagline: **"Ride Smarter. Stay Safer."**

> **Backend Protection Notice:** This frontend connects directly to the existing FastAPI v0.3 backend in `../backend/` without modifying any backend code, schemas, migrations, or AWS integrations.

---

## 1. Architecture

```text
frontend/
├── public/
│   ├── favicon.svg
│   └── assets/
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── providers.tsx         # React Query, RiderContext, Sonner Toaster
│   │   └── router.tsx            # Lazy-loaded routes & AppShell layout
│   ├── api/
│   │   ├── client.ts             # Centralized Axios instance + Bearer interceptor
│   │   ├── endpoints.ts          # Exact v0.3 backend route paths
│   │   ├── errors.ts             # HTTP / validation / network error normalization
│   │   ├── types.ts              # Strict TypeScript contracts matching Pydantic schemas
│   │   └── services/             # Domain-grouped API service modules
│   ├── components/
│   │   ├── common/               # Card, Button, RiskBadge, ZoneSelector, State banners
│   │   ├── layout/               # AppShell (desktop sidebar + mobile bottom nav)
│   │   ├── maps/                 # Leaflet RouteMap, PlaceSearchInput, SegmentDetailDrawer
│   │   ├── risk/                 # 5-hazard bar breakdown
│   │   └── voice/                # AudioPlayButton (backend audio + browser fallback)
│   ├── constants/                # Hazard enums, risk colors, EN/HI translations
│   ├── context/                  # RiderContext (sessionStorage auth, prefs, 401 notice)
│   ├── hooks/                    # useDebounce, useBackendStatus
│   ├── pages/                    # 12 application views
│   ├── styles/                   # Tailwind CSS v4 + Leaflet dark overrides
│   ├── utils/                    # IST formatting, timezone ISO helper, speech, Leaflet icons
│   ├── main.tsx
│   └── vite-env.d.ts
├── .env.example
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## 2. Technologies Used

- **Core:** React 19, Vite 6, TypeScript 5.8
- **Styling:** Tailwind CSS v4, Lucide React icons
- **Routing:** React Router DOM v7
- **API & Server State:** Axios, TanStack React Query v5
- **Maps:** Leaflet, React Leaflet v5, OpenStreetMap tiles
- **Forms & Validation:** React Hook Form, Zod
- **Charts:** Recharts
- **Toasts:** Sonner

## 3. Prerequisites

- Node.js **20+** (tested with Node v24.19.0) and npm
- Running **Night Rider Backend v0.3** (with PostgreSQL 16 and `AWS_MODE=mock` for offline/local use)

## 4. Installation

```bash
cd frontend
npm install
```

## 5. Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Contents of `frontend/.env.example`:

```env
# Night Rider Backend API base URL (must include /api/v1)
VITE_API_BASE_URL=http://127.0.0.1:8001/api/v1
```

If your backend runs on port `8000`, change it to `http://127.0.0.1:8000/api/v1`.
The local `.env` file is git-ignored.

## 6. Start the Frontend

```bash
cd frontend
npm run dev
```

Open: **http://localhost:5173**

(Matches the backend's existing CORS origins: `http://localhost:5173` and `http://127.0.0.1:5173`.)

## 7. Production Build & Checks

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm run build       # tsc -b && vite build
npm run preview     # preview production bundle on port 5173
```

## 8. Pages & Features

| Route | Page | Backend Integration |
|---|---|---|
| `/` | Landing Page | Product overview & risk formula explanation (no fake live readings) |
| `/onboarding` | Rider Onboarding | `POST /riders`, token claim/rotate `POST /riders/{id}/access-token` |
| `/dashboard` | Dashboard | `/health`, `/zones`, `/weather/current`, `/risk/current`, `/shift/plan`, `/safety/sessions/active`, `/safety/checkins/pending`, `/trusted-contacts` |
| `/routes` | Route Planner & Live Map | `POST /route/alternatives`, `GET /route/geocode`, `GET /route/reverse-geocode`, `GET /hazards/nearby` |
| `/weather` | Weather & Risk Details | `/weather/current`, `/weather/hourly`, `/risk/current`, `/risk/hourly`, `/risk/explain`, `/risk/compare`, `/risk/methodology` |
| `/shifts` | Shift Planner | `GET /shift/plan`, `POST /shift/logs`, `POST /shift/logs/{id}/end`, `GET /riders/{id}/shift-logs` |
| `/safety` | Safety Monitoring & Voice | `/safety/sessions*`, `/safety/location-update`, `/safety/checkins/*`, `/alerts`, `/voice/warnings`, `/voice/phrases` |
| `/hazards` | Hazard Reports | `POST /hazards`, `GET /hazards/nearby`, `POST /voice/hazard-report/parse`, `POST /voice/hazard-report` |
| `/contacts` | Trusted Contacts | `GET/POST /trusted-contacts`, `PATCH/DELETE /{id}`, `/refresh-verification`, `/resend-verification`, `/test` |
| `/notifications` | Notification History | `GET /notifications` |
| `/detections` | Detection Events | `GET/POST /detection-events` (manual/integration-ready metadata form only) |
| `/settings` | Settings & System Status | `PATCH /riders/{id}`, token rotation, sign out, `/health`, `/integrations/status` |

## 9. Authentication Behavior

- Rider registration (`POST /api/v1/riders`) returns a one-time Bearer token (`access_token`).
- The token is stored in browser **`sessionStorage`** (never `localStorage`, never logged, cleared on logout or tab close).
- The Axios interceptor attaches `Authorization: Bearer <token>` only to requests targeting `VITE_API_BASE_URL` (never to third-party domains).
- On HTTP `401`, a clear session banner is shown without retry loops.
- Existing pre-v0.3 riders with no credential can claim a token once on `/onboarding`; riders with a valid current token can rotate it in `/settings`.
- There is no password login endpoint in backend v0.3, so this frontend does not invent one.

## 10. Location Permissions & Safety

- Geolocation is only requested after an explicit user click (route pickup/drop, hazard pin, manual SOS) or while a consented active safety session has auto-updates enabled.
- All normal backend coordinate objects use `{ lat, lon }`; GeoJSON route geometries use `[lon, lat]` and are rendered directly via React Leaflet `<GeoJSON>`.
- Background tracking is **not reliable** when a browser tab is closed or a phone screen is locked.
- **Emergency disclaimer:** Night Rider is a safety monitoring assistant, not an emergency service. In an emergency, call **112**.

## 11. Backend Endpoint Notes & Discrepancies

The frontend uses the **actual** FastAPI v0.3 routes and schemas:

- Voice hazard parse: `POST /api/v1/voice/hazard-report/parse`
- Voice hazard submit: `POST /api/v1/voice/hazard-report`
- Voice audio retrieval: `GET /api/v1/voice/audio/{audio_id}.mp3` (uses exact URL returned in `audio.url`)
- Safety location update: `POST /api/v1/safety/location-update`
- Trusted contacts creation uses `email` or `phone` (depending on `channel`), returning `destination_masked`.
- Detection event categories are strictly `truck`, `car`, `bus`, `motorcycle`, `cattle`, `animal_herd`, `other_obstacle`; extra image/video fields are forbidden by the backend.

## 12. Features Requiring Real AWS Setup

In `AWS_MODE=mock` (default), everything works locally without AWS keys:
- **Amazon Polly (`POLLY_MODE=real`):** Required for real spoken Hindi/English MP3 audio (Kajal neural voice). Mock mode returns cached silent/placeholder audio.
- **Amazon SNS (`SNS_MODE=real`):** Required for real confirmation and alert emails. In mock mode, email contacts may be auto-confirmed; mock acceptance does **not** confirm real-world delivery.
- **Amazon S3 (`AUDIO_STORAGE=s3`):** Required for cloud audio persistence in deployment.

See `../backend/docs/AWS_SETUP.md` for AWS configuration details.

## 13. Known Limitations

- Risk thresholds are first-version guidance estimates, not scientifically validated.
- Public OSRM and Nominatim demo servers have rate limits (~1 req/s) and no uptime SLA.
- Speech recognition (`SpeechRecognition`) depends on browser support; a text input fallback is always provided.
- Browser `SpeechSynthesis` fallback is explicitly labelled and is not Amazon Polly.
- The Detection Events page is a manual/integration-ready metadata form — this web app does not run camera inference or automatic accident detection.
- Manual SOS (`POST /api/v1/alerts`) logs via `LogNotifier` by default unless `ALERT_NOTIFIER=sns` is configured on the backend.

## 14. Troubleshooting

- **"Unable to connect to Night Rider"**: Verify the backend is running on the URL set in `frontend/.env` (`VITE_API_BASE_URL`) and that PostgreSQL is healthy.
- **401 Unauthorized on Safety / Voice / Contacts**: Register a rider or enter a valid Bearer token on `/onboarding`.
- **Map tiles blank**: Check internet access to `tile.openstreetmap.org`.
- **422 on Route Planner**: Ensure departure time is within the backend's allowed window (up to 1 h past, 48 h ahead) and pickup/drop are inside India coverage bounds.
