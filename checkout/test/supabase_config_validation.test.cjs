/**
 * Supabase Configuration & Project-Match Verification Tests
 * Executes the real TypeScript logic in src/services/supabase.ts via TypeScript compiler API
 * to verify missing/placeholder detection, secret-key blocking, and project-ref matching.
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const { spawnSync } = require('child_process');
const ts = require('typescript');

function loadSupabaseModuleWithEnv(envOverrides) {
  const srcPath = path.join(process.cwd(), 'src', 'services', 'supabase.ts');
  const rawTs = fs.readFileSync(srcPath, 'utf8');
  const rewritten = rawTs.replace(/import\.meta\.env/g, '__TEST_IMPORT_META_ENV__');
  const transpiled = ts.transpileModule(rewritten, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const moduleObj = { exports: {} };
  const fakeCreateClient = (url, key) => ({
    __url: url,
    __key: key,
    auth: {},
    from: () => ({
      select: async () => ({ error: null }),
    }),
  });

  const sandbox = {
    module: moduleObj,
    exports: moduleObj.exports,
    require: (id) => {
      if (id === '@supabase/supabase-js') {
        return { createClient: fakeCreateClient };
      }
      return require(id);
    },
    __TEST_IMPORT_META_ENV__: envOverrides || {},
    console: {
      info: () => {},
      warn: () => {},
      error: () => {},
    },
    Buffer,
    URL,
    TextDecoder,
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async () => ({ ok: true, status: 200 }),
  };

  vm.runInNewContext(transpiled, sandbox, { filename: 'supabase.compiled.cjs' });
  return moduleObj.exports;
}

function makeFakeJwt(claims) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${header}.${payload}.test_signature`;
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  [PASS] Test ${passed}: ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('\n======================================================================');
console.log('   CAMPUSPASS SUPABASE CONFIGURATION VALIDATION SUITE');
console.log('======================================================================\n');

test('Reads VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from import.meta.env', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'services', 'supabase.ts'), 'utf8');
  assert.ok(src.includes('import.meta.env.VITE_SUPABASE_URL'));
  assert.ok(src.includes('import.meta.env.VITE_SUPABASE_ANON_KEY'));
});

test('Detects PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY placeholder in .env.local', () => {
  const mod = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY',
  });
  const diag = mod.getSupabaseConfigDiagnostic();
  assert.strictEqual(mod.isSupabaseConfigured, false);
  assert.strictEqual(diag.isConfigured, false);
  assert.strictEqual(diag.hasRealUrl, true);
  assert.strictEqual(diag.hasRealAnonKey, false);
  assert.strictEqual(diag.urlProjectRef, 'xqpmxplnbieykzlsdcbn');
  assert.strictEqual(diag.keyFormat, 'placeholder');
  assert.ok(diag.reason.includes('still set to a template placeholder'));
  assert.strictEqual(diag.reason.includes('PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY'), false);
});

test('Detects missing/empty and standard template placeholders', () => {
  const mod1 = loadSupabaseModuleWithEnv({});
  assert.strictEqual(mod1.isSupabaseConfigured, false);

  const mod2 = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://your-project-id.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'your-supabase-anon-key-here',
  });
  assert.strictEqual(mod2.isSupabaseConfigured, false);
  assert.strictEqual(mod2.getSupabaseConfigDiagnostic().hasRealUrl, false);
  assert.strictEqual(mod2.getSupabaseConfigDiagnostic().hasRealAnonKey, false);
});

test('Blocks service_role JWT and sb_secret_* keys from frontend config', () => {
  const secretMod = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'sb_secret_test_not_allowed_in_client_env',
  });
  assert.strictEqual(secretMod.isSupabaseConfigured, false);
  assert.strictEqual(secretMod.getSupabaseConfigDiagnostic().keyFormat, 'secret_violation');

  const svcJwt = makeFakeJwt({ iss: 'supabase', ref: 'xqpmxplnbieykzlsdcbn', role: 'service_role' });
  const jwtMod = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
    VITE_SUPABASE_ANON_KEY: svcJwt,
  });
  assert.strictEqual(jwtMod.isSupabaseConfigured, false);
  assert.strictEqual(jwtMod.getSupabaseConfigDiagnostic().keyFormat, 'secret_violation');
});

test('Rejects mismatched Supabase project URL vs JWT project ref', () => {
  const mismatchedJwt = makeFakeJwt({ iss: 'supabase', ref: 'otherproj999', role: 'anon' });
  const mod = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
    VITE_SUPABASE_ANON_KEY: mismatchedJwt,
  });
  const diag = mod.getSupabaseConfigDiagnostic();
  assert.strictEqual(mod.isSupabaseConfigured, false);
  assert.strictEqual(diag.urlProjectRef, 'xqpmxplnbieykzlsdcbn');
  assert.strictEqual(diag.keyProjectRef, 'otherproj999');
  assert.ok(diag.reason.includes('Project mismatch'));
});

test('Accepts matching project URL and anon JWT or sb_publishable_* key', () => {
  const matchingJwt = makeFakeJwt({ iss: 'supabase', ref: 'xqpmxplnbieykzlsdcbn', role: 'anon' });
  const modJwt = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
    VITE_SUPABASE_ANON_KEY: matchingJwt,
  });
  const diagJwt = modJwt.getSupabaseConfigDiagnostic();
  assert.strictEqual(modJwt.isSupabaseConfigured, true);
  assert.strictEqual(diagJwt.keyFormat, 'jwt_anon');
  assert.strictEqual(diagJwt.urlProjectRef, 'xqpmxplnbieykzlsdcbn');
  assert.strictEqual(diagJwt.keyProjectRef, 'xqpmxplnbieykzlsdcbn');
  assert.ok(modJwt.supabase !== null);

  const modPub = loadSupabaseModuleWithEnv({
    VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'sb_publishable_AbCdEfGhIjKlMnOpQr-St_UvWxYz123',
  });
  assert.strictEqual(modPub.isSupabaseConfigured, true);
  assert.strictEqual(modPub.getSupabaseConfigDiagnostic().keyFormat, 'publishable');
});

test('CLI runner fails closed with exit code 2 when placeholder key is supplied', () => {
  const res = spawnSync(process.execPath, ['scripts/run-dev-demo-checkout.mjs'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      VITE_SUPABASE_URL: 'https://xqpmxplnbieykzlsdcbn.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY',
    },
    encoding: 'utf8',
  });
  assert.strictEqual(res.status, 2);
  assert.ok(res.stderr.includes('BLOCKED: Shared Supabase test database credentials are not configured'));
});

console.log(`\n   PASSED: ${passed}/7 TESTS\n`);
