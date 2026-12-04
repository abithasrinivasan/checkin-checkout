import { Visitor, VisitorGroup, VisitRecord, SecurityStats, SecurityLog, SecurityUser, EntryExitStatus, VisitStatus, GeofenceStatus } from '../types';
import { CAMPUS_GEOFENCE_CONFIG } from '../config/constants';
import { LocationService } from './locationService';

const STORAGE_KEYS = {
  VISITORS: 'campuspass_visitors_v1',
  GROUPS: 'campuspass_groups_v1',
  VISIT_RECORDS: 'campuspass_visit_records_v1',
  SECURITY_USERS: 'campuspass_security_users_v1',
  AUDIT_LOGS: 'campuspass_audit_logs_v1',
  SYSTEM_CONFIG: 'campuspass_config_v1',
};

export interface ComprehensiveSecurityStats extends SecurityStats {
  pendingRequests: number;
  approvedWaiting: number;
  rejectedCount: number;
}

export class StorageService {
  // In-memory cache for session photos to ensure Base64/Blob strings are never permanently stored in LocalStorage
  private static sessionPhotoCache = new Map<string, string>();

  /**
   * Sanitizes a visitor record for LocalStorage persistence:
   * Extracts large Base64 / Blob data URLs into session memory, keeping LocalStorage clean.
   */
  private static sanitizeVisitorForLocalStorage(visitor: Visitor): Visitor {
    if (visitor.faceImagePath && (visitor.faceImagePath.startsWith('data:') || visitor.faceImagePath.startsWith('blob:'))) {
      StorageService.sessionPhotoCache.set(visitor.visitorId, visitor.faceImagePath);
      return { ...visitor, faceImagePath: undefined };
    }
    return visitor;
  }

  // --- Visitors ---

  public static getVisitors(): Visitor[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.VISITORS);
      const list: Visitor[] = data ? JSON.parse(data) : [];
      let needsResave = false;

      const hydrated = list.map((v) => {
        // If an old record contains a Base64 string in LocalStorage, migrate it to session cache
        if (v.faceImagePath && (v.faceImagePath.startsWith('data:') || v.faceImagePath.startsWith('blob:'))) {
          StorageService.sessionPhotoCache.set(v.visitorId, v.faceImagePath);
          needsResave = true;
          return { ...v, faceImagePath: StorageService.sessionPhotoCache.get(v.visitorId) };
        }
        const cached = StorageService.sessionPhotoCache.get(v.visitorId);
        return cached ? { ...v, faceImagePath: cached } : v;
      });

      if (needsResave) {
        const sanitized = hydrated.map((v) => StorageService.sanitizeVisitorForLocalStorage(v));
        localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(sanitized));
      }

      return hydrated;
    } catch {
      return [];
    }
  }

  public static getVisitorById(visitorId: string): Visitor | undefined {
    return this.getVisitors().find((v) => v.visitorId === visitorId);
  }

  public static getVisitorByToken(token: string): Visitor | undefined {
    return this.getVisitors().find((v) => v.individualAccessToken === token);
  }

  public static saveVisitor(visitor: Visitor): void {
    if (visitor.faceImagePath && (visitor.faceImagePath.startsWith('data:') || visitor.faceImagePath.startsWith('blob:'))) {
      StorageService.sessionPhotoCache.set(visitor.visitorId, visitor.faceImagePath);
    }
    const sanitized = this.sanitizeVisitorForLocalStorage(visitor);
    const list = this.getVisitors().map((v) => this.sanitizeVisitorForLocalStorage(v));
    const idx = list.findIndex((v) => v.visitorId === sanitized.visitorId);
    if (idx >= 0) {
      list[idx] = sanitized;
    } else {
      list.unshift(sanitized);
    }
    localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(list));
  }

  public static updateVisitor(visitorId: string, updates: Partial<Visitor>): Visitor | null {
    if (updates.faceImagePath && (updates.faceImagePath.startsWith('data:') || updates.faceImagePath.startsWith('blob:'))) {
      StorageService.sessionPhotoCache.set(visitorId, updates.faceImagePath);
    }
    const list = this.getVisitors().map((v) => this.sanitizeVisitorForLocalStorage(v));
    const idx = list.findIndex((v) => v.visitorId === visitorId);
    if (idx === -1) return null;
    const updated = { ...list[idx], ...updates };
    const sanitized = this.sanitizeVisitorForLocalStorage(updated);
    list[idx] = sanitized;
    localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(list));
    const cachedPhoto = StorageService.sessionPhotoCache.get(visitorId);
    return cachedPhoto ? { ...sanitized, faceImagePath: cachedPhoto } : sanitized;
  }

  public static deleteVisitor(visitorId: string): void {
    StorageService.sessionPhotoCache.delete(visitorId);
    const list = this.getVisitors().filter((v) => v.visitorId !== visitorId);
    const sanitized = list.map((v) => this.sanitizeVisitorForLocalStorage(v));
    localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(sanitized));
  }

  // --- Visitor Groups ---

  public static getGroups(): VisitorGroup[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.GROUPS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  public static getGroupById(groupId: string): VisitorGroup | undefined {
    return this.getGroups().find((g) => g.groupId === groupId);
  }

  public static saveGroup(group: VisitorGroup): void {
    const list = this.getGroups();
    const idx = list.findIndex((g) => g.groupId === group.groupId);
    if (idx >= 0) {
      list[idx] = group;
    } else {
      list.unshift(group);
    }
    localStorage.setItem(STORAGE_KEYS.GROUPS, JSON.stringify(list));
  }

  public static updateGroup(groupId: string, updates: Partial<VisitorGroup>): VisitorGroup | null {
    const list = this.getGroups();
    const idx = list.findIndex((g) => g.groupId === groupId);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...updates };
    localStorage.setItem(STORAGE_KEYS.GROUPS, JSON.stringify(list));
    return list[idx];
  }

  // --- Visit Records ---

  public static getVisitRecords(): VisitRecord[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.VISIT_RECORDS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  public static getVisitRecordByVisitorId(visitorId: string): VisitRecord | undefined {
    return this.getVisitRecords().find((r) => r.visitorId === visitorId);
  }

  public static saveVisitRecord(record: VisitRecord): void {
    const list = this.getVisitRecords();
    const idx = list.findIndex((r) => r.visitId === record.visitId);
    if (idx >= 0) {
      list[idx] = record;
    } else {
      list.unshift(record);
    }
    localStorage.setItem(STORAGE_KEYS.VISIT_RECORDS, JSON.stringify(list));
  }

  public static updateVisitRecord(visitId: string, updates: Partial<VisitRecord>): VisitRecord | null {
    const list = this.getVisitRecords();
    const idx = list.findIndex((r) => r.visitId === visitId);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...updates };
    localStorage.setItem(STORAGE_KEYS.VISIT_RECORDS, JSON.stringify(list));
    return list[idx];
  }

  /**
   * Updates visitor location, evaluates geofence against campus perimeter,
   * performs exit detection caution alerts, and maintains audit logs.
   * Decoupled per visitor (each member reports their own location).
   * NEVER automatically checks out visitors based on GPS.
   */
  public static updateVisitorLocation(params: {
    visitorId: string;
    token?: string;
    latitude: number;
    longitude: number;
    accuracy: number;
    timestamp?: string;
    bypassRateLimit?: boolean;
  }): {
    success: boolean;
    error?: string;
    geofenceStatus?: GeofenceStatus;
    distanceMeters?: number;
    possibleExitAlert?: boolean;
  } {
    const { visitorId, token, latitude, longitude, accuracy, timestamp, bypassRateLimit } = params;

    // 1. Validate coordinates
    if (!LocationService.isValidCoordinate(latitude, longitude)) {
      return { success: false, error: 'Invalid geographic coordinates provided.' };
    }

    if (typeof accuracy !== 'number' || isNaN(accuracy) || accuracy < 0) {
      return { success: false, error: 'Invalid accuracy radius provided.' };
    }

    // 2. Validate visitor profile & token
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) {
      return { success: false, error: 'Visitor profile not found.' };
    }

    if (token && token !== visitor.individualAccessToken) {
      return { success: false, error: 'Unauthorized: Invalid visitor session token.' };
    }

    // 3. Find active visit record
    const records = this.getVisitRecords().filter((r) => r.visitorId === visitorId);
    if (records.length === 0) {
      return { success: false, error: 'No visit record found for this visitor.' };
    }

    // Latest visit record
    const record = records[0];

    // Reject if visit is already completed/checked out or rejected
    if (
      record.status === 'CHECKED_OUT' ||
      record.entryStatus === 'exited' ||
      record.exitStatus === 'exited_normal' ||
      record.exitStatus === 'exited_manual' ||
      record.status === 'REJECTED' ||
      record.entryStatus === 'rejected'
    ) {
      return {
        success: false,
        error: 'Cannot update location for a checked out or rejected visit.',
      };
    }

    // 4. Rate Limiting check
    const nowMs = Date.now();
    if (!bypassRateLimit && record.lastLocationTimestamp) {
      const lastTimeMs = new Date(record.lastLocationTimestamp).getTime();
      if (!isNaN(lastTimeMs) && nowMs - lastTimeMs < CAMPUS_GEOFENCE_CONFIG.minIntervalBetweenUpdatesMs) {
        return {
          success: false,
          error: `Rate limit: Please wait at least ${CAMPUS_GEOFENCE_CONFIG.minIntervalBetweenUpdatesMs / 1000} seconds between location updates.`,
        };
      }
    }

    // 5. Server/Local Geofence Evaluation
    const evaluation = LocationService.evaluateGeofence(latitude, longitude, accuracy);
    const geofenceStatus = evaluation.geofenceStatus;
    const distanceMeters = evaluation.distanceMeters;

    // 6. Exit Detection Caution Logic (Never auto-checkout!)
    let consecutiveOutside = record.consecutiveOutsideCount || 0;
    let possibleExitAlert = record.possibleExitAlert || false;

    if (geofenceStatus === 'OUTSIDE_CAMPUS') {
      consecutiveOutside += 1;
      if (consecutiveOutside >= CAMPUS_GEOFENCE_CONFIG.consecutiveOutsideForAlert) {
        possibleExitAlert = true;
      }
    } else if (geofenceStatus === 'INSIDE_CAMPUS') {
      consecutiveOutside = 0;
      possibleExitAlert = false;
    }

    const effectiveTimestamp = timestamp || new Date().toISOString();

    // 7. Update Visit Record
    this.updateVisitRecord(record.visitId, {
      lastLatitude: latitude,
      lastLongitude: longitude,
      lastAccuracy: accuracy,
      lastLocationTimestamp: effectiveTimestamp,
      geofenceStatus,
      distanceFromCampusMeters: distanceMeters,
      consecutiveOutsideCount: consecutiveOutside,
      possibleExitAlert,
      locationPermissionStatus: 'granted',
      updatedAt: effectiveTimestamp,
    });

    // 8. Update Visitor Profile
    this.updateVisitor(visitorId, {
      gpsPermissionStatus: 'granted',
      gpsCoordinates: {
        latitude,
        longitude,
        accuracy,
        timestamp: effectiveTimestamp,
        geofenceStatus,
        distanceFromCenterMeters: distanceMeters,
      },
      updatedAt: effectiveTimestamp,
    });

    // 9. If alert newly triggered, log audit entry
    if (possibleExitAlert && !record.possibleExitAlert) {
      this.saveAuditLog({
        logId: `LOG-ALERT-${Date.now()}`,
        timestamp: effectiveTimestamp,
        action: 'GUARD_APPROVED', // System audit alert
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        targetVisitId: record.visitId,
        targetVisitorId: visitorId,
        details: `POSSIBLE_EXIT_DETECTED: Visitor logged ${consecutiveOutside} consecutive readings outside campus perimeter (${distanceMeters}m from center).`,
      });
    }

    return {
      success: true,
      geofenceStatus,
      distanceMeters,
      possibleExitAlert,
    };
  }

  // --- Audit Logs ---

  public static getAuditLogs(): SecurityLog[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  public static saveAuditLog(log: SecurityLog): void {
    const logs = this.getAuditLogs();
    logs.unshift(log);
    // Keep last 100 logs in prototype storage
    if (logs.length > 100) logs.length = 100;
    localStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(logs));
  }

  // --- Security Staff Management (Admin) ---

  public static getSecurityUsers(): SecurityUser[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SECURITY_USERS);
      if (data) {
        return JSON.parse(data);
      }
      // Seed default accounts
      const defaultUsers: SecurityUser[] = [
        {
          userId: 'SEC-001',
          badgeNumber: 'BDG-901',
          fullName: 'Rajesh Sharma',
          role: 'ADMIN',
          assignedGateId: 'gate-01',
          assignedGateName: 'North Main Gate',
          activeShift: 'MORNING',
          isActive: true,
          lastLoginAt: new Date().toISOString(),
        },
        {
          userId: 'SEC-002',
          badgeNumber: 'BDG-902',
          fullName: 'Vikram Singh',
          role: 'SECURITY',
          assignedGateId: 'gate-01',
          assignedGateName: 'North Main Gate',
          activeShift: 'AFTERNOON',
          isActive: true,
          lastLoginAt: new Date(Date.now() - 3600000).toISOString(),
        },
        {
          userId: 'SEC-003',
          badgeNumber: 'BDG-903',
          fullName: 'Priya Nair',
          role: 'SECURITY',
          assignedGateId: 'gate-02',
          assignedGateName: 'South Gate Terminal',
          activeShift: 'NIGHT',
          isActive: false,
        },
      ];
      localStorage.setItem(STORAGE_KEYS.SECURITY_USERS, JSON.stringify(defaultUsers));
      return defaultUsers;
    } catch {
      return [];
    }
  }

  public static saveSecurityUser(user: SecurityUser): void {
    const users = this.getSecurityUsers();
    const idx = users.findIndex((u) => u.userId === user.userId);
    if (idx >= 0) {
      users[idx] = user;
    } else {
      users.push(user);
    }
    localStorage.setItem(STORAGE_KEYS.SECURITY_USERS, JSON.stringify(users));

    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      action: 'GUARD_APPROVED',
      actorId: 'ADMIN-PORTAL',
      actorRole: 'ADMIN',
      details: `Security staff user ${user.fullName} (${user.userId}) saved with role ${user.role}.`,
    });
  }

  public static updateSecurityUser(userId: string, updates: Partial<SecurityUser>): SecurityUser | null {
    const users = this.getSecurityUsers();
    const idx = users.findIndex((u) => u.userId === userId);
    if (idx === -1) return null;
    users[idx] = { ...users[idx], ...updates };
    localStorage.setItem(STORAGE_KEYS.SECURITY_USERS, JSON.stringify(users));

    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      action: 'GUARD_APPROVED',
      actorId: 'ADMIN-PORTAL',
      actorRole: 'ADMIN',
      details: `Security user ${userId} updated: ${Object.keys(updates).join(', ')}.`,
    });
    return users[idx];
  }

  public static deleteSecurityUser(userId: string): void {
    const users = this.getSecurityUsers().filter((u) => u.userId !== userId);
    localStorage.setItem(STORAGE_KEYS.SECURITY_USERS, JSON.stringify(users));

    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      action: 'GUARD_REJECTED',
      actorId: 'ADMIN-PORTAL',
      actorRole: 'ADMIN',
      details: `Security user account ${userId} deleted.`,
    });
  }

  // --- Admin Overview Statistics ---

  public static getAdminStats() {
    const visitors = this.getVisitors();
    const records = this.getVisitRecords();
    const groups = this.getGroups();
    const users = this.getSecurityUsers();

    const todayStr = new Date().toISOString().split('T')[0];
    const todayVisits = records.filter((r) => r.createdAt && r.createdAt.startsWith(todayStr)).length;

    let pendingApprovals = 0;
    let currentlyInside = 0;
    let checkedOut = 0;
    let rejectedCount = 0;

    visitors.forEach((v) => {
      const rec = records.find((r) => r.visitorId === v.visitorId);
      const status =
        rec?.status ||
        (rec?.entryStatus === 'approved_inside'
          ? 'INSIDE'
          : rec?.entryStatus === 'exited'
          ? 'CHECKED_OUT'
          : rec?.entryStatus === 'rejected'
          ? 'REJECTED'
          : 'PENDING');

      if (status === 'INSIDE') currentlyInside++;
      else if (status === 'CHECKED_OUT') checkedOut++;
      else if (status === 'REJECTED') rejectedCount++;
      else pendingApprovals++;
    });

    return {
      totalVisitors: visitors.length,
      pendingApprovals,
      currentlyInside,
      checkedOut,
      rejectedCount,
      totalGroups: groups.length,
      todayVisits,
      totalSecurityStaff: users.length,
      activeStaff: users.filter((u) => u.isActive).length,
    };
  }

  // --- Security Workflow: Approve, Check In, Reject, Exit ---

  /**
   * STEP 5: APPROVE ENTRY
   * Changes status to APPROVED. Does NOT automatically mark visitor inside.
   */
  public static approveVisitorEntry(visitorId: string, officerNotes?: string): { success: boolean; message: string } {
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) return { success: false, message: 'Visitor not found.' };

    const records = this.getVisitRecords();
    let record = records.find((r) => r.visitorId === visitorId);
    const now = new Date().toISOString();

    if (!record) {
      record = {
        visitId: `REC-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
        visitorId: visitor.visitorId,
        groupId: visitor.groupId,
        gateId: 'gate-01',
        gateName: 'North Main Gate',
        entryStatus: 'registered',
        status: 'APPROVED',
        exitStatus: 'not_entered',
        securityNotes: officerNotes || 'Visitor visually inspected and approved by Gate Security.',
        createdAt: now,
      };
      this.saveVisitRecord(record);
    } else {
      // Prevent approving already inside or checked out visitors
      if (record.status === 'INSIDE' || record.entryStatus === 'approved_inside') {
        return { success: false, message: 'Visitor is already inside campus.' };
      }
      if (record.status === 'APPROVED') {
        return { success: false, message: 'Visitor is already approved. Proceed to Check In.' };
      }

      this.updateVisitRecord(record.visitId, {
        status: 'APPROVED',
        securityNotes: officerNotes || 'Visitor visually inspected and approved by Gate Security.',
        updatedAt: now,
      });
    }

    // Write audit log
    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: now,
      action: 'GUARD_APPROVED',
      actorId: 'SEC-GUARD-01',
      actorRole: 'GUARD',
      targetVisitorId: visitor.visitorId,
      targetGroupId: visitor.groupId,
      targetVisitId: record.visitId,
      gateId: 'gate-01',
      details: officerNotes || 'Entry credentials verified and approved.',
    });

    return { success: true, message: `${visitor.fullName} approved. Ready for physical Check In.` };
  }

  /**
   * STEP 6: CHECK IN (CAMPUS ENTRY CONFIRMATION)
   * Changes status to INSIDE and sets entryTime timestamp.
   */
  public static checkInVisitor(visitorId: string): { success: boolean; message: string } {
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) return { success: false, message: 'Visitor not found.' };

    const record = this.getVisitRecordByVisitorId(visitorId);
    if (!record) return { success: false, message: 'No visit record found for visitor.' };

    if (record.status !== 'APPROVED') {
      return { success: false, message: 'Visitor must be Approved by security before physical Check In.' };
    }

    if (!visitor.individualAccessToken) {
      visitor.individualAccessToken = `CPTK-${Math.random().toString(36).substring(2, 10).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    }
    if (!visitor.checkoutQrToken) {
      const rand = typeof crypto !== 'undefined' && crypto.getRandomValues
        ? Array.from(crypto.getRandomValues(new Uint8Array(16))).map((b) => b.toString(16).padStart(2, '0')).join('')
        : `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      visitor.checkoutQrToken = `cpchk_${rand}`;
    }
    this.saveVisitor(visitor);

    const now = new Date().toISOString();
    this.updateVisitRecord(record.visitId, {
      entryTime: now,
      entryStatus: 'approved_inside',
      status: 'INSIDE',
      exitStatus: 'active',
      updatedAt: now,
    });

    // Write audit log
    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: now,
      action: 'GUARD_APPROVED',
      actorId: 'SEC-GUARD-01',
      actorRole: 'GUARD',
      targetVisitorId: visitor.visitorId,
      targetGroupId: visitor.groupId,
      targetVisitId: record.visitId,
      gateId: 'gate-01',
      details: 'Turnstile gate opened. Visitor physically checked into campus.',
    });

    return { success: true, message: `${visitor.fullName} checked in. Active on campus.` };
  }

  /**
   * STEP 5: REJECT ENTRY
   * Requires rejection reason, changes status to REJECTED, preserves visitor record.
   */
  public static rejectVisitorEntry(
    visitorId: string,
    reason: string,
    officerNotes?: string
  ): { success: boolean; message: string } {
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) return { success: false, message: 'Visitor not found.' };

    const record = this.getVisitRecordByVisitorId(visitorId);
    const now = new Date().toISOString();

    if (record) {
      this.updateVisitRecord(record.visitId, {
        entryStatus: 'rejected',
        status: 'REJECTED',
        rejectionReason: reason,
        securityNotes: officerNotes || reason,
        updatedAt: now,
      });
    } else {
      const newRec: VisitRecord = {
        visitId: `REC-${Date.now().toString(36).toUpperCase()}`,
        visitorId: visitor.visitorId,
        groupId: visitor.groupId,
        gateId: 'gate-01',
        gateName: 'North Main Gate',
        entryStatus: 'rejected',
        status: 'REJECTED',
        exitStatus: 'not_entered',
        rejectionReason: reason,
        securityNotes: officerNotes || reason,
        createdAt: now,
      };
      this.saveVisitRecord(newRec);
    }

    // Write audit log
    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: now,
      action: 'GUARD_REJECTED',
      actorId: 'SEC-GUARD-01',
      actorRole: 'GUARD',
      targetVisitorId: visitor.visitorId,
      targetGroupId: visitor.groupId,
      gateId: 'gate-01',
      details: { reason, notes: officerNotes },
    });

    return { success: true, message: `Entry rejected for ${visitor.fullName}. Reason: ${reason}` };
  }

  /**
   * RECORD EXIT
   */
  public static recordVisitorExit(visitorId: string): { success: boolean; message: string } {
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) return { success: false, message: 'Visitor not found.' };

    const records = this.getVisitRecords();
    const record = records.find(
      (r) => r.visitorId === visitorId && (r.entryStatus === 'approved_inside' || r.status === 'INSIDE')
    );
    const now = new Date().toISOString();

    if (!record) {
      const alreadyCheckedOut = records.find(
        (r) => r.visitorId === visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
      );
      if (alreadyCheckedOut) {
        return { success: false, message: 'Visitor has already checked out of the campus.' };
      }
      return { success: false, message: 'No active on-campus visit record found for this visitor.' };
    }

    this.updateVisitRecord(record.visitId, {
      exitTime: now,
      entryStatus: 'exited',
      status: 'CHECKED_OUT',
      exitStatus: 'exited_normal',
      updatedAt: now,
    });

    // Write audit log
    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: now,
      action: 'VISITOR_CHECKOUT',
      actorId: 'SEC-GUARD-01',
      actorRole: 'GUARD',
      targetVisitorId: visitor.visitorId,
      targetGroupId: visitor.groupId,
      gateId: 'gate-01',
      details: 'Visitor departure confirmed. Pass closed.',
    });

    return { success: true, message: `Departure recorded for ${visitor.fullName}.` };
  }

  /**
   * STAGE 7: SECURE VISITOR SELF-CHECKOUT
   * Triggered when an active visitor scans the reception QR code and selects CHECK OUT.
   * Atomically updates status to CHECKED_OUT, records exitTime, logs audit event.
   */
  public static selfCheckoutVisitor(visitorId: string, token?: string): {
    success: boolean;
    visitRecord?: VisitRecord;
    visitor?: Visitor;
    errorCode?: 'NO_ACTIVE_VISIT' | 'ALREADY_CHECKED_OUT' | 'NOT_FOUND' | 'INVALID_TOKEN';
    message: string;
  } {
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) {
      return { success: false, errorCode: 'NOT_FOUND', message: 'Visitor record not found.' };
    }

    const cleanToken = token?.startsWith('CPQR.v1.') ? token.slice('CPQR.v1.'.length).trim() : token?.trim();
    if (cleanToken) {
      const matchesPrimary = Boolean(visitor.individualAccessToken && visitor.individualAccessToken === cleanToken);
      const matchesCheckoutQr = Boolean(visitor.checkoutQrToken && visitor.checkoutQrToken === cleanToken);
      if ((visitor.individualAccessToken || visitor.checkoutQrToken) && !matchesPrimary && !matchesCheckoutQr) {
        return { success: false, errorCode: 'INVALID_TOKEN', message: 'Invalid or expired visitor session token.' };
      }
    }

    const records = this.getVisitRecords();

    // Look for active visit where status is INSIDE or approved_inside
    const activeVisit = records.find(
      (r) => r.visitorId === visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
    );

    if (!activeVisit) {
      // Check if already checked out
      const alreadyCheckedOut = records.find(
        (r) => r.visitorId === visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
      );
      if (alreadyCheckedOut) {
        return {
          success: false,
          visitRecord: alreadyCheckedOut,
          visitor,
          errorCode: 'ALREADY_CHECKED_OUT',
          message: 'You have already checked out of the campus.',
        };
      }

      return {
        success: false,
        visitor,
        errorCode: 'NO_ACTIVE_VISIT',
        message: 'No active on-campus visit found for this visitor.',
      };
    }

    const now = new Date().toISOString();
    const updatedRecord = this.updateVisitRecord(activeVisit.visitId, {
      entryStatus: 'exited',
      status: 'CHECKED_OUT',
      exitStatus: 'exited_normal',
      exitTime: now,
      updatedAt: now,
    });

    // Write audit log
    this.saveAuditLog({
      logId: `LOG-${Date.now().toString(36).toUpperCase()}`,
      timestamp: now,
      action: 'VISITOR_CHECKOUT',
      actorId: visitorId,
      actorRole: 'VISITOR',
      targetVisitorId: visitorId,
      targetVisitId: activeVisit.visitId,
      targetGroupId: visitor.groupId,
      gateId: 'gate-01',
      details: 'Self-checkout confirmed via reception QR code scan.',
    });

    // Revoke individual tokens to prevent replay
    visitor.individualAccessToken = undefined;
    visitor.checkoutQrToken = undefined;
    this.saveVisitor(visitor);

    return {
      success: true,
      visitRecord: updatedRecord || activeVisit,
      visitor,
      message: 'Self-checkout confirmed. Your exit has been recorded.',
    };
  }

  /**
   * Find active on-campus visit for visitor
   */
  public static findActiveVisit(visitorId: string): { activeVisit?: VisitRecord; visitor?: Visitor } {
    const visitor = this.getVisitorById(visitorId);
    if (!visitor) return {};
    const records = this.getVisitRecords();
    const activeVisit = records.find(
      (r) => r.visitorId === visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
    );
    return { activeVisit, visitor };
  }

  /**
   * Find active on-campus visit by visitor phone number (OTP Recovery fallback)
   */
  public static findActiveVisitByPhone(rawPhone: string): { activeVisit?: VisitRecord; visitor?: Visitor } {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) return {};
    const suffix = cleanDigits.slice(-10);

    const visitors = this.getVisitors().filter((v) => {
      const vDigits = (v.phone || '').replace(/\D/g, '');
      return vDigits.endsWith(suffix);
    });

    if (visitors.length === 0) return {};

    const records = this.getVisitRecords();
    for (const v of visitors) {
      const activeVisit = records.find(
        (r) => r.visitorId === v.visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
      );
      if (activeVisit) {
        return { activeVisit, visitor: v };
      }
    }

    return { visitor: visitors[0] };
  }

  // --- Statistics & Overview ---

  public static getSecurityStats(): ComprehensiveSecurityStats {
    const visitors = this.getVisitors();
    const records = this.getVisitRecords();
    const groups = this.getGroups();

    // Map visitor to effective status
    let pendingRequests = 0;
    let approvedWaiting = 0;
    let currentlyInside = 0;
    let checkedOut = 0;
    let rejectedCount = 0;

    visitors.forEach((v) => {
      const rec = records.find((r) => r.visitorId === v.visitorId);
      const status = rec?.status || (rec?.entryStatus === 'approved_inside' ? 'INSIDE' : rec?.entryStatus === 'exited' ? 'CHECKED_OUT' : rec?.entryStatus === 'rejected' ? 'REJECTED' : 'PENDING');

      if (status === 'INSIDE') {
        currentlyInside++;
      } else if (status === 'APPROVED') {
        approvedWaiting++;
      } else if (status === 'CHECKED_OUT') {
        checkedOut++;
      } else if (status === 'REJECTED') {
        rejectedCount++;
      } else {
        pendingRequests++;
      }
    });

    const activeGroups = groups.filter((g) => g.groupStatus === 'active_on_campus' || g.groupStatus === 'submitted').length;

    return {
      totalRegistered: visitors.length,
      currentlyInside,
      exitedCount: checkedOut,
      pendingVerification: pendingRequests,
      pendingRequests,
      approvedWaiting,
      rejectedCount,
      activeGroups,
    };
  }

  // --- Seed Demo Data (Test Group with 1 Leader + 2 Members) ---

  public static seedSampleThreeMemberGroup(): { groupId: string; leaderId: string; memberIds: string[] } {
    const now = new Date();
    const groupId = 'GRP-7729-EDU';
    const leaderId = 'CPV-2026-LDR01';
    const member1Id = 'CPV-2026-MBR02';
    const member2Id = 'CPV-2026-MBR03';

    const group: VisitorGroup = {
      groupId,
      companyName: 'Apex Robotics Research Lab',
      leaderName: 'Dr. Sarah Jenkins',
      leaderPhone: '+91 98451 22340',
      purpose: 'Technical Seminar & Lab Accreditation',
      hostName: 'Prof. K. Ramanathan (Dept. of CSE)',
      expectedCount: 3,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
      groupStatus: 'submitted',
      memberIds: [leaderId, member1Id, member2Id],
    };

    const leader: Visitor = {
      visitorId: leaderId,
      fullName: 'Dr. Sarah Jenkins',
      phone: '+91 98451 22340',
      companyName: 'Apex Robotics Research Lab',
      purpose: 'Technical Seminar & Lab Accreditation',
      hostName: 'Prof. K. Ramanathan (Dept. of CSE)',
      groupId,
      isLeader: true,
      faceVerificationStatus: 'verified',
      faceConfidence: 0.96,
      faceScanTimestamp: new Date(now.getTime() - 22 * 60 * 1000).toISOString(),
      faceImagePath: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=400&auto=format&fit=crop&q=80',
      otpVerificationStatus: 'verified',
      otpVerifiedAt: new Date(now.getTime() - 20 * 60 * 1000).toISOString(),
      gpsPermissionStatus: 'granted',
      gpsCoordinates: {
        latitude: 12.9716,
        longitude: 77.5946,
        accuracy: 12,
        timestamp: new Date(now.getTime() - 19 * 60 * 1000).toISOString(),
      },
      consentGiven: true,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
      individualAccessToken: 'token-ldr-demo',
    };

    const member1: Visitor = {
      visitorId: member1Id,
      fullName: 'Marcus Vance',
      phone: '+91 97120 55431',
      companyName: 'Apex Robotics Research Lab',
      purpose: 'Technical Seminar & Lab Accreditation',
      hostName: 'Prof. K. Ramanathan (Dept. of CSE)',
      groupId,
      isLeader: false,
      faceVerificationStatus: 'verified',
      faceConfidence: 0.94,
      faceScanTimestamp: new Date(now.getTime() - 18 * 60 * 1000).toISOString(),
      faceImagePath: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=400&auto=format&fit=crop&q=80',
      otpVerificationStatus: 'verified',
      otpVerifiedAt: new Date(now.getTime() - 15 * 60 * 1000).toISOString(),
      gpsPermissionStatus: 'granted',
      gpsCoordinates: {
        latitude: 12.9718,
        longitude: 77.5948,
        accuracy: 14,
        timestamp: new Date(now.getTime() - 14 * 60 * 1000).toISOString(),
      },
      consentGiven: true,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
      individualAccessToken: 'token-mbr1-demo',
    };

    const member2: Visitor = {
      visitorId: member2Id,
      fullName: 'Ananya Sharma',
      phone: '+91 99882 10452',
      companyName: 'Apex Robotics Research Lab',
      purpose: 'Technical Seminar & Lab Accreditation',
      hostName: 'Prof. K. Ramanathan (Dept. of CSE)',
      groupId,
      isLeader: false,
      faceVerificationStatus: 'verified',
      faceConfidence: 0.95,
      faceScanTimestamp: new Date(now.getTime() - 12 * 60 * 1000).toISOString(),
      faceImagePath: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=400&auto=format&fit=crop&q=80',
      otpVerificationStatus: 'verified',
      otpVerifiedAt: new Date(now.getTime() - 10 * 60 * 1000).toISOString(),
      gpsPermissionStatus: 'granted',
      gpsCoordinates: {
        latitude: 12.9715,
        longitude: 77.5944,
        accuracy: 9,
        timestamp: new Date(now.getTime() - 9 * 60 * 1000).toISOString(),
      },
      consentGiven: true,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
      individualAccessToken: 'token-mbr2-demo',
    };

    this.saveGroup(group);
    this.saveVisitor(leader);
    this.saveVisitor(member1);
    this.saveVisitor(member2);

    // Initial Visit Records: set to PENDING / registered (waiting for security guard inspection!)
    const r1: VisitRecord = {
      visitId: 'VISIT-7729-01',
      visitorId: leaderId,
      groupId,
      gateId: 'gate-01',
      gateName: 'North Main Gate',
      entryStatus: 'registered',
      status: 'PENDING',
      exitStatus: 'not_entered',
      purpose: group.purpose,
      hostName: group.hostName,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
    };

    const r2: VisitRecord = {
      visitId: 'VISIT-7729-02',
      visitorId: member1Id,
      groupId,
      gateId: 'gate-01',
      gateName: 'North Main Gate',
      entryStatus: 'registered',
      status: 'PENDING',
      exitStatus: 'not_entered',
      purpose: group.purpose,
      hostName: group.hostName,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
    };

    const r3: VisitRecord = {
      visitId: 'VISIT-7729-03',
      visitorId: member2Id,
      groupId,
      gateId: 'gate-01',
      gateName: 'North Main Gate',
      entryStatus: 'registered',
      status: 'PENDING',
      exitStatus: 'not_entered',
      purpose: group.purpose,
      hostName: group.hostName,
      createdAt: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
    };

    this.saveVisitRecord(r1);
    this.saveVisitRecord(r2);
    this.saveVisitRecord(r3);

    // Initial audit log
    this.saveAuditLog({
      logId: 'LOG-INIT-01',
      timestamp: new Date(now.getTime() - 25 * 60 * 1000).toISOString(),
      action: 'VISITOR_REGISTERED',
      actorId: leaderId,
      actorRole: 'LEADER',
      targetGroupId: groupId,
      gateId: 'gate-01',
      details: 'Group registered with 3 members. Queued for guard approval.',
    });

    return { groupId, leaderId, memberIds: [member1Id, member2Id] };
  }
}
