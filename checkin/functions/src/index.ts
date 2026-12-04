/**
 * CampusPass Cloud Functions Backend
 * Aligned with Phase 4 Technical Analysis & Phase 5 Implementation Blueprint
 */

import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';

admin.initializeApp();
const db = admin.firestore();
const storage = admin.storage();

/**
 * 1. Callable Function: Approve Visitor Entry
 * Requires guard role verification and updates status atomically.
 */
export const approveVisitorEntry = functions.https.onCall(async (data, context) => {
  // Verify guard authentication
  if (!context.auth || (context.auth.token.role !== 'SECURITY' && context.auth.token.role !== 'ADMIN')) {
    throw new functions.https.HttpsError('permission-denied', 'Only authorized security guards can approve visitors.');
  }

  const { visitorId, guardNotes } = data;
  if (!visitorId) {
    throw new functions.https.HttpsError('invalid-argument', 'visitorId is required.');
  }

  const guardId = context.auth.uid;

  return db.runTransaction(async (transaction) => {
    const recordsSnap = await db.collection('visitRecords').where('visitorId', '==', visitorId).get();
    if (recordsSnap.empty) {
      throw new functions.https.HttpsError('not-found', 'Visit record not found.');
    }

    const docRef = recordsSnap.docs[0].ref;
    const record = recordsSnap.docs[0].data();

    if (record.status === 'INSIDE' || record.entryStatus === 'approved_inside') {
      throw new functions.https.HttpsError('failed-precondition', 'Visitor is already inside campus.');
    }

    transaction.update(docRef, {
      status: 'APPROVED',
      approvedByGuardId: guardId,
      securityNotes: guardNotes || 'Approved by security guard.',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const logRef = db.collection('auditLogs').doc();
    transaction.set(logRef, {
      logId: logRef.id,
      action: 'GUARD_APPROVED',
      actorId: guardId,
      actorRole: 'GUARD',
      targetVisitorId: visitorId,
      targetVisitId: record.visitId,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      details: guardNotes || 'Visual photo verification approved.',
    });

    return { success: true, message: 'Visitor approved successfully.' };
  });
});

/**
 * 2. Callable Function: Check In Visitor (Physical Turnstile Entry)
 */
export const checkInVisitor = functions.https.onCall(async (data, context) => {
  if (!context.auth || (context.auth.token.role !== 'SECURITY' && context.auth.token.role !== 'ADMIN')) {
    throw new functions.https.HttpsError('permission-denied', 'Only authorized security guards can check in visitors.');
  }

  const { visitorId } = data;
  const guardId = context.auth.uid;

  return db.runTransaction(async (transaction) => {
    const recordsSnap = await db.collection('visitRecords').where('visitorId', '==', visitorId).get();
    if (recordsSnap.empty) throw new functions.https.HttpsError('not-found', 'Visit record not found.');

    const docRef = recordsSnap.docs[0].ref;
    const record = recordsSnap.docs[0].data();

    if (record.status !== 'APPROVED') {
      throw new functions.https.HttpsError('failed-precondition', 'Visitor must be Approved before Check In.');
    }

    transaction.update(docRef, {
      entryStatus: 'approved_inside',
      status: 'INSIDE',
      exitStatus: 'active',
      entryTime: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const logRef = db.collection('auditLogs').doc();
    transaction.set(logRef, {
      logId: logRef.id,
      action: 'GUARD_APPROVED',
      actorId: guardId,
      actorRole: 'GUARD',
      targetVisitorId: visitorId,
      targetVisitId: record.visitId,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      details: 'Physical check-in confirmed at turnstile.',
    });

    return { success: true, message: 'Visitor marked inside campus.' };
  });
});

/**
 * 3. Callable Function: Reject Visitor Entry
 */
export const rejectVisitorEntry = functions.https.onCall(async (data, context) => {
  if (!context.auth || (context.auth.token.role !== 'SECURITY' && context.auth.token.role !== 'ADMIN')) {
    throw new functions.https.HttpsError('permission-denied', 'Only authorized security guards can reject visitors.');
  }

  const { visitorId, reason } = data;
  if (!reason) throw new functions.https.HttpsError('invalid-argument', 'Rejection reason is mandatory.');

  const guardId = context.auth.uid;

  return db.runTransaction(async (transaction) => {
    const recordsSnap = await db.collection('visitRecords').where('visitorId', '==', visitorId).get();
    if (recordsSnap.empty) throw new functions.https.HttpsError('not-found', 'Visit record not found.');

    const docRef = recordsSnap.docs[0].ref;
    const record = recordsSnap.docs[0].data();

    transaction.update(docRef, {
      entryStatus: 'rejected',
      status: 'REJECTED',
      rejectionReason: reason,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const logRef = db.collection('auditLogs').doc();
    transaction.set(logRef, {
      logId: logRef.id,
      action: 'GUARD_REJECTED',
      actorId: guardId,
      actorRole: 'GUARD',
      targetVisitorId: visitorId,
      targetVisitId: record.visitId,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      details: { reason },
    });

    return { success: true, message: 'Visitor rejected.' };
  });
});

/**
 * 4. Callable Function: Secure Visitor Self-Checkout (Stage 7)
 * Verifies visitor session/token, finds their active visit with status 'INSIDE',
 * executes Firestore transaction to stamp server exitTime, set status 'CHECKED_OUT',
 * and append audit log. Rejects duplicate or un-entered checkouts.
 */
export const visitorSelfCheckout = functions.https.onCall(async (data, _context) => {
  const { visitorId, token } = data;
  if (!visitorId || !token) {
    throw new functions.https.HttpsError('invalid-argument', 'Visitor credentials missing.');
  }

  return db.runTransaction(async (transaction) => {
    // 1. Authenticate visitor token
    const visitorRef = db.collection('visitors').doc(visitorId);
    const visitorDoc = await transaction.get(visitorRef);
    if (!visitorDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Visitor record not found.');
    }
    const visitor = visitorDoc.data();
    if (visitor?.individualAccessToken !== token) {
      throw new functions.https.HttpsError('permission-denied', 'Invalid visitor session token.');
    }

    // 2. Query active visit with status INSIDE
    const recordsSnap = await db.collection('visitRecords')
      .where('visitorId', '==', visitorId)
      .where('status', '==', 'INSIDE')
      .get();

    if (recordsSnap.empty) {
      // Check if already checked out
      const checkedOutSnap = await db.collection('visitRecords')
        .where('visitorId', '==', visitorId)
        .where('status', '==', 'CHECKED_OUT')
        .get();
      if (!checkedOutSnap.empty) {
        throw new functions.https.HttpsError('already-exists', 'You have already checked out of the campus.');
      }
      throw new functions.https.HttpsError('failed-precondition', 'No active on-campus visit found.');
    }

    const docRef = recordsSnap.docs[0].ref;
    const record = recordsSnap.docs[0].data();

    // 3. Atomically update visit to CHECKED_OUT
    transaction.update(docRef, {
      entryStatus: 'exited',
      status: 'CHECKED_OUT',
      exitStatus: 'exited_normal',
      exitMethod: 'QR_SELF_CHECKOUT',
      exitTime: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // 4. Log audit event
    const logRef = db.collection('auditLogs').doc();
    transaction.set(logRef, {
      logId: logRef.id,
      action: 'VISITOR_CHECKOUT',
      actorId: visitorId,
      actorRole: 'VISITOR',
      targetVisitorId: visitorId,
      targetVisitId: record.visitId,
      targetGroupId: record.groupId,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      details: 'Self-checkout completed via reception QR code scan.',
    });

    return {
      success: true,
      visitId: record.visitId,
      visitorName: visitor.fullName,
      message: 'Self-checkout confirmed. Pass closed.',
    };
  });
});

/**
 * 5. Scheduled Function: DPDP Act 2023 7-Day Visitor Photo Retention Purge
 * Runs every night at midnight to delete photos older than 7 days.
 */
export const cronPurgeExpiredVisits = functions.pubsub
  .schedule('0 0 * * *')
  .timeZone('Asia/Kolkata')
  .onRun(async () => {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const expiredSnap = await db
      .collection('visitRecords')
      .where('entryStatus', '==', 'exited')
      .where('updatedAt', '<', sevenDaysAgo)
      .get();

    for (const docSnap of expiredSnap.docs) {
      const data = docSnap.data();
      // Remove photo from Storage bucket
      if (data.visitorId) {
        try {
          const file = storage.bucket().file(`visitors/${data.visitorId}/face_snapshot.jpg`);
          await file.delete({ ignoreNotFound: true });
        } catch {
          // ignore
        }
      }
    }
  });

/**
 * 6. Callable Function: Admin Create Security Officer Account
 * Verifies caller has ADMIN custom claim, creates or retrieves Firebase Auth user,
 * applies custom claims via Firebase Admin SDK, writes Firestore profile,
 * and maintains atomic consistency and audit logs.
 */
export const adminCreateSecurityOfficer = functions.https.onCall(async (data, context) => {
  // 1. Authenticate caller and verify ADMIN custom claim on server
  if (!context.auth || context.auth.token.role !== 'ADMIN') {
    throw new functions.https.HttpsError('permission-denied', 'Only institution administrators can create staff accounts.');
  }

  const { email, temporaryPassword, badgeNumber, fullName, role, assignedGateId, assignedGateName, activeShift } = data;
  if (!badgeNumber || !fullName || !role) {
    throw new functions.https.HttpsError('invalid-argument', 'Badge number, full name, and role are required.');
  }

  const validRoles = ['SECURITY', 'GUARD', 'HEAD_SECURITY', 'ADMIN'];
  if (!validRoles.includes(role)) {
    throw new functions.https.HttpsError('invalid-argument', `Invalid role. Must be one of: ${validRoles.join(', ')}`);
  }

  // Generate fallback email if not supplied
  const targetEmail = (email && email.trim()) || `${badgeNumber.toLowerCase().replace(/[^a-z0-9]/g, '')}@campuspass.local`;
  let targetUid = '';
  let isNewAuthUser = false;

  try {
    // 2. Check if Auth user already exists or create new one
    try {
      const existingUser = await admin.auth().getUserByEmail(targetEmail);
      targetUid = existingUser.uid;

      // Prevent caller from modifying their own claims through this endpoint
      if (targetUid === context.auth.uid) {
        throw new functions.https.HttpsError('permission-denied', 'Administrators cannot re-provision their own account.');
      }

      // Preserve existing custom claims while assigning target role
      const existingClaims = existingUser.customClaims || {};
      await admin.auth().setCustomUserClaims(targetUid, {
        ...existingClaims,
        role,
      });
    } catch (authErr: any) {
      if (authErr.code === 'auth/user-not-found') {
        const newUser = await admin.auth().createUser({
          email: targetEmail,
          password: temporaryPassword || 'CampusPass@2026',
          displayName: fullName,
        });
        targetUid = newUser.uid;
        isNewAuthUser = true;

        // Assign custom claims
        await admin.auth().setCustomUserClaims(targetUid, { role });
      } else {
        throw authErr;
      }
    }

    // 3. Synchronize Firestore /securityUsers profile
    const staffRef = db.collection('securityUsers').doc(targetUid);
    try {
      await staffRef.set({
        userId: targetUid,
        badgeNumber,
        fullName,
        email: targetEmail,
        role,
        assignedGateId: assignedGateId || 'gate-01',
        assignedGateName: assignedGateName || 'North Main Gate',
        activeShift: activeShift || 'MORNING',
        isActive: true,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        createdByAdminUid: context.auth.uid,
      }, { merge: true });
    } catch (firestoreErr) {
      // Rollback newly created Auth user to prevent orphan inconsistency
      if (isNewAuthUser) {
        await admin.auth().deleteUser(targetUid).catch(() => {});
      }
      throw new functions.https.HttpsError('internal', 'Failed to synchronize Firestore staff profile.');
    }

    // 4. Record administrative action in immutable audit log
    const logRef = db.collection('auditLogs').doc();
    await logRef.set({
      logId: logRef.id,
      action: 'SECURITY_STAFF_CREATED',
      actorId: context.auth.uid,
      actorRole: 'ADMIN',
      targetVisitorId: targetUid,
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      details: {
        message: `Security staff user ${fullName} (${badgeNumber}) created/synced with custom claim role '${role}'.`,
        email: targetEmail,
        role,
      },
    });

    return {
      success: true,
      userId: targetUid,
      email: targetEmail,
      role,
      message: `Staff account ${fullName} provisioned with server-verified role '${role}'.`,
    };
  } catch (err: any) {
    if (err instanceof functions.https.HttpsError) throw err;
    throw new functions.https.HttpsError('internal', err.message || 'Staff provisioning failed.');
  }
});

/**
 * 7. Callable Function: Admin Synchronize Existing Staff Claims (Migration Tool)
 * Allows ADMIN to apply server-controlled custom claims to legacy/existing accounts.
 */
export const adminSyncStaffClaims = functions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.role !== 'ADMIN') {
    throw new functions.https.HttpsError('permission-denied', 'Only institution administrators can synchronize staff claims.');
  }

  const { targetUid, role } = data;
  if (!targetUid || !role) {
    throw new functions.https.HttpsError('invalid-argument', 'targetUid and role are required.');
  }

  const validRoles = ['SECURITY', 'GUARD', 'HEAD_SECURITY', 'ADMIN'];
  if (!validRoles.includes(role)) {
    throw new functions.https.HttpsError('invalid-argument', `Invalid role: ${role}`);
  }

  // Prevent caller from modifying their own claims
  if (targetUid === context.auth.uid) {
    throw new functions.https.HttpsError('permission-denied', 'Administrators cannot alter their own role claims.');
  }

  // Verify target user exists in Firebase Auth
  const targetUser = await admin.auth().getUser(targetUid);

  // Preserve existing unrelated claims and apply role
  const existingClaims = targetUser.customClaims || {};
  await admin.auth().setCustomUserClaims(targetUid, {
    ...existingClaims,
    role,
  });

  // Update Firestore profile
  const staffRef = db.collection('securityUsers').doc(targetUid);
  await staffRef.update({
    role,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }).catch(async () => {
    // If doc didn't exist with UID, create it
    await staffRef.set({
      userId: targetUid,
      role,
      fullName: targetUser.displayName || 'Staff Member',
      email: targetUser.email || '',
      isActive: true,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
  });

  // Record Audit Trail
  const logRef = db.collection('auditLogs').doc();
  await logRef.set({
    logId: logRef.id,
    action: 'SECURITY_STAFF_ROLE_SYNCED',
    actorId: context.auth.uid,
    actorRole: 'ADMIN',
    targetVisitorId: targetUid,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
    details: `Role custom claim '${role}' applied to user ${targetUid} (${targetUser.email}).`,
  });

  return { success: true, message: `Custom claim '${role}' successfully assigned to user ${targetUid}.` };
});

/**
 * 8. Callable Function: Admin Toggle Security Officer Active State
 */
export const adminToggleStaffStatus = functions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.token.role !== 'ADMIN') {
    throw new functions.https.HttpsError('permission-denied', 'Only administrators can update staff status.');
  }

  const { userId, isActive } = data;
  if (!userId || typeof isActive !== 'boolean') {
    throw new functions.https.HttpsError('invalid-argument', 'userId and isActive boolean required.');
  }

  if (userId === context.auth.uid) {
    throw new functions.https.HttpsError('permission-denied', 'Administrators cannot deactivate their own account.');
  }

  const staffRef = db.collection('securityUsers').doc(userId);
  const docSnap = await staffRef.get();
  if (!docSnap.exists) {
    throw new functions.https.HttpsError('not-found', 'Staff user not found.');
  }

  // Update Firestore
  await staffRef.update({
    isActive,
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Synchronize Firebase Auth disabled state if user exists in Auth
  try {
    await admin.auth().updateUser(userId, { disabled: !isActive });
  } catch {
    // Non-fatal if user is stored by badge ID rather than Auth UID
  }

  const logRef = db.collection('auditLogs').doc();
  await logRef.set({
    logId: logRef.id,
    action: 'SECURITY_STAFF_STATUS_UPDATED',
    actorId: context.auth.uid,
    actorRole: 'ADMIN',
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
    details: `Staff ${userId} active status changed to ${isActive}.`,
  });

  return { success: true, message: `Staff status updated to ${isActive ? 'Active' : 'Disabled'}.` };
});

/**
 * Campus Geofence Configuration for Cloud Functions Backend
 * Aligned with central configuration constants
 */
const BACKEND_GEOFENCE_CONFIG = {
  latitude: 13.0827, // Dev placeholder
  longitude: 80.2707, // Dev placeholder
  radiusMeters: 350, // 350m perimeter radius
  maxAcceptableAccuracyMeters: 50, // 50m max acceptable accuracy
  minIntervalBetweenUpdatesMs: 10000, // 10s rate limit
  consecutiveOutsideForAlert: 3, // 3 consecutive outside readings trigger POSSIBLE_EXIT alert
};

function calculateBackendHaversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
            Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * 9. Callable Function: Update Visitor Location
 * Handles secure GPS coordinate reporting, server-side geofence evaluation,
 * rate limiting, exit detection alert, and audit logging.
 * Decoupled per visitor (never uses leader device location for other members).
 * NEVER automatically checks out visitors based on GPS.
 */
export const updateVisitorLocation = functions.https.onCall(async (data, context) => {
  const { visitorId, token, latitude, longitude, accuracy } = data;

  if (!visitorId || typeof visitorId !== 'string') {
    throw new functions.https.HttpsError('invalid-argument', 'visitorId is required.');
  }

  if (typeof latitude !== 'number' || typeof longitude !== 'number' || typeof accuracy !== 'number') {
    throw new functions.https.HttpsError('invalid-argument', 'latitude, longitude, and accuracy must be valid numbers.');
  }

  if (!isFinite(latitude) || !isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new functions.https.HttpsError('invalid-argument', 'Coordinates out of geographic range.');
  }

  if (!isFinite(accuracy) || accuracy < 0) {
    throw new functions.https.HttpsError('invalid-argument', 'Accuracy must be a non-negative number.');
  }

  // 1. Verify Visitor Profile and Authentication Token
  const visitorDocRef = db.collection('visitors').doc(visitorId);
  const visitorSnap = await visitorDocRef.get();
  if (!visitorSnap.exists) {
    throw new functions.https.HttpsError('not-found', 'Visitor record not found.');
  }
  const visitorData = visitorSnap.data()!;

  // Authorization check: Either authenticated staff or caller provides matching individualAccessToken
  const isStaff = context.auth && (context.auth.token.role === 'SECURITY' || context.auth.token.role === 'ADMIN');
  if (!isStaff && (!token || token !== visitorData.individualAccessToken)) {
    throw new functions.https.HttpsError('permission-denied', 'Invalid visitor session token.');
  }

  // 2. Fetch Active Visit Record
  const recordsSnap = await db.collection('visitRecords')
    .where('visitorId', '==', visitorId)
    .orderBy('createdAt', 'desc')
    .limit(1)
    .get();

  if (recordsSnap.empty) {
    throw new functions.https.HttpsError('not-found', 'No visit record found for this visitor.');
  }

  const visitDoc = recordsSnap.docs[0];
  const visitRef = visitDoc.ref;
  const visitData = visitDoc.data();

  // Active visit check: Reject if visit is checked out or rejected
  if (visitData.status === 'CHECKED_OUT' || visitData.exitStatus === 'exited_normal' || visitData.exitStatus === 'exited_manual' || visitData.status === 'REJECTED') {
    throw new functions.https.HttpsError('failed-precondition', 'Cannot update location for a checked out or rejected visit.');
  }

  // Rate Limiting check
  const nowMs = Date.now();
  if (visitData.lastLocationTimestamp) {
    const lastTimeMs = visitData.lastLocationTimestamp.toMillis ? visitData.lastLocationTimestamp.toMillis() : new Date(visitData.lastLocationTimestamp).getTime();
    if (nowMs - lastTimeMs < BACKEND_GEOFENCE_CONFIG.minIntervalBetweenUpdatesMs) {
      throw new functions.https.HttpsError('resource-exhausted', 'Rate limit exceeded: updates must be at least 10 seconds apart.');
    }
  }

  // 3. Server-side Geofence Evaluation
  const distanceMeters = calculateBackendHaversine(
    latitude,
    longitude,
    BACKEND_GEOFENCE_CONFIG.latitude,
    BACKEND_GEOFENCE_CONFIG.longitude
  );

  const isAcceptableAccuracy = accuracy <= BACKEND_GEOFENCE_CONFIG.maxAcceptableAccuracyMeters;
  let geofenceStatus: 'INSIDE_CAMPUS' | 'OUTSIDE_CAMPUS' | 'LOCATION_UNCERTAIN';

  if (!isAcceptableAccuracy) {
    geofenceStatus = 'LOCATION_UNCERTAIN';
  } else if (distanceMeters + accuracy <= BACKEND_GEOFENCE_CONFIG.radiusMeters) {
    geofenceStatus = 'INSIDE_CAMPUS';
  } else if (distanceMeters - accuracy > BACKEND_GEOFENCE_CONFIG.radiusMeters) {
    geofenceStatus = 'OUTSIDE_CAMPUS';
  } else {
    geofenceStatus = 'LOCATION_UNCERTAIN';
  }

  // 4. Exit Detection (Caution Alert - NEVER automatic checkout)
  let consecutiveOutside = visitData.consecutiveOutsideCount || 0;
  let possibleExitAlert = visitData.possibleExitAlert || false;

  if (geofenceStatus === 'OUTSIDE_CAMPUS') {
    consecutiveOutside += 1;
    if (consecutiveOutside >= BACKEND_GEOFENCE_CONFIG.consecutiveOutsideForAlert) {
      possibleExitAlert = true;
    }
  } else if (geofenceStatus === 'INSIDE_CAMPUS') {
    consecutiveOutside = 0;
    possibleExitAlert = false;
  }

  // 5. Atomic Update to Visit Record & Visitor Profile
  await db.runTransaction(async (transaction) => {
    transaction.update(visitRef, {
      lastLatitude: latitude,
      lastLongitude: longitude,
      lastAccuracy: accuracy,
      lastLocationTimestamp: admin.firestore.FieldValue.serverTimestamp(),
      geofenceStatus,
      distanceFromCampusMeters: distanceMeters,
      consecutiveOutsideCount: consecutiveOutside,
      possibleExitAlert,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    transaction.update(visitorDocRef, {
      gpsPermissionStatus: 'granted',
      gpsCoordinates: {
        latitude,
        longitude,
        accuracy,
        timestamp: new Date().toISOString(),
        geofenceStatus,
        distanceFromCenterMeters: distanceMeters,
      },
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    // If alert triggered for the first time, record audit log
    if (possibleExitAlert && !visitData.possibleExitAlert) {
      const logRef = db.collection('auditLogs').doc();
      transaction.set(logRef, {
        logId: logRef.id,
        action: 'GUARD_APPROVED',
        actorId: 'SYSTEM',
        actorRole: 'SYSTEM',
        targetVisitorId: visitorId,
        targetVisitId: visitData.visitId,
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        details: `POSSIBLE_EXIT_DETECTED: Visitor logged ${consecutiveOutside} consecutive readings outside campus perimeter (${distanceMeters}m from center).`,
      });
    }
  });

  return {
    success: true,
    geofenceStatus,
    distanceMeters,
    possibleExitAlert,
    message: 'Visitor location updated successfully.',
  };
});

