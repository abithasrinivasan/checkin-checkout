/**
 * Checkout CampusPass Core TypeScript Models & Contracts
 * Independent Checkout Application sharing Supabase Backend with Check-in App
 */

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

export interface Visitor {
  visitorId: string;                // e.g. "CPV-2026-0001"
  fullName: string;
  phone: string;
  email?: string;
  companyName?: string;             // Organization, College, or Company name
  purpose: string;
  hostName: string;                 // Person or Faculty to meet
  hostDepartment?: string;
  groupId?: string;
  isLeader?: boolean;
  faceImagePath?: string;
  photoUrl?: string;
  faceVerificationStatus?: VerificationStatus;
  otpVerificationStatus?: VerificationStatus;
  otpVerifiedAt?: string;
  gpsPermissionStatus?: GpsPermissionStatus;
  consentGiven?: boolean;
  createdAt?: string;
  updatedAt?: string;
  individualAccessToken?: string;   // Active visit-bound private token
  checkoutQrToken?: string;         // Dedicated opaque Checkout QR token (CPQR.v1.<token>)
  organization?: string;
}

export interface VisitRecord {
  visitId: string;                  // e.g. "REC-2026-0001"
  visitorId: string;                // Associated Visitor ID
  groupId?: string;
  gateId?: string;
  gateName?: string;
  entryStatus: EntryExitStatus;
  exitStatus: 'active' | 'exited_normal' | 'exited_manual' | 'not_entered';
  status?: VisitStatus;
  purpose?: string;
  hostName?: string;
  hostDepartment?: string;
  vehicleNumber?: string;
  entryTime?: string;               // Server check-in timestamp
  exitTime?: string;                // Server check-out timestamp
  checkInTime?: string;             // Supabase column mapping alias
  checkOutTime?: string;            // Supabase column mapping alias
  approvedByGuardId?: string;
  securityNotes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SecurityLog {
  logId: string;
  timestamp: string;
  action:
  | 'VISITOR_REGISTERED'
  | 'OTP_SENT'
  | 'OTP_VERIFIED'
  | 'GUARD_APPROVED'
  | 'GUARD_REJECTED'
  | 'VISITOR_CHECKOUT'
  | 'MANUAL_OVERRIDE';
  actorId: string;
  actorRole: 'VISITOR' | 'LEADER' | 'GUARD' | 'SYSTEM' | 'ADMIN';
  targetVisitId?: string;
  targetVisitorId?: string;
  gateId?: string;
  details?: Record<string, unknown> | string;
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
