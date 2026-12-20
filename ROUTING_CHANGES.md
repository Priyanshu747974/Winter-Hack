# Night Rider backend v0.2: risk-aware mapping and routing

Extension of backend v0.1. Nothing was rebuilt, renamed or removed.

## Results

- Full test suite: **148 passed** (the original **71 all still pass**, unchanged, plus 77 new). `ruff check .` is clean.
- All new tests use mocked OSRM, Open-Meteo, elevation and Nominatim. None needs the network.
- Live check: the real server (uvicorn + PostgreSQL) was run against a **local fake OSRM** serving the test
  fixture. `/route/generate` and `/route/alternatives` answered 200. Open-Meteo was blocked in the build
  sandbox, so the response correctly reported weather and elevation as `unavailable`, with `null` scores
  rather than zeros, and gave no recommendation.
- **Not tested** against the live public OSRM, Open-Meteo or Nominatim servers, because the sandbox network blocks them.

## Breaking changes

**None to existing endpoints or response contracts.** Additive changes only:

- Error JSON for the **new routing errors** carries an extra `code` field. Existing errors are unchanged:
  `{"detail": ...}` only.
- `POST /route/risk` now also **accepts** `hill_mode: "auto" | "on" | "off"` and `departure_time` (an alias of
  `depart_at`). Its response shape and default straight-line provider are unchanged.
- When `ROUTING_PROVIDER=osrm`, `/route/risk` now asks OSRM for `steps` and `annotations` too. Failures still
  return 503 as before.
- `GET /weather/*` responses are unchanged. Open-Meteo is now also asked for `apparent_temperature` and `us_aqi`.
  These two values are used only in the new route segments.

## Files added

| File | Purpose |
| --- | --- |
| `backend/app/services/routing_provider.py` | OSRM provider abstraction: HTTP, parsing, error mapping, route cache |
| `backend/app/services/segmentation.py` | ~1 km segments along road geometry + ETAs (reuses `geo.split_polyline`) |
| `backend/app/services/elevation_service.py` | Cached, configurable elevation (Open-Meteo via existing client / Open Topo Data / none) |
| `backend/app/services/route_ranking.py` | Route statistics, safety ranking, explanation (pure) |
| `backend/app/services/route_analysis_service.py` | Orchestration for /route/generate and /route/alternatives |
| `backend/app/services/geocoding_service.py` | Nominatim search / reverse, cached and rate-limited |
| `backend/app/schemas/routing.py` | Request/response schemas (GeoJSON LineStrings) |
| `backend/docs/examples/route_alternatives_response.json` | Full example response (synthetic data) for frontend work |
| `backend/tests/routing_fakes.py` | Synthetic OSRM payloads + fake providers |
| `backend/tests/fixtures/osrm_shimla_kufri.json` | Synthetic OSRM response fixture |
| `backend/tests/test_routing_provider.py` | OSRM parsing, params, errors, timeouts, cache, legacy adapter (16 tests) |
| `backend/tests/test_segmentation.py` | 1 km split, short final segment, geometry kept, distances, ETAs (10) |
| `backend/tests/test_route_ranking.py` | Closure exclusion, safest-not-shortest, tie-breaks, single route, no data (8) |
| `backend/tests/test_elevation_service.py` | Cache, provider failure, disabled, NaN, Open Topo Data (5) |
| `backend/tests/test_route_analysis.py` | Weather at ETA, batching, hill mode, five risks, reports, expiry, closures, failures, validation (23) |
| `backend/tests/test_route_api.py` | Endpoints with real app + DB: schemas, GeoJSON order, DB reports, expired reports, errors, legacy compat, geocoding (13) |
| `backend/tests/test_geocoding.py` | Nominatim parsing, cache, errors (2) |
| `ROUTING_CHANGES.md` | This file |

## Files modified (and why)

| File | Change | Why it had to change |
| --- | --- | --- |
| `backend/app/services/route_service.py` | The body of the scoring loop moved into `segment_terrain()`, `score_segment()`, `reports_near()`, `report_floor()` and `find_hour()`. `NearbyReport` gained optional `expires_at`, `note` and `created_at`. `OsrmRouter` now delegates to the new provider. | This lets `/route/alternatives` use **the same** hill-mode, risk-engine and report-floor code instead of a copy, and leaves one OSRM client. `/route/risk` output is identical: its 3 tests pass unchanged. |
| `backend/app/services/risk_engine.py` | Added the pure `hill_reason()`. `is_hill()` now returns `hill_reason() is not None`. | The API needs to say *why* hill mode is on (manual, elevation or slope) without restating the rules. The logic is the same. |
| `backend/app/services/weather_service.py` | Adds `apparent_temperature` to the forecast and `us_aqi` to air quality. `HourlyWeather` gets two optional fields. `parse_air_quality` and `merge_air` take optional arguments. | The spec asks for apparent temperature and AQI per segment. Both are informational: no score uses them. |
| `backend/app/services/hazard_service.py` | `reports_along()` fills the new optional `NearbyReport` fields. | So segments can show a report's note and expiry |
| `backend/app/api/routes/route.py` | Adds 4 endpoints. `/route/risk` is untouched. | New API |
| `backend/app/api/deps.py` | Adds providers for the router, elevation, geocoder and analysis service. Caches live on `app.state`. | Dependency injection and test overrides |
| `backend/app/schemas/route.py` | `RouteRiskRequest` also accepts `"auto"`, `"on"` and `"off"`, plus a `departure_time` alias. | Lets `/route/risk` take the new request format. Additive only. |
| `backend/app/core/config.py` | New settings (OSRM profile, timeouts, limits, coverage, elevation, geocoder) | Configuration through the environment |
| `backend/app/core/errors.py` | New errors `NoRouteError` (404), `OutOfCoverageError` (422), `UpstreamTimeoutError` (504) and `UpstreamBadResponseError` (502). A `code` field is added for these only. | Clear errors for the routing failures |
| `backend/app/utils/geo.py` | Adds `lonlat_to_latlon`, `to_geojson_linestring`, `cumulative_distances_m`, `interpolate_series` and `in_bbox` | Geometry helpers. Existing functions are unchanged. |
| `backend/.env.example` | New variables | Configuration |
| `backend/README.md` | New section 10: architecture, config, examples, methodology, frontend contract, limits. Test counts and routing notes updated. | Documentation |
| `ARCHITECTURE.md` | Notes for v0.2 and the new endpoint rows | Keeps the design doc true |

## Files deleted

None.

## Database

No schema change and no migration for v0.2 routing. Route results depend on the live forecast and on reports that expire,
so they are not stored.

## Subsequent Updates (Pan-India & Safe Speed)

- `MAX_WAYPOINT_SNAP_M` raised from `1000.0` m to `4000.0` m (in `backend/app/core/config.py` and `.env.example`) so rural, coastal, and hill pins away from main arterial roads still route cleanly.
- `RouteAnalysisService.analyse()` now appends a `data_quality.notes` warning whenever pickup or drop snaps more than `300 m` to the nearest routable road.
- `risk_engine.recommended_speed_limit()` computes `recommended_speed_kmh` and `speed_advice` on every `RiskScore` based on visibility/fog, black ice, snowfall, hill terrain, and severe wind chill (mirrored per-route in the frontend Route Planner).
