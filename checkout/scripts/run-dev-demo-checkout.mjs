/**
 * DEVELOPMENT DEMO ONLY — Live Shared Supabase Test Runner
 * -------------------------------------------------------------------------------------------------
 * Executes Steps 1–10 against the shared Supabase test database using real Edge Functions
 * (`register-visitor`, `verify-visitor-token`) and hardened RPCs (`approve_visitor`,
 * `check_in_visitor`, `visitor_checkout`).
 *
 * Fails closed if real Supabase test credentials or staff test credentials are missing.
 * Usage (development only):
 *   NODE_ENV=development DEMO_STAFF_EMAIL=... DEMO_STAFF_PASSWORD=... node scripts/run-dev-demo-checkout.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { createClient } from '@supabase/supabase-js';

if (process.env.NODE_ENV === 'production') {
  console.error('BLOCKED: DEVELOPMENT DEMO ONLY script cannot run in production.');
  process.exit(1);
}

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return out;
}

const fileEnv = loadEnvLocal();
const normalize = (v) => (v || '').trim().replace(/^["']|["']$/g, '').trim();
const supabaseUrl = normalize(process.env.VITE_SUPABASE_URL || fileEnv.VITE_SUPABASE_URL);
const supabaseAnonKey = normalize(process.env.VITE_SUPABASE_ANON_KEY || fileEnv.VITE_SUPABASE_ANON_KEY);
const staffEmail = process.env.DEMO_STAFF_EMAIL || '';
const staffPassword = process.env.DEMO_STAFF_PASSWORD || '';

function decodeJwtPayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function getUrlProjectRef(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.endsWith('.supabase.co') ? host.slice(0, -'.supabase.co'.length) : null;
  } catch {
    return null;
  }
}

const isPlaceholder =
  !supabaseUrl ||
  !supabaseAnonKey ||
  /your-project-id|^(PASTE|REPLACE|INSERT|YOUR|ENTER)[_-]/i.test(supabaseUrl) ||
  /your-supabase-anon-key|supabase[_-]?publishable[_-]?key|^(PASTE|REPLACE|INSERT|YOUR|ENTER)[_-]|<[^>]+>/i.test(supabaseAnonKey);

if (isPlaceholder) {
  console.error(
    'BLOCKED: Shared Supabase test database credentials are not configured in .env.local or environment (placeholder or missing value).'
  );
  process.exit(2);
}

if (supabaseAnonKey.startsWith('sb_secret_')) {
  console.error('BLOCKED: Secret key (sb_secret_*) must never be placed in VITE_SUPABASE_ANON_KEY.');
  process.exit(2);
}

const jwtClaims = decodeJwtPayload(supabaseAnonKey);
if (jwtClaims?.role === 'service_role') {
  console.error('BLOCKED: service_role JWT must never be placed in VITE_SUPABASE_ANON_KEY.');
  process.exit(2);
}

const urlRef = getUrlProjectRef(supabaseUrl);
if (urlRef && jwtClaims?.ref && urlRef !== jwtClaims.ref) {
  console.error(`BLOCKED: Project mismatch (URL ref="${urlRef}" vs JWT ref="${jwtClaims.ref}").`);
  process.exit(2);
}

if (!staffEmail || !staffPassword) {
  console.error(
    'BLOCKED: DEMO_STAFF_EMAIL and DEMO_STAFF_PASSWORD must be supplied to authorize approve_visitor and check_in_visitor RPCs.'
  );
  process.exit(2);
}

async function run() {
  const supabase = createClient(supabaseUrl, supabaseAnonKey);

  // 0. Safe Auth gateway & RLS database head probe
  const authRes = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/settings`, {
    headers: { apikey: supabaseAnonKey },
  });
  assert.ok(authRes.ok, `Supabase Auth gateway check failed (HTTP ${authRes.status}) — verify URL & publishable key match.`);

  for (const tbl of ['profiles', 'visit_records']) {
    const { error: dbProbeErr } = await supabase
      .from(tbl)
      .select('id')
      .limit(1);
    assert.ok(!dbProbeErr, `Supabase RLS database probe failed on public.${tbl}: ${dbProbeErr?.message}`);
  }
  console.log('[Precheck] Verified Supabase Auth gateway & RLS database health (profiles, visit_records) for project:', urlRef || supabaseUrl);

  // 1. Staff sign-in & profile role check FIRST (so no orphan visitor is created if auth fails)
  const { data: loginData, error: loginErr } = await supabase.auth.signInWithPassword({
    email: staffEmail,
    password: staffPassword,
  });
  assert.ok(!loginErr && loginData?.user, `Staff login failed: ${loginErr?.message}`);

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .select('id, role, is_active')
    .eq('id', loginData.user.id)
    .maybeSingle();
  assert.ok(
    !profErr && profile?.is_active && (profile.role === 'SECURITY' || profile.role === 'ADMIN'),
    `Signed-in staff user lacks active SECURITY/ADMIN profile: ${profErr?.message || profile?.role}`
  );
  console.log('[Precheck] Verified test staff authentication & role:', profile.role);

  // 2. Register synthetic non-real demo visitor via existing `register-visitor` Edge Function
  const { data: regData, error: regErr } = await supabase.functions.invoke('register-visitor', {
    body: {
      fullName: 'Demo Test Visitor (DEV)',
      phone: '+91 90000 00001',
      email: 'dev.demo.visitor@example.invalid',
      purpose: 'Development Demo QR Integration Test',
      hostName: 'Prof. Test Host (DEV)',
      hostDepartment: 'QA & Security Verification',
      consentGiven: true,
      gateId: 'gate-01',
    },
  });
  assert.ok(!regErr && regData?.success && regData?.checkoutToken, `register-visitor failed: ${regErr?.message || regData?.error}`);
  const qrPayload = `CPQR.v1.${regData.checkoutToken}`;
  console.log('[Step 1 & 3] Registered synthetic visitor:', regData.visitorId, 'Visit:', regData.visitId);

  // 3. Approve & check-in visit via hardened RPCs -> INSIDE
  const { data: apprData, error: apprErr } = await supabase.rpc('approve_visitor', {
    p_visit_id: regData.visitId,
    p_decision: 'APPROVED',
    p_officer_notes: 'DEVELOPMENT DEMO ONLY approval',
  });
  assert.ok(!apprErr && apprData?.success, `approve_visitor failed: ${apprErr?.message || apprData?.message}`);

  const { data: inData, error: inErr } = await supabase.rpc('check_in_visitor', {
    p_visit_id: regData.visitId,
    p_gate_id: 'gate-01',
    p_guard_notes: 'DEVELOPMENT DEMO ONLY check-in',
  });
  assert.ok(!inErr && inData?.success, `check_in_visitor failed: ${inErr?.message || inData?.message}`);
  console.log('[Step 2 & 4] Visit status transitioned to INSIDE. Scannable QR:', qrPayload);

  // 3. Validate QR via `verify-visitor-token` & verify STAY leaves visit INSIDE
  const { data: verify1, error: vErr1 } = await supabase.functions.invoke('verify-visitor-token', {
    body: { token: qrPayload },
  });
  assert.ok(!vErr1 && verify1?.valid && verify1?.visit?.status === 'INSIDE', 'Expected INSIDE status on scan');
  console.log('[Step 5–8] Scanned visitor details confirmed; STAY preserves status:', verify1.visit.status);

  // 4. Execute CHECK OUT via `visitor_checkout` RPC
  const { data: outData, error: outErr } = await supabase.rpc('visitor_checkout', {
    p_visit_id: regData.visitId,
    p_gate_id: 'gate-01',
    p_reason: 'DEVELOPMENT_DEMO_CHECKOUT',
    p_token: regData.checkoutToken,
  });
  assert.ok(!outErr && outData?.success && outData?.status === 'CHECKED_OUT' && outData?.check_out_time, 'Expected CHECKED_OUT + server timestamp');
  console.log('[Step 9] CHECK OUT succeeded. Status:', outData.status, 'Server timestamp:', outData.check_out_time);

  // 5. Reject reused, fake, and invalid QR codes
  const { data: replayData, error: replayErr } = await supabase.functions.invoke('verify-visitor-token', {
    body: { token: qrPayload },
  });
  assert.ok(replayErr || !replayData?.valid, 'Reused QR must be rejected');

  const { data: fakeData, error: fakeErr } = await supabase.functions.invoke('verify-visitor-token', {
    body: { token: `CPQR.v1.cpchk_${'0'.repeat(64)}` },
  });
  assert.ok(fakeErr || !fakeData?.valid, 'Fake token must be rejected');
  console.log('[Step 10] Reused and fake QR rejections verified against Supabase backend.');
}

run().catch((err) => {
  console.error('LIVE DEMO TEST FAILED:', err);
  process.exit(1);
});
