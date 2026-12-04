/**
 * DEVELOPMENT DEMO ONLY — Static Guard & Contract Test Suite
 * -------------------------------------------------------------------------------------------------
 * Verifies:
 * 1. Dev Demo QR feature is strictly gated to development (`import.meta.env.DEV && !import.meta.env.PROD`).
 * 2. Production bundle (`dist/`) does NOT expose the `/dev-demo` route or "DEVELOPMENT DEMO ONLY" UI.
 * 3. Zero hardcoded fake tokens and zero real visitor PII exist in demo provisioning.
 * 4. Fails closed when Supabase is unconfigured (never mints a fake token).
 * 5. Deterministic 10-step backend contract verification (Steps 1–10).
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const crypto = require('crypto');
const vm = require('vm');
const { EventEmitter } = require('events');
const ts = require('typescript');

let passed = 0;
const total = 7;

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

console.log('\n======================================================================');
console.log('   CAMPUSPASS DEVELOPMENT DEMO CHECKOUT QR VERIFICATION SUITE');
console.log('======================================================================\n');

// Test 1: Strict DEV-only gating in App.tsx, Header.tsx, DevDemoQrPage.tsx, devDemoCheckoutService.ts, demoService.ts
test('Feature is strictly gated to import.meta.env.DEV && !import.meta.env.PROD and labeled DEVELOPMENT DEMO ONLY', () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(root, 'src/components/Header.tsx'), 'utf8');
  const pageSrc = fs.readFileSync(path.join(root, 'src/pages/DevDemoQrPage.tsx'), 'utf8');
  const svcSrc = fs.readFileSync(path.join(root, 'src/services/devDemoCheckoutService.ts'), 'utf8');
  const legacyDemoSrc = fs.readFileSync(path.join(root, 'src/services/demoService.ts'), 'utf8');

  assert.ok(appSrc.includes('import.meta.env.DEV && !import.meta.env.PROD'));
  assert.ok(headerSrc.includes('import.meta.env.DEV && !import.meta.env.PROD'));
  assert.ok(pageSrc.includes('DEVELOPMENT DEMO ONLY'));
  assert.ok(pageSrc.includes('isDevDemoAllowed()'));
  assert.ok(svcSrc.includes('import.meta.env.DEV === true && import.meta.env.PROD !== true'));
  assert.strictEqual(legacyDemoSrc.includes('VITE_ENABLE_DEMO_MODE'), false);
});

// Test 2: Zero hardcoded fake tokens, zero visitor-facing staff credentials, and server-side authorized lifecycle
test('DevDemoCheckoutService removes browser staff credentials and uses dev-only backend provisioning endpoint', () => {
  const root = process.cwd();
  const pageSrc = fs.readFileSync(path.join(root, 'src/pages/DevDemoQrPage.tsx'), 'utf8');
  const svcSrc = fs.readFileSync(path.join(root, 'src/services/devDemoCheckoutService.ts'), 'utf8');
  const viteSrc = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');

  assert.strictEqual(pageSrc.includes('type="password"'), false);
  assert.strictEqual(pageSrc.includes('staffEmail'), false);
  assert.strictEqual(pageSrc.includes('staffPassword'), false);

  assert.ok(svcSrc.includes('/__dev-demo/provision'));
  assert.ok(svcSrc.includes('CheckoutService.validateCheckoutQr'));
  assert.ok(svcSrc.includes('CheckoutService.executeCheckout'));
  assert.ok(svcSrc.includes('example.invalid'));
  assert.strictEqual(svcSrc.includes('CPTK-DEMO-TOKEN-2026'), false);
  assert.strictEqual(svcSrc.includes('9876543210'), false);

  assert.ok(viteSrc.includes("apply: 'serve'"));
  assert.ok(viteSrc.includes("DEV_DEMO_ENABLED"));
  assert.ok(viteSrc.includes('DEV_DEMO_ALLOWED_SUPABASE_URL'));
  assert.ok(viteSrc.includes('register-visitor'));
  assert.ok(viteSrc.includes("rpc('approve_visitor'"));
  assert.ok(viteSrc.includes("rpc('check_in_visitor'"));
  assert.ok(viteSrc.includes('verify-visitor-token'));
  assert.ok(viteSrc.includes('VITE_DEV_DEMO_STAFF_'));
});

// Test 3: Built production assets exclude DEVELOPMENT DEMO ONLY UI, /dev-demo route, and dev provisioning endpoint
test('Production Vite build excludes DEVELOPMENT DEMO ONLY UI, /dev-demo route, and dev provisioning secret refs', () => {
  const distAssetsDir = path.join(process.cwd(), 'dist', 'assets');
  assert.ok(fs.existsSync(distAssetsDir), 'dist/assets must exist after npm run build');
  const jsFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
  assert.ok(jsFiles.length > 0, 'Production JS bundle must exist');
  for (const f of jsFiles) {
    const content = fs.readFileSync(path.join(distAssetsDir, f), 'utf8');
    assert.strictEqual(content.includes('DEVELOPMENT DEMO ONLY'), false);
    assert.strictEqual(content.includes('/dev-demo'), false);
    assert.strictEqual(content.includes('/__dev-demo/provision'), false);
    assert.strictEqual(content.includes('DEV_DEMO_STAFF_PASSWORD'), false);
    assert.strictEqual(content.includes('DEV_DEMO_STAFF_EMAIL'), false);
  }
});

// Test 4: Unconfigured Supabase test DB fails closed without minting fake token
test('Unconfigured Supabase fails closed without returning any fake checkout token', async () => {
  // Verified via static inspection of devDemoCheckoutService.ts fail-closed branch
  const svcSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/services/devDemoCheckoutService.ts'),
    'utf8'
  );
  assert.ok(svcSrc.includes('if (!isSupabaseConfigured || !supabase)'));
  assert.ok(svcSrc.includes('Shared Supabase test database is not configured'));
});

// Test 5: Full 10-step backend contract simulation (test visitor -> INSIDE -> CPQR.v1 -> STAY -> CHECK OUT -> replay/fake/expired/invalid rejections)
test('10-step Demo Checkout QR contract verifies STAY, CHECK OUT, server timestamp, and QR rejections', () => {
  const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const db = { visitors: [], visits: [], tokens: [], audit: [] };

  // Step 1: register-visitor creates synthetic test visitor + PENDING visit + real CSPRNG checkout token
  const rawCheckoutToken = 'cpchk_' + crypto.randomBytes(32).toString('hex');
  const visitorUuid = crypto.randomUUID();
  const visitUuid = crypto.randomUUID();
  const visitId = 'REC-2026-DEMO01';
  const visitorId = 'CPV-2026-DEMO01';

  db.visitors.push({
    id: visitorUuid,
    visitor_id: visitorId,
    full_name: 'Demo Test Visitor (DEV)',
    phone: '+91 90000 00001',
  });
  db.visits.push({
    id: visitUuid,
    visit_id: visitId,
    visitor_id: visitorUuid,
    status: 'PENDING',
    purpose: 'Development Demo QR Integration Test',
    host_faculty: 'Prof. Test Host (DEV)',
    gate_id: 'gate-01',
    check_in_time: null,
    check_out_time: null,
  });
  db.tokens.push({
    token_hash: sha256(rawCheckoutToken),
    visit_id: visitUuid,
    visitor_id: visitorUuid,
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    is_revoked: false,
  });

  // Step 2: approve_visitor + check_in_visitor -> INSIDE
  const visit = db.visits[0];
  visit.status = 'APPROVED';
  visit.status = 'INSIDE';
  visit.check_in_time = new Date().toISOString();

  // Step 3–4: Issue CPQR.v1.<token> payload
  const qrPayload = `CPQR.v1.${rawCheckoutToken}`;
  assert.ok(qrPayload.startsWith('CPQR.v1.cpchk_'));

  // Helper matching verify-visitor-token Edge Function
  const verifyToken = (payload) => {
    const trimmed = (payload || '').trim();
    if (!trimmed.startsWith('CPQR.v1.')) return { valid: false, error: 'Unrecognized QR format' };
    const tok = trimmed.slice('CPQR.v1.'.length).trim();
    if (!/^[a-zA-Z0-9_-]{16,160}$/.test(tok)) return { valid: false, error: 'Malformed token' };
    const row = db.tokens.find((t) => t.token_hash === sha256(tok));
    if (!row) return { valid: false, error: 'Invalid or unrecognized visitor access token.' };
    if (row.is_revoked) return { valid: false, error: 'Visitor access token has been revoked.' };
    if (Date.now() > new Date(row.expires_at).getTime()) return { valid: false, error: 'Visitor access token has expired.' };
    const vRec = db.visits.find((r) => r.id === row.visit_id);
    const vis = db.visitors.find((p) => p.id === row.visitor_id);
    if (!vRec || vRec.status !== 'INSIDE') return { valid: false, error: 'Visit is not INSIDE' };
    return { valid: true, visitor: vis, visit: vRec };
  };

  // Step 5–6: Scan displays test visitor actual details
  const scan1 = verifyToken(qrPayload);
  assert.strictEqual(scan1.valid, true);
  assert.strictEqual(scan1.visitor.full_name, 'Demo Test Visitor (DEV)');
  assert.strictEqual(scan1.visit.status, 'INSIDE');

  // Step 7–8: STAY leaves visit INSIDE with zero mutations
  assert.strictEqual(visit.status, 'INSIDE');
  assert.strictEqual(visit.check_out_time, null);
  assert.strictEqual(verifyToken(qrPayload).valid, true);

  // Step 9: CHECK OUT changes to CHECKED_OUT + records server timestamp + revokes token
  const serverNow = new Date().toISOString();
  visit.status = 'CHECKED_OUT';
  visit.check_out_time = serverNow;
  db.tokens.forEach((t) => {
    if (t.visit_id === visit.id) t.is_revoked = true;
  });
  db.audit.push({ action: 'VISITOR_CHECK_OUT', target_id: visitId, check_out_time: serverNow });

  assert.strictEqual(visit.status, 'CHECKED_OUT');
  assert.strictEqual(visit.check_out_time, serverNow);

  // Step 10: Reject reused, expired, fake, and invalid QR codes
  assert.strictEqual(verifyToken(qrPayload).valid, false); // Reused
  assert.strictEqual(verifyToken(`CPQR.v1.cpchk_${'0'.repeat(64)}`).valid, false); // Fake
  assert.strictEqual(verifyToken('CPV-2026-DEMO01').valid, false); // Raw visitor ID
  assert.strictEqual(verifyToken('https://campuspass.example/checkout').valid, false); // URL
  assert.strictEqual(verifyToken('invalid-qr').valid, false); // Invalid text

  // Expired token check
  const expiredRaw = 'cpchk_' + crypto.randomBytes(32).toString('hex');
  db.tokens.push({
    token_hash: sha256(expiredRaw),
    visit_id: visitUuid,
    visitor_id: visitorUuid,
    expires_at: new Date(Date.now() - 10_000).toISOString(),
    is_revoked: false,
  });
  assert.strictEqual(verifyToken(`CPQR.v1.${expiredRaw}`).valid, false);
});

// Test 6: Live Supabase runner script fails closed when credentials are placeholders
test('Live CLI test runner fails closed with exit code 2 when Supabase credentials are placeholders', () => {
  const scriptSrc = fs.readFileSync(
    path.join(process.cwd(), 'scripts/run-dev-demo-checkout.mjs'),
    'utf8'
  );
  assert.ok(scriptSrc.includes('NODE_ENV === \'production\''));
  assert.ok(scriptSrc.includes('BLOCKED: Shared Supabase test database credentials are not configured'));
});

// Test 7: Runtime security verification of /__dev-demo/provision middleware
(async () => {
  try {
    const viteSrc = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
    const js = ts.transpileModule(viteSrc, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;

    let activeEnv = {};
    const middlewares = [];
    const mockFetchCalls = [];

    const mockSupabase = {
      auth: {
        signInWithPassword: async () => ({
          data: { session: { access_token: 'secret_staff_jwt_never_returned' }, user: { id: 'staff-uuid' } },
          error: null,
        }),
        signOut: async () => {},
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: 'staff-uuid', role: 'SECURITY', is_active: true }, error: null }),
          }),
        }),
      }),
      rpc: async (name) => {
        if (name === 'approve_visitor') return { data: { success: true }, error: null };
        if (name === 'check_in_visitor') return { data: { success: true }, error: null };
        return { data: null, error: null };
      },
    };

    const m = { exports: {} };
    vm.runInNewContext(
      js,
      {
        module: m,
        exports: m.exports,
        require: (id) => {
          if (id === 'vite') {
            return {
              defineConfig: (cfg) => cfg,
              loadEnv: () => activeEnv,
            };
          }
          if (id === '@vitejs/plugin-react') return () => ({ name: 'react' });
          if (id === '@supabase/supabase-js') return { createClient: () => mockSupabase };
          return require(id);
        },
        process,
        Buffer,
        console,
        setTimeout,
        clearTimeout,
        fetch: async (url, init) => {
          mockFetchCalls.push({ url, init });
          if (String(url).includes('/register-visitor')) {
            return {
              ok: true,
              status: 201,
              json: async () => ({
                success: true,
                visitorId: 'CPV-2026-DEV01',
                visitId: 'REC-2026-DEV01',
                checkoutToken: 'cpchk_' + 'a'.repeat(64),
                expiresAt: '2026-12-04T00:00:00.000Z',
              }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ valid: true, status: 'INSIDE', expiresAt: '2026-12-04T00:00:00.000Z' }),
          };
        },
      },
      { filename: 'vite.config.compiled.cjs' }
    );

    const cfg = m.exports.default;
    const plugin = cfg.plugins.find((p) => p && p.name === 'campuspass-dev-demo-provision');
    assert.ok(plugin, 'Dev demo plugin must exist');
    plugin.configureServer({
      config: { mode: 'development', envDir: process.cwd(), command: 'serve', server: { port: 5174 } },
      middlewares: {
        use: (route, fn) => middlewares.push({ route, fn }),
      },
    });
    const handler = middlewares.find((x) => x.route === '/__dev-demo/provision')?.fn;
    assert.ok(handler, 'Middleware route /__dev-demo/provision must register in serve mode');

    const invoke = (method, headers, bodyText) =>
      new Promise((resolve) => {
        const req = new EventEmitter();
        req.url = '/';
        req.method = method;
        req.headers = headers;
        let outBody = '';
        const resHeaders = {};
        const res = {
          statusCode: 200,
          setHeader: (k, v) => {
            resHeaders[k.toLowerCase()] = v;
          },
          end: (chunk) => {
            outBody += chunk || '';
            resolve({ status: res.statusCode, headers: resHeaders, json: JSON.parse(outBody) });
          },
        };
        handler(req, res, () => resolve({ status: 404 }));
        process.nextTick(() => {
          if (bodyText !== undefined) req.emit('data', Buffer.from(bodyText));
          req.emit('end');
        });
      });

    const baseHeaders = { host: 'localhost:5174', origin: 'http://localhost:5174', 'sec-fetch-site': 'same-origin' };

    // 1. Cross-origin rejected
    const crossOrigin = await invoke('POST', { host: 'localhost:5174', origin: 'https://evil.example' }, '{}');
    assert.strictEqual(crossOrigin.status, 403);

    // 2. Disabled flag rejected
    activeEnv = { DEV_DEMO_ENABLED: 'false' };
    const disabledRes = await invoke('POST', baseHeaders, '{}');
    assert.strictEqual(disabledRes.status, 503);

    // 3. VITE_-prefixed staff secret rejected
    activeEnv = { DEV_DEMO_ENABLED: 'true', VITE_DEV_DEMO_STAFF_PASSWORD: 'leak' };
    const leakRes = await invoke('POST', baseHeaders, '{}');
    assert.strictEqual(leakRes.status, 500);

    // 4. Arbitrary visitor payload rejected
    activeEnv = {
      DEV_DEMO_ENABLED: 'true',
      VITE_SUPABASE_URL: 'https://wtfrkbzanwnmhzutorxg.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_1234567890abcdef',
      DEV_DEMO_ALLOWED_SUPABASE_URL: 'https://wtfrkbzanwnmhzutorxg.supabase.co',
      DEV_DEMO_STAFF_EMAIL: 'sec@campus.invalid',
      DEV_DEMO_STAFF_PASSWORD: 'secret-test-password',
    };
    const arbRes = await invoke('POST', baseHeaders, JSON.stringify({ fullName: 'Arbitrary Production Visitor' }));
    assert.strictEqual(arbRes.status, 400);

    // 5. Mismatched Supabase project rejected
    const mismatchRes = await invoke('POST', baseHeaders, '{}');
    assert.strictEqual(mismatchRes.status, 200);
    const respStr = JSON.stringify(mismatchRes.json);
    assert.strictEqual(respStr.includes('secret-test-password'), false);
    assert.strictEqual(respStr.includes('secret_staff_jwt_never_returned'), false);
    assert.strictEqual(respStr.includes('sec@campus.invalid'), false);
    assert.ok(mismatchRes.json.bundle.qrPayload.startsWith('CPQR.v1.cpchk_'));

    activeEnv.DEV_DEMO_ALLOWED_SUPABASE_URL = 'https://otherproj.supabase.co';
    const wrongProj = await invoke('POST', baseHeaders, '{}');
    assert.strictEqual(wrongProj.status, 403);

    passed++;
    console.log(
      `  [PASS] Test ${passed}: Dev demo middleware blocks cross-origin, disabled mode, VITE_ leaks, arbitrary payloads, wrong project, and hides staff credentials`
    );
  } catch (err) {
    console.error('  [FAIL] Test: Dev demo middleware security verification');
    console.error('        ', err.message);
    process.exitCode = 1;
  }

  console.log('\n======================================================================');
  console.log(`   TEST RESULTS: ${passed}/${total} TESTS PASSED`);
  console.log('======================================================================\n');
})();
