/**
 * Exact endpoint paths matching Night Rider Backend v0.3 FastAPI routers.
 * Prefix (/api/v1) comes from VITE_API_BASE_URL.
 */
export const ENDPOINTS = {
  // Core & Integrations
  health: '/health',
  integrationsStatus: '/integrations/status',
  zones: '/zones',
  zone: (zoneId: string) => `/zones/${encodeURIComponent(zoneId)}`,

  // Weather
  weatherCurrent: '/weather/current',
  weatherHourly: '/weather/hourly',

  // Risk
  riskCurrent: '/risk/current',
  riskHourly: '/risk/hourly',
  riskExplain: '/risk/explain',
  riskCompare: '/risk/compare',
  riskMethodology: '/risk/methodology',

  // Shift planner & logs
  shiftPlan: '/shift/plan',
  shiftLogs: '/shift/logs',
  shiftLog: (logId: string) => `/shift/logs/${encodeURIComponent(logId)}`,
  shiftLogEnd: (logId: string) => `/shift/logs/${encodeURIComponent(logId)}/end`,

  // Routing & Geocoding
  routeAlternatives: '/route/alternatives',
  routeGenerate: '/route/generate',
  routeRisk: '/route/risk',
  routeGeocode: '/route/geocode',
  routeReverseGeocode: '/route/reverse-geocode',

  // Hazards
  hazards: '/hazards',
  hazardsNearby: '/hazards/nearby',
  hazard: (hazardId: string) => `/hazards/${encodeURIComponent(hazardId)}`,

  // Riders & Tokens
  riders: '/riders',
  riderLogin: '/riders/login',
  riderLogout: '/riders/logout',
  rider: (riderId: string) => `/riders/${encodeURIComponent(riderId)}`,
  riderAccessToken: (riderId: string) => `/riders/${encodeURIComponent(riderId)}/access-token`,
  riderTrustedContact: (riderId: string) => `/riders/${encodeURIComponent(riderId)}/trusted-contact`,
  riderAlerts: (riderId: string) => `/riders/${encodeURIComponent(riderId)}/alerts`,
  riderShiftLogs: (riderId: string) => `/riders/${encodeURIComponent(riderId)}/shift-logs`,

  // Alerts (manual SOS)
  alerts: '/alerts',
  alert: (alertId: string) => `/alerts/${encodeURIComponent(alertId)}`,
  alertLocation: (alertId: string) => `/alerts/${encodeURIComponent(alertId)}/location`,
  alertStatus: (alertId: string) => `/alerts/${encodeURIComponent(alertId)}/status`,

  // Voice (v0.3) — exact backend routes
  voiceWarnings: '/voice/warnings',
  voiceObstacleAlert: '/voice/obstacle-alert',
  voicePhrases: '/voice/phrases',
  voiceAudio: (audioId: string) => `/voice/audio/${encodeURIComponent(audioId)}.mp3`,
  voiceHazardParse: '/voice/hazard-report/parse',
  voiceHazardSubmit: '/voice/hazard-report',

  // Rider Safety (v0.3) — exact backend routes
  safetySessions: '/safety/sessions',
  safetySessionActive: '/safety/sessions/active',
  safetySession: (sessionId: string) => `/safety/sessions/${encodeURIComponent(sessionId)}`,
  safetySessionPause: (sessionId: string) => `/safety/sessions/${encodeURIComponent(sessionId)}/pause`,
  safetySessionBreak: (sessionId: string) => `/safety/sessions/${encodeURIComponent(sessionId)}/break`,
  safetySessionResume: (sessionId: string) => `/safety/sessions/${encodeURIComponent(sessionId)}/resume`,
  safetySessionEnd: (sessionId: string) => `/safety/sessions/${encodeURIComponent(sessionId)}/end`,
  safetySessionEvents: (sessionId: string) => `/safety/sessions/${encodeURIComponent(sessionId)}/events`,
  safetyLocationUpdate: '/safety/location-update',
  safetyCheckinsPending: '/safety/checkins/pending',
  safetyCheckinConfirm: (checkinId: string) =>
    `/safety/checkins/${encodeURIComponent(checkinId)}/confirm`,

  // Trusted Contacts (v0.3)
  trustedContacts: '/trusted-contacts',
  trustedContact: (contactId: string) => `/trusted-contacts/${encodeURIComponent(contactId)}`,
  trustedContactRefresh: (contactId: string) =>
    `/trusted-contacts/${encodeURIComponent(contactId)}/refresh-verification`,
  trustedContactResend: (contactId: string) =>
    `/trusted-contacts/${encodeURIComponent(contactId)}/resend-verification`,
  trustedContactTest: (contactId: string) => `/trusted-contacts/${encodeURIComponent(contactId)}/test`,

  // Notifications & Detection Events (v0.3)
  notifications: '/notifications',
  detectionEvents: '/detection-events',
  detectionEventsNearby: '/detection-events/nearby',
} as const;
