/**
 * CampusPass Configuration Constants
 * Aligned with Phase 5 Implementation Blueprint & Stage 10 Geolocation Specifications
 */

/**
 * Campus Geofence Configuration
 * -------------------------------------------------------------------------------------------------
 * IMPORTANT:
 * The coordinates below are DEVELOPMENT PLACEHOLDERS.
 * System administrators must update `latitude`, `longitude`, and `radiusMeters`
 * to match their physical campus perimeter before deployment.
 * -------------------------------------------------------------------------------------------------
 */
export interface CampusGeofenceConfig {
  institutionName: string;
  campusName: string;
  isConfigured: boolean; // Flag indicating whether actual production coordinates are set
  latitude: number; // Latitude of campus perimeter center (Dev placeholder)
  longitude: number; // Longitude of campus perimeter center (Dev placeholder)
  radiusMeters: number; // Radius in meters defining campus geofence boundary
  maxAcceptableAccuracyMeters: number; // Readings with accuracy worse than this threshold are marked UNCERTAIN
  locationUpdateIntervalMs: number; // Client polling/refresh interval (foreground tracking)
  minIntervalBetweenUpdatesMs: number; // Minimum interval between accepted updates (rate limit)
  staleThresholdMs: number; // Age threshold after which last location reading is marked STALE
  consecutiveOutsideForAlert: number; // Number of consecutive OUTSIDE readings to trigger POSSIBLE_EXIT alert
}

export const CAMPUS_GEOFENCE_CONFIG: CampusGeofenceConfig = {
  institutionName: 'Apex Institute of Technology & Management',
  campusName: 'Main Campus Perimeter',
  isConfigured: false, // Explicitly marked as dev placeholder
  latitude: 13.0827, // Dev placeholder (Chennai, TN central coordinates)
  longitude: 80.2707, // Dev placeholder
  radiusMeters: 350, // 350-meter campus perimeter radius
  maxAcceptableAccuracyMeters: 50, // 50-meter max acceptable GPS accuracy radius
  locationUpdateIntervalMs: 20000, // 20 seconds foreground refresh interval
  minIntervalBetweenUpdatesMs: 10000, // 10 seconds minimum interval to prevent spamming
  staleThresholdMs: 120000, // 2 minutes: if no updates within 2 min, mark as STALE
  consecutiveOutsideForAlert: 3, // 3 consecutive outside readings trigger POSSIBLE_EXIT alert
};

export const APP_CONFIG = {
  appName: 'CampusPass',
  tagline: 'QR-Based Group Visitor Registration & Face Verification System',
  institutionName: CAMPUS_GEOFENCE_CONFIG.institutionName,
  defaultGate: {
    id: 'gate-01',
    name: 'North Main Gate',
    code: 'GATE-01-N',
  },
  sessionStorageKeys: {
    activeGroupId: 'campuspass_active_group_id',
    activeVisitorId: 'campuspass_active_visitor_id',
    activeVisitToken: 'campuspass_active_visit_token',
    securitySession: 'campuspass_security_session',
  },
  timeouts: {
    otpCountdownSeconds: 60,
    w3cGpsTimeoutMs: 10000,
  },
  registration: {
    minVisitorsPerPass: 1,
    maxVisitorsPerPass: 10,
  },
  geofence: {
    targetLatitude: CAMPUS_GEOFENCE_CONFIG.latitude,
    targetLongitude: CAMPUS_GEOFENCE_CONFIG.longitude,
    maxRadiusMeters: CAMPUS_GEOFENCE_CONFIG.radiusMeters,
  },
};


