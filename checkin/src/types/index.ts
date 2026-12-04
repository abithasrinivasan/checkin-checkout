/**
 * CampusPass Core TypeScript Data Models
 * Aligned with Phase 4 Technical Analysis & Phase 5 Implementation Blueprint
 */

// --- Status Types & String Unions ---

export type VisitStatus = 
  | 'PENDING'
  | 'APPROVED'
  | 'INSIDE'
  | 'CHECKED_OUT'
  | 'REJECTED';

export type VerificationStatus = 
  | 'pending' 
  | 'verified' 
  | 'failed' 
  | 'manual_override'
  | 'PENDING'
  | 'CAPTURED'
  | 'VERIFIED'
  | 'FAILED'
  | 'BYPASS';

export type GpsPermissionStatus = 
  | 'not_requested' 
  | 'pending' 
  | 'granted' 
  | 'denied' 
  | 'unsupported'
  | 'timeout'
  | 'unavailable'
  | 'insecure_context'
  | 'NOT_REQUESTED'
  | 'PENDING'
  | 'GRANTED'
  | 'DENIED'
  | 'UNSUPPORTED'
  | 'TIMEOUT'
  | 'UNAVAILABLE'
  | 'INSECURE_CONTEXT';

export type GeofenceStatus = 
  | 'INSIDE_CAMPUS'
  | 'OUTSIDE_CAMPUS'
  | 'LOCATION_UNCERTAIN'
  | 'LOCATION_STALE'
  | 'LOCATION_UNAVAILABLE'
  | 'PERMISSION_NOT_GRANTED';

export type EntryExitStatus = 
  | 'registered' 
  | 'approved_inside' 
  | 'exited' 
  | 'rejected'
  | VisitStatus;

export type GroupStatus = 
  | 'draft' 
  | 'scanning' 
  | 'verifying' 
  | 'submitted' 
  | 'active_on_campus' 
  | 'completed'
  | 'DRAFT'
  | 'PENDING'
  | 'APPROVED'
  | 'COMPLETED'
  | 'CANCELLED';

export type SecurityRole = 'GUARD' | 'HEAD_SECURITY' | 'ADMIN' | 'SECURITY';
export type SecurityShift = 'MORNING' | 'AFTERNOON' | 'NIGHT';

// --- GPS Coordinates Model ---

export interface GpsCoordinates {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: string;
  geofenceStatus?: GeofenceStatus;
  distanceFromCenterMeters?: number;
  isStale?: boolean;
}

// --- 1. Visitor Data Model ---
// Represents an individual human profile. A returning visitor retains their visitorId.

export interface AdditionalVisitorInfo {
  fullName: string;
  phone?: string;
}

export interface Visitor {
  visitorId: string;                // e.g. "CPV-2026-0001"
  fullName: string;
  phone: string;
  email?: string;
  companyName?: string;             // Organization, College, or Company name
  purpose: string;
  hostName: string;                 // Person or Faculty to meet
  hostDepartment?: string;
  visitorCount?: number;            // Total visitors included in registration (min 1)
  additionalVisitors?: AdditionalVisitorInfo[]; // Accompanying visitors when visitorCount > 1
  groupId?: string;                 // Set if visitor is part of a group delegation
  isLeader?: boolean;
  faceImagePath?: string;           // Base64 or Firebase Storage bucket path
  photoUrl?: string;                // Canonical Supabase photo URL alias
  faceImageHash?: string;           // 64-bit dHash for duplicate prevention
  faceVerificationStatus: VerificationStatus;
  faceConfidence?: number;
  faceScanTimestamp?: string;
  otpVerificationStatus: VerificationStatus;
  otpVerifiedAt?: string;
  gpsPermissionStatus: GpsPermissionStatus;
  gpsCoordinates?: GpsCoordinates;
  consentGiven: boolean;            // DPDP Act 2023 consent
  isMinor?: boolean;
  minorConsentVerified?: boolean;
  createdAt: string;                // ISO 8601 string
  updatedAt?: string;
  individualAccessToken?: string;   // One-time registration or review token
  checkoutQrToken?: string;         // Dedicated opaque, revocable checkout QR token (never same as GPS token)
}

// --- 2. VisitorGroup Data Model ---
// Represents a contingent or delegation registered by a designated Team Leader.

export interface VisitorGroup {
  groupId: string;                  // e.g. "CPG-2026-0001"
  companyName: string;              // Institution or Organization name
  leaderId?: string;                // Visitor ID of the team leader
  leaderName: string;
  leaderPhone: string;
  purpose: string;
  hostName: string;
  hostDepartment?: string;
  expectedCount: number;
  createdAt: string;
  updatedAt?: string;
  groupStatus: GroupStatus;
  memberIds: string[];              // Array of Visitor IDs in this group
}

// --- 3. VisitorMember Data Model ---
// Represents a specific member in the group roster with independent verification states.

export interface VisitorMember {
  memberId: string;                 // Unique Visitor ID
  groupId: string;                  // Associated Group ID
  fullName: string;
  phone: string;
  isLeader: boolean;
  faceCaptured: boolean;
  faceImagePath?: string;
  faceImageHash?: string;
  faceVerificationStatus: VerificationStatus;
  otpStatus: 'PENDING' | 'SENT' | 'VERIFIED' | 'FAILED' | VerificationStatus;
  otpVerifiedAt?: string;
  gpsStatus: GpsPermissionStatus;
  gpsCoordinates?: GpsCoordinates;
  visitId?: string;                 // Linked individual visit record
  createdAt: string;
}

// --- 4. VisitRecord Data Model ---
// Represents a single physical visit to the campus. 
// A returning visitor receives a new VisitRecord each time they enter.

export interface VisitRecord {
  visitId: string;                  // e.g. "REC-2026-0001"
  visitorId: string;                // Associated Visitor ID
  groupId?: string;                 // Associated Group ID (if group member)
  gateId?: string;                  // e.g. "gate-01"
  gateName?: string;
  entryStatus: EntryExitStatus;
  exitStatus: 'active' | 'exited_normal' | 'exited_manual' | 'not_entered';
  status?: VisitStatus;
  purpose?: string;
  hostName?: string;
  hostDepartment?: string;
  visitorCount?: number;
  additionalVisitors?: AdditionalVisitorInfo[];
  vehicleNumber?: string;
  entryTime?: string;               // Server check-in timestamp
  exitTime?: string;                // Server check-out timestamp
  checkInTime?: string;             // Supabase column mapping alias
  checkOutTime?: string;            // Supabase column mapping alias
  lastLatitude?: number;
  lastLongitude?: number;
  lastAccuracy?: number;
  lastLocationTimestamp?: string;
  geofenceStatus?: GeofenceStatus;
  distanceFromCampusMeters?: number;
  consecutiveOutsideCount?: number;
  possibleExitAlert?: boolean;
  locationPermissionStatus?: GpsPermissionStatus;
  approvedByGuardId?: string;
  rejectionReason?: string;
  securityNotes?: string;
  securityOfficerId?: string;       // Backward compatibility alias
  createdAt: string;
  updatedAt?: string;
}

// --- 5. SecurityUser Data Model ---
// Represents authorized security personnel operating turnstiles and gate checkpoints.

export interface SecurityUser {
  userId: string;                   // e.g. "SEC-104"
  badgeNumber: string;              // Guard badge ID
  fullName: string;
  role: SecurityRole;
  assignedGateId: string;
  assignedGateName: string;
  activeShift: SecurityShift;
  isActive: boolean;
  lastLoginAt?: string;
}

// --- 6. SecurityLog Data Model ---
// Immutable audit record of security actions for compliance and reporting.

export interface SecurityLog {
  logId: string;                    // e.g. "LOG-2026-0001"
  timestamp: string;                // ISO 8601 server timestamp
  action: 
    | 'VISITOR_REGISTERED'
    | 'OTP_SENT'
    | 'OTP_VERIFIED'
    | 'GPS_CAPTURED'
    | 'GUARD_APPROVED'
    | 'GUARD_REJECTED'
    | 'VISITOR_CHECKOUT'
    | 'MANUAL_OVERRIDE';
  actorId: string;                  // User ID or Guard ID
  actorRole: 'VISITOR' | 'LEADER' | 'GUARD' | 'SYSTEM' | 'ADMIN';
  targetVisitId?: string;
  targetVisitorId?: string;
  targetGroupId?: string;
  gateId?: string;
  details?: Record<string, unknown> | string;
}

// --- Dashboard & Operational Statistics ---

export interface SecurityStats {
  totalRegistered: number;
  currentlyInside: number;
  exitedCount: number;
  pendingVerification: number;
  activeGroups: number;
}

export interface ActiveCheckoutSession {
  token: string;
  visitorId: string;
  visitId: string;
  phone?: string;
  issuedAt?: string;
  expiresAt?: string;
}

export interface CheckoutResult {
  success: boolean;
  message: string;
  visitRecord?: VisitRecord;
  visitor?: Visitor;
  checkoutTime?: string;
  alreadyCheckedOut?: boolean;
  errorCode?:
    | 'NO_TOKEN'
    | 'NOT_FOUND'
    | 'NOT_INSIDE'
    | 'ALREADY_CHECKED_OUT'
    | 'INVALID_TOKEN'
    | 'PERMISSION_DENIED'
    | 'SERVER_ERROR';
}
