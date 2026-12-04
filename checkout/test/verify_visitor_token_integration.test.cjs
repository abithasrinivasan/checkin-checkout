/**
 * Staff-Authorized `verify-visitor-token` Integration & Security Tests
 * Compiles src/services/supabase.ts, src/utils/qrUrlService.ts, and src/services/checkoutService.ts
 * and verifies real runtime behavior under mocked Supabase sessions and Edge Function responses.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const crypto = require('crypto');
const ts = require('typescript');

function compileTsModule(relPath, customRequire, envOverrides, globals) {
  const fullPath = path.join(process.cwd(), relPath);
  const rawTs = fs.readFileSync(fullPath, 'utf8');
  const rewritten = rawTs.replace(/import\.meta\.env/g, '__TEST_IMPORT_META_ENV__');
  const transpiled = ts.transpileModule(rewritten, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const moduleObj = { exports: {} };
  const sandbox = {
    module: moduleObj,
    exports: moduleObj.exports,
    require: customRequire,
    __TEST_IMPORT_META_ENV__: envOverrides || {},
    console: { info: () => {}, warn: () => {}, error: () => {} },
    Buffer,
    URL,
    TextDecoder,
    TextEncoder,
    crypto: crypto.webcrypto,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    AbortController,
    setTimeout,
    clearTimeout,
    ...globals,
  };
  vm.runInNewContext(transpiled, sandbox, { filename: path.basename(relPath) });
  return moduleObj.exports;
}

function createHarness(options) {
  const fetchCalls = [];
  const rpcCalls = [];
  let currentSession = options.session || null;
  let currentProfile = options.profile || null;
  const tokenRows = options.tokenRows || [];
  const visitorRow = options.visitorRow !== undefined ? options.visitorRow : null;
  const rpcResponse = options.rpcResponse || {
    data: { success: true, status: 'CHECKED_OUT', check_out_time: '2026-12-03T12:00:00.000Z' },
    error: null,
  };

  const mockSupabaseClient = {
    auth: {
      getSession: async () => ({ data: { session: currentSession }, error: null }),
      refreshSession: async () => ({ data: { session: currentSession }, error: null }),
      signInWithPassword: async () => ({ error: null }),
      signOut: async () => {
        currentSession = null;
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    from: (table) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            if (table === 'profiles') return { data: currentProfile, error: null };
            if (table === 'visitors') return { data: visitorRow, error: null };
            return { data: null, error: null };
          },
          limit: async () => {
            if (table === 'visitor_access_tokens') return { data: tokenRows, error: null };
            return { data: [], error: null };
          },
        }),
        limit: async () => ({ error: null }),
      }),
    }),
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      return rpcResponse;
    },
  };

  const mockFetch = async (url, init) => {
    fetchCalls.push({ url, init });
    if (options.fetchHandler) {
      return options.fetchHandler(url, init);
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        valid: true,
        visitor: {
          visitorId: 'CPV-2026-TEST01',
          fullName: 'Sensitive Name Should Not Leak',
          phone: '+91 98765 00001',
          photoUrl: 'https://example.invalid/photo.jpg',
        },
        visit: {
          visitId: 'REC-2026-TEST01',
          status: 'INSIDE',
          purpose: 'Sensitive Purpose Should Not Leak',
          hostFaculty: 'Prof. Secret Host',
        },
        expiresAt: '2026-12-02T14:00:00.000Z',
      }),
    };
  };

  const env = {
    VITE_SUPABASE_URL: 'https://wtfrkbzanwnmhzutorxg.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'sb_publishable_TestKey1234567890abcdef',
  };

  const supabaseMod = compileTsModule(
    'src/services/supabase.ts',
    (id) => {
      if (id === '@supabase/supabase-js') {
        return { createClient: () => mockSupabaseClient };
      }
      return require(id);
    },
    env,
    { fetch: mockFetch }
  );

  const qrUrlMod = compileTsModule('src/utils/qrUrlService.ts', require, env, {});
  const checkoutMod = compileTsModule(
    'src/services/checkoutService.ts',
    (id) => {
      if (id === './supabase') return supabaseMod;
      if (id === '../utils/qrUrlService') return qrUrlMod;
      if (id === './storageService') return { StorageService: {} };
      if (id === './smsService') return { SmsService: {} };
      if (id === '../utils/credentialService') {
        return {
          getActiveCheckoutSession: () => null,
          saveActiveCheckoutSession: () => {},
          clearActiveCheckoutSession: () => {},
        };
      }
      return require(id);
    },
    env,
    { fetch: mockFetch }
  );

  return { supabaseMod, checkoutMod, fetchCalls, rpcCalls };
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] Test ${passed}: ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    process.exitCode = 1;
  }
}

(async () => {
  console.log('\n======================================================================');
  console.log('   CAMPUSPASS VERIFY-VISITOR-TOKEN STAFF AUTH & PII SECURITY SUITE');
  console.log('======================================================================\n');

  await test('Rejects QR verification when staff user is not signed in (no anon Bearer fallback)', async () => {
    const { checkoutMod, fetchCalls } = createHarness({ session: null, profile: null });
    const res = await checkoutMod.CheckoutService.validateCheckoutQr('CPQR.v1.cpchk_0123456789abcdef0123456789abcdef');
    assert.strictEqual(res.valid, false);
    assert.strictEqual(fetchCalls.length, 0);
    assert.ok(res.message.toLowerCase().includes('staff authentication required'));
  });

  await test('Rejects non-staff VISITOR role before calling verify-visitor-token', async () => {
    const { checkoutMod, fetchCalls } = createHarness({
      session: { access_token: 'jwt_visitor_123', user: { id: 'u1' } },
      profile: { id: 'u1', role: 'VISITOR', is_active: true, full_name: 'Visitor' },
    });
    const res = await checkoutMod.CheckoutService.validateCheckoutQr('CPQR.v1.cpchk_0123456789abcdef0123456789abcdef');
    assert.strictEqual(res.valid, false);
    assert.strictEqual(fetchCalls.length, 0);
    assert.ok(res.message.toLowerCase().includes('access denied'));
  });

  await test('Sends staff session JWT in Authorization Bearer header and hides pre-OTP PII', async () => {
    const { checkoutMod, fetchCalls } = createHarness({
      session: { access_token: 'staff_jwt_abc_999', user: { id: 'staff-1', email: 'sec@campus.edu' } },
      profile: { id: 'staff-1', role: 'SECURITY', is_active: true, full_name: 'Officer A' },
    });
    const token = 'cpchk_0123456789abcdef0123456789abcdef';
    const res = await checkoutMod.CheckoutService.validateCheckoutQr(`CPQR.v1.${token}`);

    assert.strictEqual(res.valid, true);
    assert.strictEqual(res.visitStatus, 'INSIDE');
    assert.strictEqual(fetchCalls.length, 1);
    assert.strictEqual(
      fetchCalls[0].url,
      'https://wtfrkbzanwnmhzutorxg.supabase.co/functions/v1/verify-visitor-token'
    );
    assert.strictEqual(fetchCalls[0].init.headers.Authorization, 'Bearer staff_jwt_abc_999');
    assert.strictEqual(JSON.parse(fetchCalls[0].init.body).token, token);

    // Ensure NO visitor personal details are present on verification result before OTP
    assert.strictEqual('visitor' in res, false);
    assert.strictEqual('visitRecord' in res, false);
    assert.strictEqual('maskedPhone' in res, false);
    const serialized = JSON.stringify(res);
    assert.strictEqual(serialized.includes('Sensitive Name Should Not Leak'), false);
    assert.strictEqual(serialized.includes('98765'), false);
    assert.strictEqual(serialized.includes('Sensitive Purpose Should Not Leak'), false);
  });

  await test('Rejects unauthorized staff roles (VISITOR or STAFF) on EXIT without calling visitor_checkout RPC', async () => {
    const sampleVisitor = { visitorId: 'CPV-1', fullName: 'Test Visitor', phone: '+91 90000 00001', purpose: 'Meeting', hostName: 'Dr. Host' };
    const sampleVisit = { visitId: 'REC-1', visitorId: 'CPV-1', entryStatus: 'approved_inside', exitStatus: 'active', status: 'INSIDE', purpose: 'Meeting', hostName: 'Dr. Host' };

    const visitorHarness = createHarness({
      session: { access_token: 'jwt_visitor_1', user: { id: 'u-vis' } },
      profile: { id: 'u-vis', role: 'VISITOR', is_active: true },
    });
    const resVisitor = await visitorHarness.checkoutMod.CheckoutService.executeCheckout({
      visitor: sampleVisitor,
      visitRecord: sampleVisit,
      token: 'cpchk_0123456789abcdef0123456789abcdef',
    });
    assert.strictEqual(resVisitor.success, false);
    assert.strictEqual(resVisitor.errorCode, 'PERMISSION_DENIED');
    assert.strictEqual(visitorHarness.rpcCalls.length, 0);

    const staffRoleHarness = createHarness({
      session: { access_token: 'jwt_staff_1', user: { id: 'u-staff' } },
      profile: { id: 'u-staff', role: 'STAFF', is_active: true },
    });
    const resStaff = await staffRoleHarness.checkoutMod.CheckoutService.executeCheckout({
      visitor: sampleVisitor,
      visitRecord: sampleVisit,
      token: 'cpchk_0123456789abcdef0123456789abcdef',
    });
    assert.strictEqual(resStaff.success, false);
    assert.strictEqual(resStaff.errorCode, 'PERMISSION_DENIED');
    assert.strictEqual(staffRoleHarness.rpcCalls.length, 0);
  });

  await test('Authorized SECURITY/ADMIN executes EXIT via visitor_checkout RPC without OTP and handles CHECKED_OUT safely', async () => {
    const { checkoutMod, rpcCalls } = createHarness({
      session: { access_token: 'staff_jwt_abc_999', user: { id: 'staff-1' } },
      profile: { id: 'staff-1', role: 'SECURITY', is_active: true },
    });
    const visitor = { visitorId: 'CPV-1', fullName: 'Demo Test Visitor', phone: '+91 90000 00001', purpose: 'Demo Test', hostName: 'Dr. Host' };
    const insideVisit = { visitId: 'REC-1', visitorId: 'CPV-1', gateId: 'gate-01', entryStatus: 'approved_inside', exitStatus: 'active', status: 'INSIDE', purpose: 'Demo Test', hostName: 'Dr. Host' };

    const exitRes = await checkoutMod.CheckoutService.executeCheckout({
      visitor,
      visitRecord: insideVisit,
      token: 'CPQR.v1.cpchk_0123456789abcdef0123456789abcdef',
      gateId: 'gate-01',
    });
    assert.strictEqual(exitRes.success, true);
    assert.strictEqual(exitRes.visitRecord.status, 'CHECKED_OUT');
    assert.strictEqual(rpcCalls.length, 1);
    assert.strictEqual(rpcCalls[0].name, 'visitor_checkout');
    assert.strictEqual(rpcCalls[0].args.p_visit_id, 'REC-1');
    assert.strictEqual(rpcCalls[0].args.p_staff_user_id, 'staff-1');
    assert.strictEqual(rpcCalls[0].args.p_grant_id, null);

    // Duplicate EXIT attempt against CHECKED_OUT record is blocked before calling RPC
    const dupRes = await checkoutMod.CheckoutService.executeCheckout({
      visitor,
      visitRecord: exitRes.visitRecord,
      token: 'CPQR.v1.cpchk_0123456789abcdef0123456789abcdef',
    });
    assert.strictEqual(dupRes.success, false);
    assert.strictEqual(dupRes.alreadyCheckedOut, true);
    assert.strictEqual(dupRes.errorCode, 'ALREADY_CHECKED_OUT');
    assert.strictEqual(rpcCalls.length, 1);

    // Backend returning CHECKED_OUT is mapped safely as alreadyCheckedOut
    const backendDupHarness = createHarness({
      session: { access_token: 'admin_jwt_999', user: { id: 'admin-1' } },
      profile: { id: 'admin-1', role: 'ADMIN', is_active: true },
      rpcResponse: { data: { success: false, status: 'CHECKED_OUT', message: 'Visitor has already checked out.' }, error: null },
    });
    const backendDupRes = await backendDupHarness.checkoutMod.CheckoutService.executeCheckout({
      visitor,
      visitRecord: insideVisit,
      token: 'cpchk_0123456789abcdef0123456789abcdef',
    });
    assert.strictEqual(backendDupRes.success, false);
    assert.strictEqual(backendDupRes.alreadyCheckedOut, true);
    assert.strictEqual(backendDupRes.errorCode, 'ALREADY_CHECKED_OUT');
  });

  await test('Resolves verified visitor details strictly from unique token match and handles RLS phone restriction', async () => {
    const token = 'cpchk_0123456789abcdef0123456789abcdef';
    const validRow = {
      id: 'tok-uuid-1',
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      is_revoked: false,
      visit_id: 'visit-uuid-1',
      visitor_id: 'visitor-uuid-1',
      visit_records: {
        id: 'visit-uuid-1',
        visit_id: 'REC-2026-0001',
        visitor_id: 'visitor-uuid-1',
        purpose: 'Campus Tour',
        host_faculty: 'Prof. Host',
        host_department: 'CSE',
        gate_id: 'gate-01',
        status: 'INSIDE',
        check_in_time: '2026-12-03T06:00:00.000Z',
        created_at: '2026-12-03T05:50:00.000Z',
      },
    };

    const h1 = createHarness({
      session: { access_token: 'sec_jwt', user: { id: 'sec-1' } },
      profile: { id: 'sec-1', role: 'SECURITY', is_active: true },
      tokenRows: [validRow],
      visitorRow: { visitor_id: 'CPV-2026-0001', full_name: 'Demo Test Visitor (DEV)', phone: '+91 90000 00001' },
    });
    const resOk = await h1.checkoutMod.CheckoutService.resolveVerifiedVisitorDetails(`CPQR.v1.${token}`);
    assert.strictEqual(resOk.success, true);
    assert.strictEqual(resOk.visitor.fullName, 'Demo Test Visitor (DEV)');
    assert.strictEqual(resOk.phonePermitted, true);
    assert.strictEqual(resOk.visitRecord.status, 'INSIDE');

    // Ambiguous (>1) token match is rejected
    const hAmbiguous = createHarness({
      session: { access_token: 'sec_jwt', user: { id: 'sec-1' } },
      profile: { id: 'sec-1', role: 'SECURITY', is_active: true },
      tokenRows: [validRow, { ...validRow, id: 'tok-uuid-2' }],
    });
    const resAmb = await hAmbiguous.checkoutMod.CheckoutService.resolveVerifiedVisitorDetails(`CPQR.v1.${token}`);
    assert.strictEqual(resAmb.success, false);
    assert.strictEqual(resAmb.errorCode, 'AMBIGUOUS_MATCH');

    // Phone withheld when RLS blocks visitors table
    const hRestricted = createHarness({
      session: { access_token: 'sec_jwt', user: { id: 'sec-1' } },
      profile: { id: 'sec-1', role: 'SECURITY', is_active: true },
      tokenRows: [validRow],
      visitorRow: null,
    });
    const resRestr = await hRestricted.checkoutMod.CheckoutService.resolveVerifiedVisitorDetails(`CPQR.v1.${token}`);
    assert.strictEqual(resRestr.success, true);
    assert.strictEqual(resRestr.phonePermitted, false);
    assert.strictEqual(resRestr.visitor.phone, '');
  });

  await test('CheckoutLandingPage shows visitor details + EXIT/STAY IN with zero DB mutations on STAY IN and zero OTP UI', () => {
    const landingSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'pages', 'CheckoutLandingPage.tsx'),
      'utf8'
    );
    const scannerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src', 'components', 'PassQrScanner.tsx'),
      'utf8'
    );
    assert.strictEqual(landingSrc.includes('SmsService'), false);
    assert.strictEqual(landingSrc.includes('OtpRecoveryModal'), false);
    assert.strictEqual(landingSrc.includes('Locked Until OTP'), false);
    assert.ok(landingSrc.includes('CheckoutService.validateCheckoutQr'));
    assert.ok(landingSrc.includes('CheckoutService.resolveVerifiedVisitorDetails'));
    assert.ok(landingSrc.includes('CheckoutService.executeCheckout'));
    assert.ok(landingSrc.includes('You are still checked in.'));
    assert.ok(landingSrc.includes('STAY IN'));
    assert.ok(landingSrc.includes('EXIT'));
    assert.ok(landingSrc.includes('verifiedQrPayloadRef'));
    // STAY IN handler performs zero database or network calls
    const stayBlockMatch = landingSrc.match(/const handleStayIn[\s\S]*?\}, \[isExecutingExit\]\);/);
    assert.ok(stayBlockMatch, 'handleStayIn callback must exist');
    assert.strictEqual(stayBlockMatch[0].includes('executeCheckout'), false);
    assert.strictEqual(stayBlockMatch[0].includes('supabase'), false);
    assert.strictEqual(stayBlockMatch[0].includes('.rpc('), false);
    assert.strictEqual(scannerSrc.includes('isAuthorizedStaff'), false);
    assert.ok(scannerSrc.includes('navigator.mediaDevices.getUserMedia'));
  });

  console.log(`\n   PASSED: ${passed}/7 TESTS\n`);
})();
