# Night Rider — Frontend

React + Vite + TypeScript frontend for **Night Rider**, a night delivery safety co-pilot covering all of **India** (plains, coastal cities, and hills).

Tagline: **"Ride Smarter. Stay Safer."**

Daylight utility UI redesign connecting directly to the FastAPI v0.3 backend (`../backend/`) with silent token management, pan-India place search, condition-based safe speed suggestions, on-device obstacle detection, and live safety session voice co-pilot.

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
│   │   ├── common/               # Card, Button, RiskBadge, LocationPicker, State banners
│   │   ├── layout/               # AppShell (desktop sidebar + mobile bottom nav)
│   │   ├── maps/                 # Leaflet RouteMap, LiveGuidance, PlaceSearchInput, SegmentDetailDrawer
│   │   ├── risk/                 # 5-hazard bar breakdown
│   │   └── voice/                # AudioPlayButton (real Polly/cached MP3 + browser fallback)
│   ├── constants/                # Hazard enums, quick Indian cities, risk colors, EN/HI translations
│   ├── context/                  # RiderContext (localStorage session, active location, 401 reset)
│   ├── hooks/                    # useDebounce, useBackendStatus, useLivePosition, useWakeLock
│   ├── pages/                    # 12 lazy-loaded application views
│   ├── styles/                   # Tailwind CSS v4 + daylight theme tokens
│   ├── utils/                    # IST formatting, timezone ISO helper, Zod validation, speech, Leaflet icons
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
- **On-Device ML:** TensorFlow.js (`@tensorflow/tfjs`, `@tensorflow-models/coco-ssd`)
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
npm run typecheck   # tsc -b
npm run lint        # eslint .
npm test            # route guidance tests (needs Node.js 24)
npm run build       # tsc -b && vite build
npm run preview     # preview production bundle on port 5173
```

## 8. Pages & Features

| Route | Page | Backend Integration |
|---|---|---|
| `/` | Landing Page | Product overview & risk formula explanation (no fake live readings) |
| `/onboarding` | Rider Profile / Sign In | `POST /riders` (New Rider, 4–6 digit PIN), `POST /riders/login` (phone + PIN Sign In) |
| `/dashboard` | Dashboard | Live 30 s polling of `/weather/current`, `/risk/current` (with suggested max speed), `/shift/plan`, `/safety/sessions/active`, `/trusted-contacts` |
| `/routes` | Route Planner & Live Map | `POST /route/alternatives` (60 s auto-refresh, safe-speed & fog guidance, spoken alert; "Ride This Route" saves the route on the device), `GET /route/geocode`, `GET /route/reverse-geocode`, `GET /hazards/nearby`, `GET /detection-events/nearby` |
| `/weather` | Weather & Risk Details | `/weather/current`, `/weather/hourly`, `/risk/current`, `/risk/hourly`, `/risk/explain`, `/risk/compare` (any 2 places in India), collapsible `/risk/methodology` |
| `/shifts` | Shift Planner | `GET /shift/plan`, `POST /shift/logs` (`zone_id` or `lat`/`lon`/`location_name`), `POST /shift/logs/{id}/end`, `GET /riders/{id}/shift-logs` |
| `/safety` | Live Safety Session | `/safety/sessions*`, `/safety/location-update`, `/safety/checkins/*`, auto-voice live risk/obstacle co-pilot, live guidance on the saved route (position, next turn, off-route, hazards ahead), screen kept on while riding, manual SOS + live GPS streaming to `/alerts/{id}/location` |
| `/hazards` | Hazard Reports | `POST /hazards`, `GET /hazards/nearby`, `POST /voice/hazard-report/parse`, `POST /voice/hazard-report` (microphone cleanly stops on unmount) |
| `/contacts` | Trusted Contacts | `GET/POST /trusted-contacts` (strict E.164 phone validation), `PATCH/DELETE /{id}`, `/refresh-verification`, `/resend-verification`, `/test` |
| `/notifications` | Notification History | `GET /notifications` |
| `/detections` | Obstacle Detection & Alerts | On-device TF.js COCO-SSD live camera & photo analysis, `POST/GET /detection-events`, `GET /detection-events/nearby`, `GET /hazards/nearby`, `POST /voice/obstacle-alert` |
| `/settings` | Settings | `PATCH /riders/{id}` (phone, home city, language sync, optional 4–6 digit PIN), sign out |

## 9. Authentication Behavior

- Rider registration (`POST /api/v1/riders`) returns a one-time Bearer token (`access_token`) managed silently behind the scenes — no raw tokens are shown in the UI.
- Riders choose a 4–6 digit PIN during registration and sign in from any device via `POST /api/v1/riders/login`.
- Session credentials are stored in browser **`localStorage`** and cleared on sign out (which also ends the session on the server) or on expired `401` responses (excluding failed login attempts).
- The Axios interceptor attaches `Authorization: Bearer <token>` only to requests targeting `VITE_API_BASE_URL` (never to third-party domains).
- Safe riding speeds are recommended automatically from live conditions (`recommended_speed_kmh`), so manual riding-speed inputs are no longer shown on Onboarding, Route Planner, or Settings.

## 10. Location Permissions & Safety

- Geolocation is only requested after an explicit user click (route pickup/drop, hazard pin, manual SOS) or while a consented active safety session has auto-updates enabled.
- All normal backend coordinate objects use `{ lat, lon }`; GeoJSON route geometries use `[lon, lat]` and are rendered directly via React Leaflet `<GeoJSON>`.
- Location and guidance stop when the page is closed, another app is open or the screen is off. During a ride the app asks the phone to keep the screen on (Screen Wake Lock) and says so when that is not possible.
- The app can be added to the home screen (`public/manifest.webmanifest`). It has no offline mode: live risk and alerts need a connection.
- **Emergency disclaimer:** Night Rider is a safety monitoring assistant, not an emergency service. In an emergency, call **112**.

## 11. Backend Endpoint Notes & Discrepancies

The frontend uses the **actual** FastAPI v0.3 routes and schemas:

- Voice hazard parse: `POST /api/v1/voice/hazard-report/parse`
- Voice hazard submit: `POST /api/v1/voice/hazard-report`
- Voice audio retrieval: `GET /api/v1/voice/audio/{audio_id}.mp3` (uses exact URL returned in `audio.url`)
- Safety location update: `POST /api/v1/safety/location-update`
- Trusted contacts are always created with `channel: "email"`. SMS is not offered, because SMS to Indian numbers needs DLT registration.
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
- Browser `SpeechSynthesis` fallback picks the best available `hi-IN`/`en-IN` voice and includes a safety timeout so controls never stay stuck on `"Stop"`. Real cached Polly MP3s (`provider: "cache"`) play directly; silent mock placeholder clips (`provider: "mock"`) fall back automatically to browser speech.
- On-device detection uses TensorFlow.js COCO-SSD in the browser (no photos or video leave the device); low visibility can still hide obstacles from a camera, so nearby rider alerts are polled and spoken automatically.
- Manual SOS (`POST /api/v1/alerts`) logs via `LogNotifier` by default unless `ALERT_NOTIFIER=sns` is configured on the backend.

## 14. Troubleshooting

- **"Unable to connect to Night Rider"**: Verify the backend is running on the URL set in `frontend/.env` (`VITE_API_BASE_URL`) and that PostgreSQL is healthy.
- **401 Unauthorized on Safety / Voice / Contacts**: Register a rider or enter a valid Bearer token on `/onboarding`.
- **Map tiles blank**: Check internet access to `tile.openstreetmap.org`.
- **422 on Route Planner**: Ensure departure time is within the backend's allowed window (up to 1 h past, 48 h ahead) and pickup/drop are inside India coverage bounds.
