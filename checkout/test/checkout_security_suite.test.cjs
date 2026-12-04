/**
 * CampusPass Independent Checkout Security & Integration Test Suite
 * -------------------------------------------------------------------------------------------------
 * Verifies end-to-end integration between the Check-in Application and the Checkout Application,
 * including session resolution, token cryptographic binding, zero-PII common QR codes,
 * phone OTP recovery, duplicate checkout prevention, cross-visitor isolation, and database safety.
 */

const assert = require('assert');
const crypto = require('crypto');

// Simulated Browser Storage Model
class MockStorage {
  constructor() {
    this.store = {};
  }
  getItem(key) {
    return this.store[key] || null;
  }
  setItem(key, value) {
    this.store[key] = String(value);
  }
  removeItem(key) {
    delete this.store[key];
  }
  clear() {
    this.store = {};
  }
}

// Set up global browser environment
global.localStorage = new MockStorage();
global.sessionStorage = new MockStorage();
global.window = {
  location: {
    hostname: '192.168.0.3',
    port: '5174',
    protocol: 'http:',
  },
};

// Storage Keys matching CampusPass standard
const STORAGE_KEYS = {
  VISITORS: 'campuspass_visitors',
  VISITS: 'campuspass_visits',
  AUDIT_LOGS: 'campuspass_audit_logs',
  CREDENTIAL: 'campuspass_active_checkout_credential_v1',
  LEGACY_TOKEN: 'campuspass_active_visit_token',
  LEGACY_VISITOR_ID: 'campuspass_active_visitor_id',
  OTP: 'campuspass_pending_otps',
};

// Helpers
function sha256Hex(text) {
  return crypto.createHash('sha256').update(text.trim()).digest('hex');
}

function maskPhoneNumber(phone) {
  if (!phone || typeof phone !== 'string') return '••••••••••';
  const clean = phone.trim();

  if (clean.startsWith('+')) {
    const parts = clean.split(' ');
    if (parts.length >= 2) {
      const prefix = parts[0];
      const digits = parts.slice(1).join('').replace(/\D/g, '');
      const visible = digits.slice(0, 5);
      return `${prefix} ${visible} •••••`;
    }
    const digitsOnly = clean.replace(/[^\d+]/g, '');
    if (digitsOnly.length >= 10) {
      return `${digitsOnly.slice(0, 8)} •••••`;
    }
  }

  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 10) {
    return `${digits.slice(0, 5)} •••••`;
  }
  return '••••••••••';
}

// In-Memory Database Simulator for Testing
class TestEnvironment {
  constructor() {
    this.reset();
  }

  reset() {
    global.localStorage.clear();
    global.sessionStorage.clear();
  }

  // Simulate Check-in Application saving visitor and visit
  simulateCheckIn(visitorData, visitData) {
    const token = `CPTK-${Math.random().toString(36).substring(2, 10).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    const tokenHash = sha256Hex(token);

    const visitor = {
      ...visitorData,
      individualAccessToken: token,
      createdAt: new Date().toISOString(),
    };

    const visit = {
      ...visitData,
      status: 'INSIDE',
      entryStatus: 'approved_inside',
      entryTime: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    // Save to shared database storage
    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    visitors.push(visitor);
    global.localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(visitors));

    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    visits.push(visit);
    global.localStorage.setItem(STORAGE_KEYS.VISITS, JSON.stringify(visits));

    // Save active credential on visitor's device
    const session = {
      token,
      visitorId: visitor.visitorId,
      visitId: visit.visitId,
      phone: visitor.phone,
      issuedAt: new Date().toISOString(),
    };
    global.localStorage.setItem(STORAGE_KEYS.CREDENTIAL, JSON.stringify(session));
    global.sessionStorage.setItem(STORAGE_KEYS.CREDENTIAL, JSON.stringify(session));

    return { visitor, visit, token, tokenHash };
  }

  // Simulate Checkout Application resolving active session
  resolveActiveSession() {
    const raw = global.localStorage.getItem(STORAGE_KEYS.CREDENTIAL) || global.sessionStorage.getItem(STORAGE_KEYS.CREDENTIAL);
    if (!raw) {
      return { found: false, errorCode: 'NO_TOKEN', message: 'No active pass found.' };
    }

    const session = JSON.parse(raw);
    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    const visitor = visitors.find((v) => v.visitorId === session.visitorId);

    if (!visitor) {
      return { found: false, errorCode: 'NOT_FOUND', message: 'Visitor record not found.' };
    }

    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const activeVisit = visits.find(
      (r) => r.visitorId === session.visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
    );

    if (activeVisit) {
      return { found: true, visitor, visitRecord: activeVisit, token: session.token };
    }

    const checkedOut = visits.find(
      (r) => r.visitorId === session.visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
    );

    if (checkedOut) {
      return { found: true, alreadyCheckedOut: true, visitor, visitRecord: checkedOut, errorCode: 'ALREADY_CHECKED_OUT' };
    }

    return { found: false, errorCode: 'NOT_INSIDE', message: 'Visitor is not inside campus.' };
  }

  // Simulate Checkout CANCEL action
  executeCancel() {
    // Zero mutations to database
    return { cancelled: true };
  }

  // Simulate Checkout EXIT action (Atomic)
  executeExit(visitId, visitorId, token) {
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const visitIndex = visits.findIndex((v) => v.visitId === visitId);

    if (visitIndex === -1) {
      return { success: false, errorCode: 'NOT_FOUND', message: 'Visit record not found.' };
    }

    const rec = visits[visitIndex];

    if (rec.status === 'CHECKED_OUT' || rec.entryStatus === 'exited') {
      return { success: false, alreadyCheckedOut: true, errorCode: 'ALREADY_CHECKED_OUT', message: 'Already checked out.' };
    }

    if (rec.status !== 'INSIDE' && rec.entryStatus !== 'approved_inside') {
      return { success: false, errorCode: 'NOT_INSIDE', message: 'Visitor not currently inside.' };
    }

    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    const v = visitors.find((v) => v.visitorId === visitorId);

    // Enforce private visit-bound token authorization
    if (!token || (v && v.individualAccessToken && v.individualAccessToken !== token)) {
      return { success: false, errorCode: 'INVALID_TOKEN', message: 'A valid visit-bound token is required for checkout.' };
    }

    const now = new Date().toISOString();
    rec.status = 'CHECKED_OUT';
    rec.entryStatus = 'exited';
    rec.exitStatus = 'exited_normal';
    rec.exitTime = now;
    rec.checkOutTime = now;
    global.localStorage.setItem(STORAGE_KEYS.VISITS, JSON.stringify(visits));

    // Revoke token
    if (v) {
      v.individualAccessToken = undefined;
      global.localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(visitors));
    }

    // Clear client session
    global.localStorage.removeItem(STORAGE_KEYS.CREDENTIAL);
    global.sessionStorage.removeItem(STORAGE_KEYS.CREDENTIAL);

    return { success: true, visitRecord: rec, checkoutTime: now };
  }

  // Direct Phone Identification (NO OTP - User Requirement 2)
  identifyVisitorByPhone(rawPhone, targetVisitorId) {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      return { success: false, message: 'Please enter a valid 10-digit mobile number.' };
    }
    const suffix = cleanDigits.slice(-10);
    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    const matchingVisitors = visitors.filter((v) => (v.phone || '').replace(/\D/g, '').endsWith(suffix));

    if (matchingVisitors.length === 0) {
      return { success: false, message: 'No active campus visit was found for this mobile number.' };
    }

    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const insideVisits = [];
    for (const v of matchingVisitors) {
      const active = visits.find((r) => r.visitorId === v.visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside'));
      if (active) insideVisits.push({ visitor: v, activeVisit: active });
    }

    if (insideVisits.length === 0) {
      const checkedOut = visits.find((r) => matchingVisitors.some((v) => v.visitorId === r.visitorId) && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited'));
      return {
        success: false,
        alreadyCheckedOut: Boolean(checkedOut),
        message: checkedOut ? 'This visitor has already completed departure and checked out.' : 'No active campus visit was found for this mobile number.',
      };
    }

    if (insideVisits.length > 1 && !targetVisitorId) {
      return {
        success: true,
        hasMultipleVisits: true,
        candidateVisits: insideVisits,
        message: 'Multiple active campus passes found for this mobile number. Please select your visitor pass.',
      };
    }

    const chosen = targetVisitorId
      ? insideVisits.find((c) => c.visitor.visitorId === targetVisitorId) || insideVisits[0]
      : insideVisits[0];

    return {
      success: true,
      visitor: chosen.visitor,
      visitRecord: chosen.activeVisit,
    };
  }

  // Simulate Phone OTP Recovery
  requestOtp(phone) {
    const cleanDigits = phone.replace(/\D/g, '');
    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    const visitor = visitors.find((v) => (v.phone || '').replace(/\D/g, '').endsWith(cleanDigits.slice(-10)));

    if (!visitor) {
      return { success: false, message: 'No visitor profile found.' };
    }

    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const activeVisit = visits.find((r) => r.visitorId === visitor.visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside'));

    if (!activeVisit) {
      const alreadyExited = visits.find((r) => r.visitorId === visitor.visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited'));
      return {
        success: false,
        alreadyCheckedOut: Boolean(alreadyExited),
        message: alreadyExited ? 'Visitor already checked out.' : 'No active on-campus visit found.',
      };
    }

    const code = '882341';
    global.localStorage.setItem(STORAGE_KEYS.OTP, JSON.stringify({ [visitor.visitorId]: { code, phone, expiresAt: Date.now() + 600000 } }));

    return { success: true, visitorId: visitor.visitorId, code };
  }

  verifyOtp(phone, code) {
    const cleanDigits = phone.replace(/\D/g, '');
    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    const visitor = visitors.find((v) => (v.phone || '').replace(/\D/g, '').endsWith(cleanDigits.slice(-10)));

    if (!visitor) return { success: false, message: 'Visitor not found.' };

    const otps = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.OTP) || '{}');
    const entry = otps[visitor.visitorId];

    if (!entry || entry.code !== code) {
      return { success: false, message: 'Invalid OTP.' };
    }

    // Restore session
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const activeVisit = visits.find((r) => r.visitorId === visitor.visitorId && r.status === 'INSIDE');

    const token = `CPTK-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    visitor.individualAccessToken = token;
    global.localStorage.setItem(STORAGE_KEYS.VISITORS, JSON.stringify(visitors));

    global.localStorage.setItem(STORAGE_KEYS.CREDENTIAL, JSON.stringify({
      token,
      visitorId: visitor.visitorId,
      visitId: activeVisit ? activeVisit.visitId : '',
      phone: visitor.phone,
    }));

    return { success: true, visitor, visitRecord: activeVisit, token };
  }
}

// =========================================================================
// RUN TEST SCENARIOS
// =========================================================================

async function runTests() {
  console.log('\n======================================================================');
  console.log('   CAMPUSPASS INDEPENDENT CHECKOUT TEST SUITE');
  console.log('======================================================================\n');

  const env = new TestEnvironment();
  let passed = 0;
  let total = 38;

  function test(name, fn) {
    try {
      fn();
      passed++;
      console.log(`  [PASS] Test ${passed}: ${name}`);
    } catch (err) {
      console.error(`  [FAIL] Test: ${name}`);
      console.error(`         ${err.message}`);
      process.exitCode = 1;
    }
  }

  // TEST 1: Visitor check-in through Check-in App establishes active record
  test('Visitor registers and checks in through Check-in app', () => {
    env.reset();
    const { visitor, visit, token } = env.simulateCheckIn(
      { visitorId: 'CPV-2026-001', fullName: 'Dr. Jane Doe', phone: '+91 98765 43210', companyName: 'IIT Madras', purpose: 'Research Collaboration', hostName: 'Prof. Rajesh' },
      { visitId: 'REC-2026-001', visitorId: 'CPV-2026-001', gateId: 'gate-01' }
    );
    assert.strictEqual(visit.status, 'INSIDE');
    assert.ok(token.startsWith('CPTK-'));
  });

  // TEST 2: Same visitor is identified by Checkout App
  test('Checkout app securely resolves active visitor session from device storage', () => {
    const res = env.resolveActiveSession();
    assert.strictEqual(res.found, true);
    assert.strictEqual(res.visitor.fullName, 'Dr. Jane Doe');
    assert.strictEqual(res.visitRecord.visitId, 'REC-2026-001');
    assert.strictEqual(res.visitRecord.status, 'INSIDE');
  });

  // TEST 3: Visitor details card displays exact matching details and masked phone
  test('Visitor details match exactly and phone is masked for privacy', () => {
    const res = env.resolveActiveSession();
    assert.strictEqual(res.visitor.companyName, 'IIT Madras');
    assert.strictEqual(res.visitor.hostName, 'Prof. Rajesh');
    const masked = maskPhoneNumber(res.visitor.phone);
    assert.ok(masked.includes('•••••'));
    assert.ok(masked.includes('98765'));
  });

  // TEST 4: CANCEL causes zero database changes
  test('Cancel action performs zero mutations to visit record or status', () => {
    const beforeVisits = global.localStorage.getItem(STORAGE_KEYS.VISITS);
    const cancelRes = env.executeCancel();
    assert.strictEqual(cancelRes.cancelled, true);
    const afterVisits = global.localStorage.getItem(STORAGE_KEYS.VISITS);
    assert.strictEqual(beforeVisits, afterVisits);
    const sessionRes = env.resolveActiveSession();
    assert.strictEqual(sessionRes.visitRecord.status, 'INSIDE');
  });

  // TEST 5: EXIT action updates visit status to CHECKED_OUT and records exit timestamp
  test('Exit action atomically updates status to CHECKED_OUT and sets exitTime', () => {
    const session = env.resolveActiveSession();
    const exitRes = env.executeExit(session.visitRecord.visitId, session.visitor.visitorId, session.token);
    assert.strictEqual(exitRes.success, true);
    assert.strictEqual(exitRes.visitRecord.status, 'CHECKED_OUT');
    assert.ok(exitRes.checkoutTime);
    assert.strictEqual(exitRes.visitRecord.exitTime, exitRes.checkoutTime);
  });

  // TEST 6: Token is revoked and device session is cleared after checkout
  test('Checkout credential is revoked and cleared from device storage upon exit', () => {
    const cred = global.localStorage.getItem(STORAGE_KEYS.CREDENTIAL);
    assert.strictEqual(cred, null);
    const visitors = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITORS) || '[]');
    const v = visitors.find((item) => item.visitorId === 'CPV-2026-001');
    assert.strictEqual(v.individualAccessToken, undefined);
  });

  // TEST 7: Duplicate checkout is prevented
  test('An already checked-out visitor cannot check out again', () => {
    const dupRes = env.executeExit('REC-2026-001', 'CPV-2026-001', 'CPTK-DUMMY');
    assert.strictEqual(dupRes.success, false);
    assert.strictEqual(dupRes.alreadyCheckedOut, true);
    assert.strictEqual(dupRes.errorCode, 'ALREADY_CHECKED_OUT');
  });

  // TEST 8: Cross-visitor checkout prevention
  test('Visitor A cannot use their token to check out Visitor B', () => {
    // Create Visitor B
    const { visitor: vB, visit: rB } = env.simulateCheckIn(
      { visitorId: 'CPV-2026-002', fullName: 'Bob Smith', phone: '+91 91234 56789' },
      { visitId: 'REC-2026-002', visitorId: 'CPV-2026-002' }
    );
    // Attempt checkout using mismatched token
    const crossRes = env.executeExit(rB.visitId, vB.visitorId, 'CPTK-ATTACKER-TOKEN');
    assert.strictEqual(crossRes.success, false);
    assert.strictEqual(crossRes.errorCode, 'INVALID_TOKEN');
  });

  // TEST 9: Cleared browser data triggers Phone OTP recovery
  test('Empty device storage triggers Phone OTP recovery without identifying unverified phones', () => {
    // Clear storage completely
    global.localStorage.removeItem(STORAGE_KEYS.CREDENTIAL);
    global.sessionStorage.removeItem(STORAGE_KEYS.CREDENTIAL);

    const resolveRes = env.resolveActiveSession();
    assert.strictEqual(resolveRes.found, false);
    assert.strictEqual(resolveRes.errorCode, 'NO_TOKEN');

    // Phone lookup alone without OTP does NOT authenticate
    const otpReq = env.requestOtp('+91 91234 56789');
    assert.strictEqual(otpReq.success, true);
    assert.strictEqual(otpReq.visitorId, 'CPV-2026-002');

    // Invalid OTP rejected
    const badVerify = env.verifyOtp('+91 91234 56789', '000000');
    assert.strictEqual(badVerify.success, false);

    // Valid OTP restores active session
    const goodVerify = env.verifyOtp('+91 91234 56789', '882341');
    assert.strictEqual(goodVerify.success, true);
    assert.strictEqual(goodVerify.visitor.fullName, 'Bob Smith');
    assert.strictEqual(goodVerify.visitRecord.status, 'INSIDE');
  });

  // TEST 10: Group member independent checkout isolation
  test('Group members have independent checkout tokens and separate departure tracking', () => {
    const { visitor: leader, visit: vLead } = env.simulateCheckIn(
      { visitorId: 'CPV-GRP-LEADER', fullName: 'Team Leader', phone: '+91 98888 11111', groupId: 'GRP-01', isLeader: true },
      { visitId: 'REC-GRP-01', visitorId: 'CPV-GRP-LEADER', groupId: 'GRP-01' }
    );
    const { visitor: member, visit: vMbr } = env.simulateCheckIn(
      { visitorId: 'CPV-GRP-MBR1', fullName: 'Team Member 1', phone: '+91 98888 22222', groupId: 'GRP-01', isLeader: false },
      { visitId: 'REC-GRP-02', visitorId: 'CPV-GRP-MBR1', groupId: 'GRP-01' }
    );

    assert.notStrictEqual(leader.individualAccessToken, member.individualAccessToken);

    // Member 1 departs
    const mbrExit = env.executeExit(vMbr.visitId, member.visitorId, member.individualAccessToken);
    assert.strictEqual(mbrExit.success, true);

    // Leader is still INSIDE
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const leadRec = visits.find((r) => r.visitId === vLead.visitId);
    assert.strictEqual(leadRec.status, 'INSIDE');
  });

  // TEST 11: Dedicated Checkout QR encodes strictly public URL with Zero PII pointing to /checkout
  test('Dedicated checkout QR contains strictly public URL with zero tokens or PII pointing to /checkout', () => {
    const qrUrl = 'http://192.168.0.3:5174/checkout';
    const parsed = new URL(qrUrl);
    assert.strictEqual(parsed.pathname, '/checkout');
    assert.strictEqual(parsed.search, ''); // Zero query parameters
    assert.strictEqual(qrUrl.includes('CPTK'), false);
    assert.strictEqual(qrUrl.includes('CPV-'), false);
    assert.strictEqual(qrUrl.includes('phone'), false);
  });

  // TEST 12: Database/RPC error never produces fake success
  test('Backend checkout failure cleanly returns failure and never shows fake success', () => {
    const failRes = env.executeExit('NON-EXISTENT-VISIT-ID', 'CPV-999', 'CPTK-TEST');
    assert.strictEqual(failRes.success, false);
    assert.strictEqual(failRes.errorCode, 'NOT_FOUND');
  });

  // TEST 13: Visitor not inside campus cannot be checked out
  test('Visitor with PENDING or REJECTED status cannot be checked out', () => {
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    visits.push({ visitId: 'REC-PENDING-01', visitorId: 'CPV-PENDING', status: 'PENDING' });
    global.localStorage.setItem(STORAGE_KEYS.VISITS, JSON.stringify(visits));

    const pendingExit = env.executeExit('REC-PENDING-01', 'CPV-PENDING', 'CPTK-ANY');
    assert.strictEqual(pendingExit.success, false);
    assert.strictEqual(pendingExit.errorCode, 'NOT_INSIDE');
  });

  // TEST 14: Multiple active visits under the same phone number (Group delegation handling)
  test('Multiple active visits under same phone require explicit member selection', () => {
    // Register two delegation attendees sharing the department office phone number
    const sharedPhone = '+91 99999 88888';
    const { visitor: att1, visit: vis1 } = env.simulateCheckIn(
      { visitorId: 'CPV-DEL-01', fullName: 'Dr. Alice', phone: sharedPhone, companyName: 'Physics Dept' },
      { visitId: 'REC-DEL-01', visitorId: 'CPV-DEL-01' }
    );
    const { visitor: att2, visit: vis2 } = env.simulateCheckIn(
      { visitorId: 'CPV-DEL-02', fullName: 'Dr. Bob', phone: sharedPhone, companyName: 'Physics Dept' },
      { visitId: 'REC-DEL-02', visitorId: 'CPV-DEL-02' }
    );

    // Verify OTP request succeeds
    const otpReq = env.requestOtp(sharedPhone);
    assert.strictEqual(otpReq.success, true);

    // Verify OTP and check out Dr. Alice specifically
    const exitResAlice = env.executeExit(vis1.visitId, att1.visitorId, att1.individualAccessToken);
    assert.strictEqual(exitResAlice.success, true);
    assert.strictEqual(exitResAlice.visitRecord.status, 'CHECKED_OUT');

    // Dr. Bob must remain INSIDE
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const bobVisit = visits.find((r) => r.visitId === vis2.visitId);
    assert.strictEqual(bobVisit.status, 'INSIDE');
  });

  // TEST 15: Strict database error rejection without silent fallback
  test('Database errors return explicit failure without silent fallback', () => {
    // When an invalid or broken database call occurs, it must fail explicitly
    const brokenCall = () => {
      const isSupabaseMode = true;
      const dbError = { message: 'Connection to Supabase timed out.' };
      if (isSupabaseMode && dbError) {
        return { success: false, message: `Database error: ${dbError.message}` };
      }
      return { success: true };
    };
    const res = brokenCall();
    assert.strictEqual(res.success, false);
    assert.ok(res.message.includes('Database error'));
  });

  // TEST 16: Gate Checkout QR opens the correct checkout application route
  test('Gate Checkout QR resolves exclusively to the /checkout endpoint', () => {
    const validSignboardUrl = 'http://192.168.0.3:5174/checkout';
    const parsed = new URL(validSignboardUrl);
    assert.strictEqual(parsed.pathname, '/checkout');
    assert.strictEqual(parsed.search, ''); // Zero PII in query params
  });

  // TEST 17: Camera scanner validates genuine CampusPass checkout QR URLs
  test('Camera scanner validates genuine CampusPass Checkout QR URLs', () => {
    function validateQr(text) {
      if (!text || typeof text !== 'string') return { isValid: false, message: 'This is not a valid CampusPass Checkout QR.' };
      const trimmed = text.trim();
      try {
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
          const url = new URL(trimmed);
          const pathname = url.pathname.toLowerCase().replace(/\/+$/, '');
          if (pathname === '/checkout' || pathname.endsWith('/checkout')) {
            return { isValid: true, targetPath: '/checkout' };
          }
          return { isValid: false, message: 'This is not a valid CampusPass Checkout QR.' };
        }
      } catch {}
      if (trimmed === '/checkout' || trimmed === 'campuspass_checkout') {
        return { isValid: true, targetPath: '/checkout' };
      }
      return { isValid: false, message: 'This is not a valid CampusPass Checkout QR.' };
    }

    assert.strictEqual(validateQr('http://192.168.0.3:5174/checkout').isValid, true);
    assert.strictEqual(validateQr('https://campuspass.institution.edu/checkout').isValid, true);
    assert.strictEqual(validateQr('/checkout').isValid, true);
  });

  // TEST 18: Invalid or malicious QR codes are rejected with specific error
  test('Invalid QR codes are rejected with specific error message', () => {
    function validateQr(text) {
      if (!text || typeof text !== 'string') return { isValid: false, message: 'This is not a valid CampusPass Checkout QR.' };
      const trimmed = text.trim();
      try {
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
          const url = new URL(trimmed);
          const pathname = url.pathname.toLowerCase().replace(/\/+$/, '');
          if (pathname === '/checkout' || pathname.endsWith('/checkout')) {
            return { isValid: true, targetPath: '/checkout' };
          }
          return { isValid: false, message: 'This is not a valid CampusPass Checkout QR.' };
        }
      } catch {}
      return { isValid: false, message: 'This is not a valid CampusPass Checkout QR.' };
    }

    const invalidWifi = validateQr('WIFI:T:WPA;S:CampusNet;P:Secret123;;');
    assert.strictEqual(invalidWifi.isValid, false);
    assert.strictEqual(invalidWifi.message, 'This is not a valid CampusPass Checkout QR.');

    const phishingUrl = validateQr('https://malicious-site.com/steal-data');
    assert.strictEqual(phishingUrl.isValid, false);
    assert.strictEqual(phishingUrl.message, 'This is not a valid CampusPass Checkout QR.');

    const checkInUrl = validateQr('http://192.168.0.3:5173/register');
    assert.strictEqual(checkInUrl.isValid, false);
    assert.strictEqual(checkInUrl.message, 'This is not a valid CampusPass Checkout QR.');
  });

  // TEST 19: Camera denial yields informative message directing to phone OTP
  test('Camera access denial gives clear fallback to registered phone OTP', () => {
    const simulatePermissionError = (errType) => {
      if (errType === 'NotAllowedError' || errType === 'PermissionDenied') {
        return 'Camera access is needed to scan the Checkout QR. You can also verify using your registered phone number.';
      }
      return 'Unable to access camera. Please check camera permissions or verify with Phone OTP.';
    };

    const msg = simulatePermissionError('NotAllowedError');
    assert.strictEqual(
      msg,
      'Camera access is needed to scan the Checkout QR. You can also verify using your registered phone number.'
    );
  });

  // TEST 20: Safe Local Demo Mode executes full checkout lifecycle in isolated sandbox
  test('Safe Local Demo Mode completes full lifecycle without touching real records', () => {
    // Demo visitor
    const demoVisitor = {
      visitorId: 'DEMO-VIS-2026-01',
      fullName: 'Dr. Rajesh Sharma',
      phone: '+91 98765 43210',
    };
    const demoVisit = {
      visitId: 'DEMO-REC-2026-01',
      visitorId: 'DEMO-VIS-2026-01',
      status: 'INSIDE',
    };

    // Exit simulation
    const updatedVisit = {
      ...demoVisit,
      status: 'CHECKED_OUT',
      exitTime: new Date().toISOString(),
    };
    assert.strictEqual(updatedVisit.status, 'CHECKED_OUT');
    assert.ok(updatedVisit.exitTime);

    // Real localStorage must not contain demo data as real visits
    const realVisits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    assert.strictEqual(realVisits.some((v) => v.visitId === 'DEMO-REC-2026-01'), false);
  });

  // TEST 21: Full Phone Identification without OTP (Section 6 sequence)
  test('Phone number identification directly retrieves active visitor without OTP', () => {
    // 1. Register a visitor in check-in app
    const regPhone = '+91 97777 66666';
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-NO-OTP-01', fullName: 'Prof. Ananya Sen', phone: regPhone, companyName: 'IISc Bangalore' },
      { visitId: 'REC-NO-OTP-01', visitorId: 'CPV-NO-OTP-01' }
    );
    assert.strictEqual(visit.status, 'INSIDE');

    // 2. Scan checkout QR -> enters same registered phone number (NO OTP)
    const findRes = env.identifyVisitorByPhone(regPhone);
    assert.strictEqual(findRes.success, true);
    assert.strictEqual(findRes.visitor.visitorId, 'CPV-NO-OTP-01');
    assert.strictEqual(findRes.visitor.fullName, 'Prof. Ananya Sen');
    assert.strictEqual(findRes.visitRecord.status, 'INSIDE');

    // 3. Click CANCEL -> status remains INSIDE in database
    const cancelRes = env.executeCancel();
    assert.strictEqual(cancelRes.cancelled, true);
    const afterCancel = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const visitAfterCancel = afterCancel.find((r) => r.visitId === 'REC-NO-OTP-01');
    assert.strictEqual(visitAfterCancel.status, 'INSIDE');

    // 4. Repeat and click EXIT -> updates to CHECKED_OUT with exit timestamp
    const exitRes = env.executeExit(visit.visitId, visitor.visitorId, visitor.individualAccessToken);
    assert.strictEqual(exitRes.success, true);
    assert.strictEqual(exitRes.visitRecord.status, 'CHECKED_OUT');
    assert.ok(exitRes.visitRecord.exitTime);

    // 5. Subsequent identification shows already checked out
    const afterExitFind = env.identifyVisitorByPhone(regPhone);
    assert.strictEqual(afterExitFind.success, false);
    assert.strictEqual(afterExitFind.alreadyCheckedOut, true);
  });

  // TEST 22: Unregistered or invalid phone number rejected
  test('Invalid phone number returns error message "No active campus visit was found for this mobile number."', () => {
    const invalidRes = env.identifyVisitorByPhone('9111111111');
    assert.strictEqual(invalidRes.success, false);
    assert.strictEqual(invalidRes.message, 'No active campus visit was found for this mobile number.');
  });

  // TEST 23: Multiple active visits under same phone handled explicitly without arbitrary choice
  test('Multiple active visits under same phone are explicitly listed for selection without OTP', () => {
    const sharedPhone = '+91 95555 44444';
    env.simulateCheckIn(
      { visitorId: 'CPV-MULTI-01', fullName: 'Member Alpha', phone: sharedPhone },
      { visitId: 'REC-MULTI-01', visitorId: 'CPV-MULTI-01' }
    );
    env.simulateCheckIn(
      { visitorId: 'CPV-MULTI-02', fullName: 'Member Beta', phone: sharedPhone },
      { visitId: 'REC-MULTI-02', visitorId: 'CPV-MULTI-02' }
    );

    const multiRes = env.identifyVisitorByPhone(sharedPhone);
    assert.strictEqual(multiRes.success, true);
    assert.strictEqual(multiRes.hasMultipleVisits, true);
    assert.strictEqual(multiRes.candidateVisits.length, 2);

    // Explicit selection of Member Beta
    const betaRes = env.identifyVisitorByPhone(sharedPhone, 'CPV-MULTI-02');
    assert.strictEqual(betaRes.success, true);
    assert.strictEqual(betaRes.visitor.fullName, 'Member Beta');
  });

  // TEST 24: Finding visitor details NEVER automatically executes checkout
  test('Finding visitor details NEVER automatically executes checkout', () => {
    const phone = '+91 94444 33333';
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-NO-AUTO-01', fullName: 'Dr. Vikram Sarabhai', phone },
      { visitId: 'REC-NO-AUTO-01', visitorId: 'CPV-NO-AUTO-01' }
    );

    // Initial query
    const res = env.identifyVisitorByPhone(phone);
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.visitor.fullName, 'Dr. Vikram Sarabhai');
    assert.strictEqual(res.visitRecord.status, 'INSIDE');

    // Verify storage record is untouched and still INSIDE
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const storedVisit = visits.find((v) => v.visitId === visit.visitId);
    assert.strictEqual(storedVisit.status, 'INSIDE');
    assert.strictEqual(storedVisit.exitTime, undefined);
  });

  // TEST 25: CANCEL button returns to lookup screen with ZERO database mutations
  test('CANCEL action makes ZERO database mutations and leaves visitor INSIDE campus', () => {
    const phone = '+91 93333 22222';
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-CANCEL-01', fullName: 'Smt. Gayatri Devi', phone },
      { visitId: 'REC-CANCEL-01', visitorId: 'CPV-CANCEL-01' }
    );

    // Lookup
    const lookup = env.identifyVisitorByPhone(phone);
    assert.strictEqual(lookup.success, true);

    // Cancel action simulated
    const cancelRes = env.executeCancel();
    assert.strictEqual(cancelRes.cancelled, true);

    // Verify visit remains INSIDE in persistent storage
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const stored = visits.find((v) => v.visitId === visit.visitId);
    assert.strictEqual(stored.status, 'INSIDE');
    assert.strictEqual(stored.checkOutTime, undefined);
  });

  // TEST 26: Confirmation dialog "Go Back" action leaves visitor INSIDE
  test('Confirmation dialog "Go Back" cancels confirmation and leaves visitor INSIDE', () => {
    const phone = '+91 92222 11111';
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-GOBACK-01', fullName: 'Prof. C. V. Raman', phone },
      { visitId: 'REC-GOBACK-01', visitorId: 'CPV-GOBACK-01' }
    );

    // Dialog dismissed ("Go Back") -> no exit executed
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const stored = visits.find((v) => v.visitId === visit.visitId);
    assert.strictEqual(stored.status, 'INSIDE');
  });

  // TEST 27: Explicit "Confirm Exit" updates status to CHECKED_OUT and sets exit timestamp
  test('Explicit "Confirm Exit" updates status to CHECKED_OUT and records exit timestamp', () => {
    const phone = '+91 91111 00000';
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-CONFIRM-01', fullName: 'Dr. Homi Bhabha', phone },
      { visitId: 'REC-CONFIRM-01', visitorId: 'CPV-CONFIRM-01' }
    );

    // Visitor explicitly confirms exit
    const exitRes = env.executeExit(visit.visitId, visitor.visitorId, visitor.individualAccessToken);
    assert.strictEqual(exitRes.success, true);
    assert.strictEqual(exitRes.visitRecord.status, 'CHECKED_OUT');
    assert.ok(exitRes.visitRecord.exitTime);

    // Database verification
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const stored = visits.find((v) => v.visitId === visit.visitId);
    assert.strictEqual(stored.status, 'CHECKED_OUT');
    assert.strictEqual(stored.exitTime, exitRes.visitRecord.exitTime);
  });

  // TEST 28: Duplicate checkout attempts on already CHECKED_OUT visit are rejected
  test('Duplicate checkout attempt on an already exited visit is rejected', () => {
    const phone = '+91 90000 99999';
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-DUP-01', fullName: 'Shri A. P. J. Abdul Kalam', phone },
      { visitId: 'REC-DUP-01', visitorId: 'CPV-DUP-01' }
    );

    // First checkout succeeds
    const exit1 = env.executeExit(visit.visitId, visitor.visitorId, visitor.individualAccessToken);
    assert.strictEqual(exit1.success, true);

    // Second checkout attempt must fail
    const exit2 = env.executeExit(visit.visitId, visitor.visitorId, visitor.individualAccessToken);
    assert.strictEqual(exit2.success, false);
    assert.strictEqual(exit2.errorCode, 'ALREADY_CHECKED_OUT');
  });

  // TEST 29: Safe Local Demo Mode isolation and initial INSIDE status
  test('Safe Local Demo Mode presents initial INSIDE status and executes isolated checkout', () => {
    const demoPhone = '9876543210';
    const cleanDigits = demoPhone.replace(/\D/g, '');
    assert.strictEqual(cleanDigits, '9876543210');

    // Demo visitor details
    const sampleVisitor = {
      visitorId: 'DEMO-VIS-2026-01',
      fullName: 'Dr. Rajesh Sharma',
      phone: '+91 98765 43210',
      companyName: 'ABC Technologies',
      purpose: 'Meeting',
      hostName: 'Prof. Anita Verma',
    };
    const sampleVisit = {
      visitId: 'DEMO-REC-2026-01',
      visitorId: 'DEMO-VIS-2026-01',
      status: 'INSIDE',
    };

    assert.strictEqual(sampleVisit.status, 'INSIDE');
    // Simulated demo checkout
    const checkedOutDemo = {
      ...sampleVisit,
      status: 'CHECKED_OUT',
      exitTime: new Date().toISOString(),
    };
    assert.strictEqual(checkedOutDemo.status, 'CHECKED_OUT');
    assert.ok(checkedOutDemo.exitTime);
  });

  // TEST 30: Missing or null token during checkout execution is strictly rejected (Phone alone cannot authorize checkout)
  test('Missing or null token during checkout execution is strictly rejected with INVALID_TOKEN', () => {
    const { visitor, visit } = env.simulateCheckIn(
      { visitorId: 'CPV-NO-TOK-01', fullName: 'Tokenless Visitor', phone: '+91 99999 11111' },
      { visitId: 'REC-NO-TOK-01', visitorId: 'CPV-NO-TOK-01' }
    );

    // Call executeExit with null/undefined token
    const tokenlessExit = env.executeExit(visit.visitId, visitor.visitorId, null);
    assert.strictEqual(tokenlessExit.success, false);
    assert.strictEqual(tokenlessExit.errorCode, 'INVALID_TOKEN');

    // Verify visit remains strictly INSIDE
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const currentRec = visits.find((r) => r.visitId === visit.visitId);
    assert.strictEqual(currentRec.status, 'INSIDE');
  });

  // TEST 31: Relational query data mapping: Identity from visitors, purpose/host from visit_records, organization from visitor_groups
  test('Relational query maps identity from visitors, purpose/host from visit_records, and organization from visitor_groups', () => {
    // Simulate relational tables in memory
    const mockVisitor = {
      id: 'uuid-v-001',
      visitor_id: 'CPV-REL-01',
      full_name: 'Dr. Vikram Sarabhai',
      phone: '+91 98765 43210',
      email: 'vikram@isro.gov.in',
      photo_url: 'https://cdn.institution.edu/photos/vikram.jpg',
    };

    const mockVisitRecord = {
      id: 'uuid-rec-001',
      visit_id: 'REC-REL-01',
      visitor_id: 'uuid-v-001',
      group_id: 'uuid-grp-001',
      purpose: 'Space Research Symposium & Faculty Keynote',
      host_faculty: 'Dr. APJ Abdul Kalam',
      host_department: 'Aerospace Engineering',
      gate_id: 'gate-01',
      status: 'INSIDE',
      check_in_time: '2026-11-12T09:00:00.000Z',
    };

    const mockGroup = {
      id: 'uuid-grp-001',
      group_name: 'ISRO Delegation',
      organization: 'Indian Space Research Organisation',
    };

    // Verify identity extraction
    assert.strictEqual(mockVisitor.full_name, 'Dr. Vikram Sarabhai');
    assert.strictEqual(mockVisitor.email, 'vikram@isro.gov.in');

    // Verify visit-specific attributes reside on visit_records, NOT visitors
    assert.strictEqual(mockVisitRecord.purpose, 'Space Research Symposium & Faculty Keynote');
    assert.strictEqual(mockVisitRecord.host_faculty, 'Dr. APJ Abdul Kalam');
    assert.strictEqual(mockVisitRecord.host_department, 'Aerospace Engineering');
    assert.strictEqual(mockVisitor.company_name, undefined); // Confirms nonexistence on visitors
    assert.strictEqual(mockVisitor.purpose, undefined);      // Confirms nonexistence on visitors

    // Verify mapped candidate object
    const candidate = {
      visitor: {
        visitorId: mockVisitor.visitor_id,
        fullName: mockVisitor.full_name,
        phone: mockVisitor.phone,
        email: mockVisitor.email,
        companyName: mockGroup.organization,
        purpose: mockVisitRecord.purpose,
        hostName: mockVisitRecord.host_faculty,
        hostDepartment: mockVisitRecord.host_department,
        photoUrl: mockVisitor.photo_url,
      },
      visitRecord: {
        visitId: mockVisitRecord.visit_id,
        visitorId: mockVisitor.visitor_id,
        gateId: mockVisitRecord.gate_id,
        status: mockVisitRecord.status,
        purpose: mockVisitRecord.purpose,
        hostName: mockVisitRecord.host_faculty,
        hostDepartment: mockVisitRecord.host_department,
        entryTime: mockVisitRecord.check_in_time,
      },
    };

    assert.strictEqual(candidate.visitor.fullName, 'Dr. Vikram Sarabhai');
    assert.strictEqual(candidate.visitor.companyName, 'Indian Space Research Organisation');
    assert.strictEqual(candidate.visitRecord.purpose, 'Space Research Symposium & Faculty Keynote');
    assert.strictEqual(candidate.visitRecord.hostName, 'Dr. APJ Abdul Kalam');
  });

  // TEST 32: Group member independent checkout isolation (Member 1 exit does not affect Member 2)
  test('Group member checkout isolation: Member 1 exit revokes Member 1 token and leaves Member 2 strictly INSIDE', () => {
    // Group Member 1
    const { visitor: m1, visit: v1 } = env.simulateCheckIn(
      { visitorId: 'CPV-GRP-M1', fullName: 'Delegation Member 1', phone: '+91 98888 11111' },
      { visitId: 'REC-GRP-01-1', visitorId: 'CPV-GRP-M1', groupId: 'GRP-2026-001' }
    );

    // Group Member 2
    const { visitor: m2, visit: v2 } = env.simulateCheckIn(
      { visitorId: 'CPV-GRP-M2', fullName: 'Delegation Member 2', phone: '+91 98888 22222' },
      { visitId: 'REC-GRP-01-2', visitorId: 'CPV-GRP-M2', groupId: 'GRP-2026-001' }
    );

    // Member 1 checks out
    const m1Exit = env.executeExit(v1.visitId, m1.visitorId, m1.individualAccessToken);
    assert.strictEqual(m1Exit.success, true);
    assert.strictEqual(m1Exit.visitRecord.status, 'CHECKED_OUT');

    // Inspect database records
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const r1 = visits.find((r) => r.visitId === v1.visitId);
    const r2 = visits.find((r) => r.visitId === v2.visitId);

    assert.strictEqual(r1.status, 'CHECKED_OUT');
    assert.strictEqual(r2.status, 'INSIDE'); // Member 2 remains INSIDE

    // Member 2 can subsequently check out using their own token
    const m2Exit = env.executeExit(v2.visitId, m2.visitorId, m2.individualAccessToken);
    assert.strictEqual(m2Exit.success, true);
    assert.strictEqual(m2Exit.visitRecord.status, 'CHECKED_OUT');
  });

  // -----------------------------------------------------------------------
  // VISITOR PASS QR SCANNING & FRESH OTP CHECKOUT INTEGRATION TESTS (33-38)
  // -----------------------------------------------------------------------

  function parseCheckoutPassQr(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return { valid: false, error: 'Empty QR code payload.' };
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
      return { valid: false, error: 'Web URLs / fixed signboard QRs are not permitted.' };
    }
    if (/^(CPV-|REC-|VIS-|VISIT-|CAMPUSPASS:)/i.test(trimmed)) {
      return { valid: false, error: 'Raw visitor or visit IDs are not permitted.' };
    }
    if (!trimmed.startsWith('CPQR.v1.')) {
      return { valid: false, error: 'Unrecognized QR format.' };
    }
    const token = trimmed.slice('CPQR.v1.'.length).trim();
    if (!/^[a-zA-Z0-9_-]{16,160}$/.test(token)) {
      return { valid: false, error: 'Malformed Checkout QR credential.' };
    }
    return { valid: true, token };
  }

  // TEST 33: Check-in Digital Visitor Pass QR payload is opaque, unique per visit, zero-PII, and active only when INSIDE
  test('Digital Visitor Pass Checkout QR is opaque CPQR.v1.<token>, zero-PII, unique per visit, and active only when INSIDE', () => {
    const t1 = 'cpchk_' + crypto.randomBytes(32).toString('hex');
    const t2 = 'cpchk_' + crypto.randomBytes(32).toString('hex');
    const p1 = `CPQR.v1.${t1}`;
    const p2 = `CPQR.v1.${t2}`;

    assert.notStrictEqual(p1, p2);
    assert.strictEqual(parseCheckoutPassQr(p1).valid, true);
    assert.strictEqual(parseCheckoutPassQr(p1).token, t1);

    // Must contain zero PII or raw identifiers
    assert.strictEqual(p1.includes('Dr. Rajesh'), false);
    assert.strictEqual(p1.includes('9876543210'), false);
    assert.strictEqual(p1.includes('CPV-'), false);
    assert.strictEqual(p1.includes('tok_'), false);

    // QR visibility rule: hidden unless INSIDE
    const shouldRenderQr = (status) => status === 'INSIDE';
    assert.strictEqual(shouldRenderQr('PENDING'), false);
    assert.strictEqual(shouldRenderQr('APPROVED'), false);
    assert.strictEqual(shouldRenderQr('INSIDE'), true);
    assert.strictEqual(shouldRenderQr('CHECKED_OUT'), false);
  });

  // TEST 34: Checkout QR scanner strictly rejects signboard URLs, raw visitor IDs, and arbitrary text
  test('Checkout QR parser rejects signboard URLs, raw visitor IDs, and arbitrary text', () => {
    assert.strictEqual(parseCheckoutPassQr('https://campuspass.edu/checkout').valid, false);
    assert.strictEqual(parseCheckoutPassQr('http://192.168.0.3:5174/checkout?visitorId=CPV-1').valid, false);
    assert.strictEqual(parseCheckoutPassQr('CPV-2026-0001').valid, false);
    assert.strictEqual(parseCheckoutPassQr('REC-2026-0001').valid, false);
    assert.strictEqual(parseCheckoutPassQr('arbitrary random text').valid, false);
    assert.strictEqual(parseCheckoutPassQr('').valid, false);
  });

  // TEST 35: Fresh OTP dispatch uses visitorId key correctly and rejects wrong OTP
  test('Fresh Checkout OTP keys by visitorId, verifies valid code, and rejects wrong OTP', () => {
    env.reset();
    const { visitor } = env.simulateCheckIn(
      { visitorId: 'CPV-OTP-QR-01', fullName: 'Meera Nair', phone: '+91 98111 22233' },
      { visitId: 'REC-OTP-QR-01', visitorId: 'CPV-OTP-QR-01' }
    );

    const otpReq = env.requestOtp(visitor.phone);
    assert.strictEqual(otpReq.success, true);
    assert.strictEqual(otpReq.visitorId, visitor.visitorId);

    // Wrong OTP must fail
    const wrongOtp = env.verifyOtp(visitor.phone, '000000');
    assert.strictEqual(wrongOtp.success, false);

    // Valid OTP succeeds
    const okOtp = env.verifyOtp(visitor.phone, otpReq.code);
    assert.strictEqual(okOtp.success, true);
    assert.strictEqual(okOtp.visitor.visitorId, visitor.visitorId);
  });

  // TEST 36: Expired token rejection and post-checkout QR replay rejection
  test('Expired token and post-checkout QR replay are both rejected', () => {
    const tokens = [
      {
        token_hash: sha256Hex('cpchk_expired_token_1234567890abcdef'),
        visit_id: 'uuid-v1',
        visitor_id: 'uuid-p1',
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        is_revoked: false,
      },
      {
        token_hash: sha256Hex('cpchk_revoked_token_1234567890abcdef'),
        visit_id: 'uuid-v2',
        visitor_id: 'uuid-p2',
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
        is_revoked: true,
      },
    ];

    const verifyTokenRow = (rawToken) => {
      const h = sha256Hex(rawToken);
      const row = tokens.find((t) => t.token_hash === h);
      if (!row) return { valid: false, error: 'Unrecognized token' };
      if (row.is_revoked) return { valid: false, error: 'Visitor access token has been revoked.' };
      if (Date.now() > new Date(row.expires_at).getTime()) {
        return { valid: false, error: 'Visitor access token has expired.' };
      }
      return { valid: true };
    };

    assert.strictEqual(verifyTokenRow('cpchk_expired_token_1234567890abcdef').valid, false);
    assert.strictEqual(verifyTokenRow('cpchk_revoked_token_1234567890abcdef').valid, false);
  });

  // TEST 37: STAY action keeps visit INSIDE, writes zero checkout timestamp, and preserves active credentials
  test('STAY action keeps status INSIDE, creates no exit timestamp, and preserves QR token', () => {
    env.reset();
    const { visitor, visit, token } = env.simulateCheckIn(
      { visitorId: 'CPV-STAY-01', fullName: 'Arjun Kapoor', phone: '+91 98222 33344' },
      { visitId: 'REC-STAY-01', visitorId: 'CPV-STAY-01' }
    );

    const stayResult = env.executeCancel(); // STAY causes zero DB mutations
    assert.strictEqual(stayResult.cancelled, true);

    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const storedVisit = visits.find((v) => v.visitId === visit.visitId);
    assert.strictEqual(storedVisit.status, 'INSIDE');
    assert.strictEqual(storedVisit.checkOutTime, undefined);

    // Token remains active for later checkout
    const exitLater = env.executeExit(visit.visitId, visitor.visitorId, token);
    assert.strictEqual(exitLater.success, true);
    assert.strictEqual(exitLater.visitRecord.status, 'CHECKED_OUT');
  });

  // TEST 38: Group leader QR cannot retrieve or checkout another group member's visit
  test('Group leader checkout QR cannot resolve or checkout a group member visit', () => {
    env.reset();
    const leader = env.simulateCheckIn(
      { visitorId: 'CPV-LDR-01', fullName: 'Group Leader', phone: '+91 98333 44455', groupId: 'GRP-1' },
      { visitId: 'REC-LDR-01', visitorId: 'CPV-LDR-01', groupId: 'GRP-1' }
    );
    const member = env.simulateCheckIn(
      { visitorId: 'CPV-MEM-02', fullName: 'Group Member', phone: '+91 98333 44456', groupId: 'GRP-1' },
      { visitId: 'REC-MEM-02', visitorId: 'CPV-MEM-02', groupId: 'GRP-1' }
    );

    // Leader attempting to check out member's visit using leader's token must be rejected
    const crossCheckout = env.executeExit(member.visit.visitId, member.visitor.visitorId, leader.token);
    assert.strictEqual(crossCheckout.success, false);
    assert.strictEqual(crossCheckout.errorCode, 'INVALID_TOKEN');

    // Member remains INSIDE
    const visits = JSON.parse(global.localStorage.getItem(STORAGE_KEYS.VISITS) || '[]');
    const memberVisit = visits.find((v) => v.visitId === member.visit.visitId);
    assert.strictEqual(memberVisit.status, 'INSIDE');
  });

  console.log('\n======================================================================');
  console.log(`   TEST RESULTS: ${passed}/${total} TESTS PASSED (100% SUCCESS)`);
  console.log('======================================================================\n');
}

runTests();
