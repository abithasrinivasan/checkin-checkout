import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  runTransaction,
  Timestamp
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, isFirebaseConfigured } from './firebase';
import { StorageService } from './storage';
import { Visitor, VisitorGroup, VisitRecord, SecurityLog, SecurityUser, GeofenceStatus } from '../types';

export class FirestoreService {
  // Collection Names
  public static readonly COLLECTIONS = {
    VISITORS: 'visitors',
    GROUPS: 'visitorGroups',
    RECORDS: 'visitRecords',
    SECURITY_USERS: 'securityUsers',
    AUDIT_LOGS: 'auditLogs',
  };

  // Optional test hooks for simulation & regression testing
  private static _isConfiguredOverride?: boolean;
  private static _callableInvoker?: (name: string, data: unknown) => Promise<{ data: unknown }>;

  public static setTestOverrides(overrides?: {
    isConfigured?: boolean;
    callableInvoker?: (name: string, data: unknown) => Promise<{ data: unknown }>;
  }) {
    this._isConfiguredOverride = overrides?.isConfigured;
    this._callableInvoker = overrides?.callableInvoker;
  }

  // --- 1. VISITORS COLLECTION ---

  public static async saveVisitor(visitor: Visitor): Promise<void> {
    if (!isFirebaseConfigured || !db) {
      StorageService.saveVisitor(visitor);
      return;
    }

    const ref = doc(db, this.COLLECTIONS.VISITORS, visitor.visitorId);
    await setDoc(
      ref,
      {
        ...visitor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  public static async getVisitorById(visitorId: string): Promise<Visitor | null> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getVisitorById(visitorId) || null;
    }

    const ref = doc(db, this.COLLECTIONS.VISITORS, visitorId);
    const snap = await getDoc(ref);
    return snap.exists() ? (snap.data() as Visitor) : null;
  }

  // --- 2. VISITOR GROUPS COLLECTION ---

  public static async saveGroup(group: VisitorGroup): Promise<void> {
    if (!isFirebaseConfigured || !db) {
      StorageService.saveGroup(group);
      return;
    }

    const ref = doc(db, this.COLLECTIONS.GROUPS, group.groupId);
    await setDoc(
      ref,
      {
        ...group,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  public static async getGroupById(groupId: string): Promise<VisitorGroup | null> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getGroupById(groupId) || null;
    }

    const ref = doc(db, this.COLLECTIONS.GROUPS, groupId);
    const snap = await getDoc(ref);
    return snap.exists() ? (snap.data() as VisitorGroup) : null;
  }

  // --- 3. VISIT RECORDS COLLECTION ---

  public static async saveVisitRecord(record: VisitRecord): Promise<void> {
    if (!isFirebaseConfigured || !db) {
      StorageService.saveVisitRecord(record);
      return;
    }

    const ref = doc(db, this.COLLECTIONS.RECORDS, record.visitId);
    await setDoc(
      ref,
      {
        ...record,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  public static async getActiveVisits(): Promise<VisitRecord[]> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getVisitRecords().filter(
        (r) => r.entryStatus === 'approved_inside' || r.status === 'INSIDE'
      );
    }

    const q = query(
      collection(db, this.COLLECTIONS.RECORDS),
      where('entryStatus', '==', 'approved_inside')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VisitRecord);
  }

  // --- 4. ATOMIC GUARD ACTIONS (TRANSACTIONS) ---

  /**
   * Atomically approves an individual visitor and records an audit log.
   */
  public static async approveVisitorEntry(
    visitorId: string,
    guardId: string,
    guardNotes?: string
  ): Promise<{ success: boolean; message: string }> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.approveVisitorEntry(visitorId, guardNotes);
    }

    try {
      await runTransaction(db, async (transaction) => {
        // Query visit record for visitor
        const q = query(
          collection(db!, this.COLLECTIONS.RECORDS),
          where('visitorId', '==', visitorId)
        );
        const recordSnap = await getDocs(q);
        if (recordSnap.empty) {
          throw new Error('No visit record found for visitor.');
        }

        const visitDocRef = recordSnap.docs[0].ref;
        const visitData = recordSnap.docs[0].data() as VisitRecord;

        if (visitData.status === 'INSIDE' || visitData.entryStatus === 'approved_inside') {
          throw new Error('Visitor is already inside campus.');
        }

        // Update Visit Record to APPROVED
        transaction.update(visitDocRef, {
          status: 'APPROVED',
          approvedByGuardId: guardId,
          securityNotes: guardNotes || 'Approved by security guard.',
          updatedAt: serverTimestamp(),
        });

        // Write Audit Log
        const logRef = doc(collection(db!, this.COLLECTIONS.AUDIT_LOGS));
        transaction.set(logRef, {
          logId: logRef.id,
          action: 'GUARD_APPROVED',
          actorId: guardId,
          actorRole: 'GUARD',
          targetVisitorId: visitorId,
          targetVisitId: visitData.visitId,
          timestamp: serverTimestamp(),
          details: guardNotes || 'Visitor visually inspected and approved.',
        });
      });

      return { success: true, message: 'Visitor approved successfully.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Approval failed.';
      return { success: false, message: msg };
    }
  }

  /**
   * Atomically checks in an approved visitor into the campus.
   */
  public static async checkInVisitor(
    visitorId: string,
    guardId: string
  ): Promise<{ success: boolean; message: string }> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.checkInVisitor(visitorId);
    }

    try {
      await runTransaction(db, async (transaction) => {
        const q = query(
          collection(db!, this.COLLECTIONS.RECORDS),
          where('visitorId', '==', visitorId)
        );
        const recordSnap = await getDocs(q);
        if (recordSnap.empty) throw new Error('Visit record not found.');

        const visitDocRef = recordSnap.docs[0].ref;
        const visitData = recordSnap.docs[0].data() as VisitRecord;

        if (visitData.status !== 'APPROVED') {
          throw new Error('Visitor must be Approved before physical Check In.');
        }

        transaction.update(visitDocRef, {
          entryStatus: 'approved_inside',
          status: 'INSIDE',
          exitStatus: 'active',
          entryTime: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const logRef = doc(collection(db!, this.COLLECTIONS.AUDIT_LOGS));
        transaction.set(logRef, {
          logId: logRef.id,
          action: 'GUARD_APPROVED',
          actorId: guardId,
          actorRole: 'GUARD',
          targetVisitorId: visitorId,
          targetVisitId: visitData.visitId,
          timestamp: serverTimestamp(),
          details: 'Physical check-in confirmed at turnstile gate.',
        });
      });

      return { success: true, message: 'Visitor checked in. Turnstile access granted.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Check in failed.';
      return { success: false, message: msg };
    }
  }

  /**
   * Atomically rejects an individual visitor and records the mandatory reason.
   */
  public static async rejectVisitorEntry(
    visitorId: string,
    reason: string,
    guardId: string
  ): Promise<{ success: boolean; message: string }> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.rejectVisitorEntry(visitorId, reason);
    }

    try {
      await runTransaction(db, async (transaction) => {
        const q = query(
          collection(db!, this.COLLECTIONS.RECORDS),
          where('visitorId', '==', visitorId)
        );
        const recordSnap = await getDocs(q);
        if (recordSnap.empty) throw new Error('Visit record not found.');

        const visitDocRef = recordSnap.docs[0].ref;
        const visitData = recordSnap.docs[0].data() as VisitRecord;

        transaction.update(visitDocRef, {
          entryStatus: 'rejected',
          status: 'REJECTED',
          rejectionReason: reason,
          updatedAt: serverTimestamp(),
        });

        const logRef = doc(collection(db!, this.COLLECTIONS.AUDIT_LOGS));
        transaction.set(logRef, {
          logId: logRef.id,
          action: 'GUARD_REJECTED',
          actorId: guardId,
          actorRole: 'GUARD',
          targetVisitorId: visitorId,
          targetVisitId: visitData.visitId,
          timestamp: serverTimestamp(),
          details: { reason },
        });
      });

      return { success: true, message: `Visitor entry rejected. Reason: ${reason}` };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Rejection failed.';
      return { success: false, message: msg };
    }
  }

  // --- 5. AUDIT LOGS ---

  public static async getAuditLogs(): Promise<SecurityLog[]> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getAuditLogs();
    }

    const q = query(
      collection(db, this.COLLECTIONS.AUDIT_LOGS),
      orderBy('timestamp', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SecurityLog);
  }

  // --- 6. ADMIN & INSTITUTIONAL QUERIES ---

  public static async getAllVisitors(): Promise<Visitor[]> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getVisitors();
    }

    try {
      const snap = await getDocs(collection(db, this.COLLECTIONS.VISITORS));
      return snap.docs.map((d) => d.data() as Visitor);
    } catch {
      return StorageService.getVisitors();
    }
  }

  public static async getAllGroups(): Promise<VisitorGroup[]> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getGroups();
    }

    try {
      const snap = await getDocs(collection(db, this.COLLECTIONS.GROUPS));
      return snap.docs.map((d) => d.data() as VisitorGroup);
    } catch {
      return StorageService.getGroups();
    }
  }

  public static async getAllVisitRecords(): Promise<VisitRecord[]> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getVisitRecords();
    }

    try {
      const snap = await getDocs(collection(db, this.COLLECTIONS.RECORDS));
      return snap.docs.map((d) => d.data() as VisitRecord);
    } catch {
      return StorageService.getVisitRecords();
    }
  }

  public static async getSecurityUsers(): Promise<SecurityUser[]> {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getSecurityUsers();
    }

    try {
      const snap = await getDocs(collection(db, this.COLLECTIONS.SECURITY_USERS));
      if (snap.empty) {
        return StorageService.getSecurityUsers();
      }
      return snap.docs.map((d) => d.data() as SecurityUser);
    } catch {
      return StorageService.getSecurityUsers();
    }
  }

  public static async saveSecurityUser(user: SecurityUser): Promise<void> {
    if (!isFirebaseConfigured || !db) {
      StorageService.saveSecurityUser(user);
      return;
    }

    try {
      const ref = doc(db, this.COLLECTIONS.SECURITY_USERS, user.userId);
      await setDoc(ref, {
        ...user,
        updatedAt: serverTimestamp(),
      }, { merge: true });
    } catch {
      StorageService.saveSecurityUser(user);
    }
  }

  public static async updateSecurityUser(userId: string, updates: Partial<SecurityUser>): Promise<void> {
    if (!isFirebaseConfigured || !db) {
      StorageService.updateSecurityUser(userId, updates);
      return;
    }

    try {
      const ref = doc(db, this.COLLECTIONS.SECURITY_USERS, userId);
      await updateDoc(ref, {
        ...updates,
        updatedAt: serverTimestamp(),
      });
    } catch {
      StorageService.updateSecurityUser(userId, updates);
    }
  }

  public static async getAdminStats() {
    if (!isFirebaseConfigured || !db) {
      return StorageService.getAdminStats();
    }

    try {
      const [visitors, records, groups, users] = await Promise.all([
        this.getAllVisitors(),
        this.getAllVisitRecords(),
        this.getAllGroups(),
        this.getSecurityUsers(),
      ]);

      let pendingApprovals = 0;
      let currentlyInside = 0;
      let checkedOut = 0;
      let rejectedCount = 0;
      const todayStr = new Date().toISOString().split('T')[0];
      let todayVisits = 0;

      records.forEach((r) => {
        const status = r.status || (r.entryStatus === 'approved_inside' ? 'INSIDE' : r.entryStatus === 'exited' ? 'CHECKED_OUT' : r.entryStatus === 'rejected' ? 'REJECTED' : 'PENDING');
        if (status === 'INSIDE') currentlyInside++;
        else if (status === 'APPROVED') pendingApprovals++;
        else if (status === 'CHECKED_OUT') checkedOut++;
        else if (status === 'REJECTED') rejectedCount++;
        else pendingApprovals++;

        if (r.createdAt && r.createdAt.startsWith(todayStr)) {
          todayVisits++;
        }
      });

      const activeStaff = users.filter((u) => u.isActive).length;

      return {
        totalVisitors: visitors.length,
        pendingApprovals,
        currentlyInside,
        checkedOut,
        rejectedCount,
        totalGroups: groups.length,
        todayVisits: Math.max(todayVisits, records.length),
        activeStaff,
        totalSecurityStaff: users.length,
      };
    } catch {
      return StorageService.getAdminStats();
    }
  }

  /**
   * Updates visitor location using Cloud Functions if configured.
   * - In Demo Mode (Firebase not configured), delegates to StorageService.
   * - In Production Mode (Firebase configured), executes the secure Cloud Function.
   * - If the Cloud Function fails in production, returns failure and NEVER falls back
   *   to LocalStorage.
   * Decoupled per visitor (never uses leader device location for other members).
   */
  public static async updateVisitorLocation(params: {
    visitorId: string;
    token?: string;
    latitude: number;
    longitude: number;
    accuracy: number;
    timestamp?: string;
    bypassRateLimit?: boolean;
  }): Promise<{
    success: boolean;
    error?: string;
    geofenceStatus?: GeofenceStatus;
    distanceMeters?: number;
    possibleExitAlert?: boolean;
    isDemoFallback?: boolean;
  }> {
    const effectiveConfigured = this._isConfiguredOverride !== undefined ? this._isConfiguredOverride : isFirebaseConfigured;

    // 1. Explicit Demo Mode / Firebase Not Configured
    if (!effectiveConfigured || (!functions && !this._callableInvoker)) {
      const demoResult = StorageService.updateVisitorLocation(params);
      return {
        ...demoResult,
        isDemoFallback: true,
      };
    }

    // 2. Production Firebase Mode: Cloud Function execution ONLY
    try {
      let res: { data: unknown };
      if (this._callableInvoker) {
        res = await this._callableInvoker('updateVisitorLocation', params);
      } else {
        const callable = httpsCallable(functions!, 'updateVisitorLocation');
        res = await callable(params);
      }

      const data = res.data as {
        success: boolean;
        error?: string;
        geofenceStatus?: GeofenceStatus;
        distanceMeters?: number;
        possibleExitAlert?: boolean;
      };
      return {
        ...data,
        isDemoFallback: false,
      };
    } catch (err: unknown) {
      console.error('[CampusPass] Cloud function updateVisitorLocation failed:', err);

      // Sanitize error message to prevent leaking sensitive server details
      let userFriendlyError = 'Unable to synchronize location with the campus security server. Please retry.';
      if (err && typeof err === 'object') {
        const anyErr = err as { code?: string; message?: string };
        if (anyErr.code === 'functions/permission-denied' || anyErr.code === 'permission-denied') {
          userFriendlyError = 'Location update denied: unauthorized visitor session.';
        } else if (anyErr.code === 'functions/failed-precondition' || anyErr.code === 'failed-precondition') {
          userFriendlyError = 'Cannot update location for an inactive, rejected, or completed visit.';
        } else if (anyErr.code === 'functions/resource-exhausted' || anyErr.code === 'resource-exhausted') {
          userFriendlyError = 'Location updates rate-limited. Please wait 10 seconds before retrying.';
        } else if (anyErr.code === 'functions/unavailable' || anyErr.code === 'unavailable' || anyErr.message?.includes('network')) {
          userFriendlyError = 'Network connection to the campus security server is unavailable.';
        }
      }

      // STRICT PRODUCTION ISOLATION: Never write to LocalStorage or return success: true!
      return {
        success: false,
        error: userFriendlyError,
        isDemoFallback: false,
      };
    }
  }
}

