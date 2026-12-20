/**
 * Strictly typed API contracts matching Night Rider Backend v0.3 Pydantic schemas.
 * GeoJSON geometries use [lon, lat]; all other coordinate objects use { lat, lon }.
 */

export type RiskLevel = 'green' | 'amber' | 'red';
export type HazardCategory = 'fog' | 'chill' | 'ice' | 'snow' | 'air';
export type Language = 'hi' | 'en';
export type DataStatus = 'ok' | 'partial' | 'unavailable';
export type HillModeOption = 'auto' | 'on' | 'off';

export interface Coordinates {
  lat: number;
  lon: number;
}

export interface LocationOut {
  zone_id: string | null;
  name: string;
  lat: number;
  lon: number;
  elevation_m: number | null;
  is_hill: boolean;
}

/* ---------------- Health & Integrations ---------------- */
export interface HealthOut {
  status: string;
  db: string;
  version: string;
}

export interface IntegrationStatus {
  aws_mode: string;
  polly: string;
  sns: string;
  audio_storage: string;
  aws_region: string;
  polly_voice: string;
  sns_topic_configured: boolean;
  scheduler: string;
  alert_notifier: string;
  note: string;
}

/* ---------------- Zones ---------------- */
export interface ZoneOut {
  id: string;
  name: string;
  city: string;
  lat: number;
  lon: number;
  elevation_m: number;
  is_hill: boolean;
}

/* ---------------- Riders & Auth ---------------- */
export interface LegacyTrustedContact {
  name: string;
  phone: string;
  email?: string | null;
}

export interface RiderCreate {
  display_name: string;
  phone: string;
  pin?: string | null;
  language: Language;
  riding_speed_kmh: number;
  home_zone_id?: string | null;
  trusted_contact?: LegacyTrustedContact | null;
}

export interface RiderUpdate {
  display_name?: string | null;
  phone?: string | null;
  pin?: string | null;
  language?: Language | null;
  riding_speed_kmh?: number | null;
  home_zone_id?: string | null;
}

export interface RiderLogin {
  phone: string;
  pin: string;
}

export interface RiderOut {
  id: string;
  display_name: string;
  phone: string | null;
  has_pin?: boolean;
  language: Language;
  riding_speed_kmh: number;
  home_zone_id: string | null;
  trusted_contact: LegacyTrustedContact | null;
  created_at: string;
  updated_at: string;
}

export interface RiderCreatedOut extends RiderOut {
  access_token: string | null;
}

export interface AccessTokenOut {
  rider_id: string;
  access_token: string;
  token_type: string;
  note: string;
}

/* ---------------- Weather ---------------- */
export interface WeatherHour {
  time: string;
  temp_c: number | null;
  humidity_pct: number | null;
  wind_kmh: number | null;
  visibility_m: number | null;
  precip_mm: number | null;
  rain_mm: number | null;
  rain_6h_mm: number | null;
  snowfall_cm: number | null;
  freezing_level_m: number | null;
  pm25: number | null;
}

export interface CurrentWeatherOut {
  location: LocationOut;
  weather: WeatherHour;
  source: string;
}

export interface HourlyWeatherOut {
  location: LocationOut;
  hours: WeatherHour[];
  source: string;
}

/* ---------------- Risk ---------------- */
export interface RiskInputsOut {
  visibility_m: number | null;
  temp_c: number | null;
  wind_kmh: number | null;
  humidity_pct: number | null;
  rain_6h_mm: number | null;
  snowfall_cm: number | null;
  freezing_level_m: number | null;
  pm25: number | null;
  elevation_m: number | null;
  grade_pct: number | null;
  hill_mode: boolean | null;
  closure_reported: boolean;
}

export interface HazardScores {
  fog: number;
  chill: number;
  ice: number;
  snow: number;
  air: number;
}

export interface RiskScore {
  valid_hour: string | null;
  inputs: RiskInputsOut;
  feels_like_riding_c: number | null;
  scores: HazardScores;
  ride_risk: number;
  level: RiskLevel;
  dominant: HazardCategory;
  reasons: string[];
  recommended_speed_kmh?: number | null;
  speed_advice?: string | null;
}

export interface CurrentRiskOut {
  location: LocationOut;
  risk: RiskScore;
}

export interface HourlyRiskOut {
  location: LocationOut;
  hours: RiskScore[];
}

export interface HazardExplanation {
  hazard: HazardCategory;
  score: number;
  level: RiskLevel;
  reason: string | null;
  method: string;
  thresholds: Record<string, number>;
}

export interface RiskExplanationOut {
  location: LocationOut;
  valid_hour: string | null;
  ride_risk: number;
  level: RiskLevel;
  dominant: HazardCategory;
  summary: string;
  hazards: HazardExplanation[];
  disclaimer: string;
}

export interface CompareEntry {
  location: LocationOut;
  risk: RiskScore;
}

export interface CompareOut {
  valid_hour: string | null;
  entries: CompareEntry[];
  safer: string | null;
  summary: string;
}

export interface MethodologyOut {
  formula: string;
  levels: Record<string, string>;
  hazards: Record<string, string>;
  thresholds: Record<string, Record<string, number>>;
  disclaimer: string;
}

/* ---------------- Shift Planner & Logs ---------------- */
export interface TimeWindow {
  start: string;
  end: string;
  hours: number;
  level: RiskLevel | null;
  dominant: HazardCategory | null;
  label: string;
}

export interface DangerousHour {
  hour: string;
  ride_risk: number;
  dominant: HazardCategory;
  reasons: string[];
}

export interface ShiftPlanOut {
  location: LocationOut;
  shift_date: string;
  hours: RiskScore[];
  best_window: TimeWindow | null;
  avoid: TimeWindow[];
  dangerous_hours: DangerousHour[];
  summary: string;
}

export interface ShiftLogCreate {
  rider_id: string;
  zone_id?: string | null;
  lat?: number | null;
  lon?: number | null;
  location_name?: string | null;
  started_at?: string | null;
}

export interface ShiftLogEnd {
  ended_at?: string | null;
}

export interface ShiftLogOut {
  id: string;
  rider_id: string;
  zone_id: string | null;
  lat?: number | null;
  lon?: number | null;
  location_name?: string | null;
  started_at: string;
  ended_at: string | null;
  worst_level: RiskLevel | null;
  worst_ride_risk: number | null;
  conditions: {
    hours_recorded?: number;
    note?: string;
    min_visibility_m?: number | null;
    min_feels_like_c?: number | null;
    risky_hours?: Array<{
      hour: string;
      level: string;
      dominant: string;
      ride_risk: number;
      visibility_m: number | null;
      feels_like_riding_c: number | null;
    }>;
  } | null;
}

/* ---------------- Road Routing & Alternatives ---------------- */
export interface LineString {
  type: 'LineString';
  /** GeoJSON order: [lon, lat] */
  coordinates: [number, number][];
}

export interface RoutePlanRequest {
  pickup: Coordinates;
  drop: Coordinates;
  departure_time?: string | null;
  alternatives?: boolean;
  profile?: string | null;
  hill_mode?: HillModeOption;
  riding_speed_kmh?: number;
}

export interface RouteStepOut {
  instruction: string;
  maneuver: string;
  modifier: string | null;
  road_name: string;
  distance_m: number;
  duration_s: number;
  location: Coordinates;
}

export interface WaypointOut {
  name: string;
  location: Coordinates;
  snap_distance_m: number | null;
}

export interface ProviderMeta {
  name: string;
  profile: string;
  alternatives_requested: boolean;
  routes_returned: number;
  note: string;
}

export interface GeneratedRoute {
  route_id: string;
  provider_index: number;
  summary: string;
  distance_m: number;
  distance_km: number;
  duration_s: number;
  duration_min: number;
  start: Coordinates;
  destination: Coordinates;
  geometry: LineString;
  steps: RouteStepOut[];
  waypoints: WaypointOut[];
}

export interface RouteGenerateOut {
  request_id: string;
  generated_at: string;
  pickup: Coordinates;
  drop: Coordinates;
  provider: ProviderMeta;
  routes: GeneratedRoute[];
}

export interface SegmentElevation {
  status: DataStatus;
  start_m: number | null;
  end_m: number | null;
  mean_m: number | null;
  slope_pct: number | null;
}

export interface SegmentHillMode {
  active: boolean;
  source: 'manual' | 'elevation' | 'slope' | 'off' | 'manual-off' | 'unknown';
  mountain_hazard: boolean;
}

export interface SegmentWeather {
  status: DataStatus;
  valid_hour: string | null;
  grid_cell: Coordinates | null;
  temp_c: number | null;
  apparent_temp_c: number | null;
  humidity_pct: number | null;
  visibility_m: number | null;
  wind_kmh: number | null;
  precip_mm: number | null;
  snowfall_cm: number | null;
  pm25: number | null;
  us_aqi: number | null;
  missing: string[];
}

export interface SegmentHazardReport {
  id: string;
  type: string;
  severity: number;
  note: string | null;
  distance_m: number;
  min_risk: number;
  expires_at: string | null;
}

export interface SegmentRisk {
  status: DataStatus;
  fog: number | null;
  chill: number | null;
  ice: number | null;
  snow: number | null;
  air: number | null;
  weather_risk: number | null;
  overall_risk: number | null;
  level: RiskLevel | null;
  classification: 'low' | 'moderate' | 'high' | null;
  color: string | null;
  main_hazard: string | null;
  reasons: string[];
  feels_like_riding_c: number | null;
  detail: RiskScore | null;
}

export interface RouteSegmentOut {
  segment_id: string;
  route_id: string;
  index: number;
  start: Coordinates;
  end: Coordinates;
  geometry: LineString;
  distance_m: number;
  start_offset_m: number;
  cumulative_distance_m: number;
  duration_s: number;
  eta_start: string;
  eta_end: string;
  elevation: SegmentElevation;
  hill_mode: SegmentHillMode;
  weather: SegmentWeather;
  risk: SegmentRisk;
  hazard_reports: SegmentHazardReport[];
  closure: boolean;
}

export interface RouteRiskSummaryOut {
  overall_risk: number | null;
  level: RiskLevel | null;
  main_hazard: string | null;
  max_segment_risk: number | null;
  avg_segment_risk: number | null;
  green_segments: number;
  moderate_segments: number;
  high_segments: number;
  unassessed_segments: number;
  high_risk_distance_m: number;
  moderate_risk_distance_m: number;
  exposure_score: number;
  closure_conflicts: number;
  hill_segments: number;
  text: string;
}

export interface AnalysedRoute extends GeneratedRoute {
  rank: number;
  recommended: boolean;
  excluded: boolean;
  exclusion_reason: string | null;
  risk_summary: RouteRiskSummaryOut;
  segments: RouteSegmentOut[];
}

export interface Recommendation {
  route_id: string | null;
  explanation: string[];
  ranking_rules: string[];
}

export interface DataQuality {
  status: DataStatus;
  weather: DataStatus;
  elevation: DataStatus;
  hazards: DataStatus;
  weather_resolution_km: number;
  notes: string[];
}

export interface RouteAnalysisOut {
  request_id: string;
  generated_at: string;
  departure_time: string;
  pickup: Coordinates;
  drop: Coordinates;
  hill_mode: HillModeOption;
  provider: ProviderMeta;
  recommended_route_id: string | null;
  recommendation: Recommendation;
  routes: AnalysedRoute[];
  data_quality: DataQuality;
  disclaimer: string;
}

/* Legacy /route/risk */
export interface RouteRiskRequest {
  pickup: Coordinates;
  drop: Coordinates;
  depart_at?: string | null;
  riding_speed_kmh?: number;
  hill_mode?: boolean | null;
  path?: Coordinates[] | null;
}

export interface LegacyRouteSegment {
  index: number;
  km_start: number;
  km_end: number;
  coords: [number, number][];
  eta: string;
  elevation_m: number | null;
  grade_pct: number | null;
  hill_mode: boolean;
  risk: RiskScore;
  hazard_ids: string[];
  ride_risk: number;
  level: RiskLevel;
}

export interface RouteRiskOut {
  provider: string;
  distance_km: number;
  duration_min: number;
  hill_mode: boolean;
  segments: LegacyRouteSegment[];
  summary: {
    green_km: number;
    amber_km: number;
    red_km: number;
    worst: {
      segment_index: number;
      km_start: number;
      ride_risk: number;
      dominant: HazardCategory;
    } | null;
    text: string;
  };
}

/* ---------------- Geocoding ---------------- */
export interface Place {
  name: string;
  display_name: string;
  location: Coordinates;
  type: string | null;
  importance: number | null;
  bbox: [number, number, number, number] | null;
}

export interface GeocodeOut {
  query: string;
  count: number;
  results: Place[];
  attribution: string;
}

export interface ReverseGeocodeOut {
  location: Coordinates;
  place: Place | null;
  attribution: string;
}

/* ---------------- Hazards ---------------- */
export type HazardType =
  | 'fog'
  | 'ice'
  | 'snow'
  | 'vehicle'
  | 'accident'
  | 'closure'
  | 'pothole'
  | 'other'
  | 'waterlogging'
  | 'fallen_object'
  | 'animal'
  | 'obstruction';

export type ReportSource = 'voice' | 'tap';

export interface HazardCreate {
  rider_id?: string | null;
  type: HazardType;
  severity: number;
  lat: number;
  lon: number;
  note?: string | null;
  source?: ReportSource;
}

export interface HazardOut {
  id: string;
  rider_id: string | null;
  type: HazardType;
  severity: number;
  lat: number;
  lon: number;
  note: string | null;
  source: ReportSource;
  created_at: string;
  expires_at: string;
}

export interface NearbyHazard extends HazardOut {
  distance_m: number;
}

export interface NearbyHazardsOut {
  count: number;
  hazards: NearbyHazard[];
}

/* ---------------- Alerts (manual SOS) ---------------- */
export type AlertTrigger = 'stillness' | 'hard_stop' | 'manual' | 'missed_checkin';
export type AlertStatus = 'pending' | 'notified' | 'acknowledged' | 'resolved' | 'cancelled';

export interface AlertCreate {
  rider_id: string;
  lat: number;
  lon: number;
  trigger?: AlertTrigger;
  conditions?: Record<string, unknown> | null;
}

export interface AlertOut {
  id: string;
  rider_id: string;
  trigger: AlertTrigger;
  status: AlertStatus;
  last_lat: number;
  last_lon: number;
  last_seen_at: string;
  notified_channel: string | null;
  resolved_at: string | null;
  conditions: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  maps_url: string;
}

/* ---------------- Voice (v0.3) ---------------- */
export interface AudioRef {
  audio_id: string;
  url: string;
  content_type: string;
  provider: string;
  cached: boolean;
}

export interface SpokenText {
  key: string;
  text: string;
  language: Language;
  audio: AudioRef | null;
  fallback: string | null;
}

export interface VoiceWarning extends SpokenText {
  hazard: string;
  score: number | null;
}

export interface ClientScores {
  fog: number;
  chill: number;
  ice: number;
  snow: number;
  air: number;
}

export interface VoiceWarningRequest {
  zone?: string | null;
  lat?: number | null;
  lon?: number | null;
  scores?: ClientScores | null;
  route_level?: RiskLevel | null;
  language?: Language | null;
  include_audio?: boolean;
}

export interface VoiceWarningResponse {
  risk_source: string;
  ride_risk: number | null;
  level: RiskLevel | null;
  warnings: VoiceWarning[];
  suppressed: string[];
}

export type PhraseOut = SpokenText;

export interface TranscriptIn {
  transcript: string;
  lat: number;
  lon: number;
}

export interface CategoryCandidate {
  category: HazardType;
  label_hi: string;
  matched: string[];
}

export interface HazardParseOut {
  transcript: string;
  suggested_category: HazardType;
  confidence: number;
  alternatives: CategoryCandidate[];
  matched: string[];
  needs_confirmation: boolean;
  confirmation: SpokenText;
  lat: number;
  lon: number;
}

export interface VoiceHazardSubmit extends TranscriptIn {
  category: HazardType;
  confirmed: boolean;
  severity: number;
  session_id?: string | null;
}

export interface VoiceHazardOut {
  hazard: HazardOut;
  corrected: boolean;
  suggested_category: HazardType;
  confirmation: SpokenText;
}

/* ---------------- Safety Sessions & Check-ins (v0.3) ---------------- */
export type SessionStatus = 'active' | 'paused' | 'on_break' | 'escalated' | 'ended';
export type CheckinStatus =
  | 'scheduled'
  | 'prompted'
  | 'reminded'
  | 'confirmed'
  | 'escalated'
  | 'cancelled';

export interface SessionStart {
  consent_location: boolean;
  consent_notify_contacts: boolean;
  shift_log_id?: string | null;
  lat?: number | null;
  lon?: number | null;
}

export interface PauseIn {
  minutes: number;
}

export interface CheckinOut {
  id: string;
  session_id: string;
  kind: string;
  status: CheckinStatus;
  scheduled_for: string;
  prompted_at: string | null;
  reminded_at: string | null;
  respond_by: string | null;
  responded_at: string | null;
  escalated_at: string | null;
  message: string | null;
  prompt_audio: AudioRef | null;
}

export interface SessionOut {
  id: string;
  rider_id: string;
  shift_log_id: string | null;
  status: SessionStatus;
  started_at: string;
  ended_at: string | null;
  paused_until: string | null;
  checkin_interval_min: number;
  next_checkin_at: string | null;
  last_confirmed_at: string | null;
  last_lat: number | null;
  last_lon: number | null;
  last_location_at: string | null;
  last_movement_at: string | null;
  consent_location_at: string;
  consent_notify_at: string | null;
  open_checkin: CheckinOut | null;
  notifiable_contacts: number;
  warnings: string[];
  disclaimer: string;
}

export interface LocationUpdate {
  session_id?: string | null;
  lat: number;
  lon: number;
  accuracy_m?: number | null;
  speed_kmh?: number | null;
  moving?: boolean | null;
  recorded_at?: string | null;
}

export interface LocationUpdateOut {
  session_id: string;
  session_status: SessionStatus;
  accepted: boolean;
  moved: boolean;
  stationary_min: number | null;
  inactivity_threshold_min: number;
  concern: string;
  open_checkin: CheckinOut | null;
  note: string | null;
}

export interface AuditEventOut {
  id: number;
  event_type: string;
  data: Record<string, unknown> | null;
  created_at: string;
}

/* ---------------- Trusted Contacts & Notifications (v0.3) ---------------- */
export type ContactChannel = 'email' | 'sms';
export type NotifyOn = 'missed_checkin' | 'inactivity' | 'manual_sos';

export interface ContactCreate {
  name: string;
  relationship?: string | null;
  channel: ContactChannel;
  email?: string | null;
  phone: string;
  notify_on: NotifyOn[];
  consent: boolean;
}

export interface ContactUpdate {
  name?: string | null;
  relationship?: string | null;
  phone?: string | null;
  notify_on?: NotifyOn[] | null;
  is_active?: boolean | null;
}

export interface ContactOut {
  id: string;
  name: string;
  relationship: string | null;
  channel: ContactChannel;
  destination_masked: string;
  phone_masked?: string | null;
  verification_status: string;
  notify_on: NotifyOn[];
  consent_at: string;
  consent_version: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  note: string | null;
}

export interface NotificationOut {
  id: string;
  type: string;
  channel: string;
  status: string;
  delivery_confirmed: boolean;
  contact_id: string | null;
  contact_name: string | null;
  destination_masked: string | null;
  session_id: string | null;
  checkin_id: string | null;
  alert_id: string | null;
  provider: string | null;
  provider_message_id: string | null;
  attempts: number;
  last_error: string | null;
  next_attempt_at: string | null;
  accepted_at: string | null;
  created_at: string;
  updated_at: string;
  status_note: string;
}

export interface ContactTestOut {
  notification: NotificationOut;
}

/* ---------------- Detection Events (v0.3) ---------------- */
export type DetectionCategory =
  | 'truck'
  | 'car'
  | 'bus'
  | 'motorcycle'
  | 'cattle'
  | 'animal_herd'
  | 'other_obstacle';

export interface DetectionIn {
  category: DetectionCategory;
  confidence: number;
  lat: number;
  lon: number;
  detected_at: string;
  session_id?: string | null;
  model_name?: string | null;
  model_version?: string | null;
}

export interface DetectionOut {
  id: string;
  category: DetectionCategory;
  confidence: number;
  lat: number;
  lon: number;
  detected_at: string;
  session_id: string | null;
  model_name: string | null;
  model_version: string | null;
  created_at: string;
  assessment: string;
  note: string;
}

export interface NearbyDetectionOut {
  id: string;
  category: DetectionCategory;
  confidence: number;
  lat: number;
  lon: number;
  distance_m: number;
  detected_at: string;
  assessment: string;
  warning_text_en: string;
  warning_text_hi: string;
}

export interface NearbyDetectionsOut {
  count: number;
  detections: NearbyDetectionOut[];
}
