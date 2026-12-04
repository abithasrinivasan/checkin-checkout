/**
 * CampusPass Supabase Client Configuration for Checkout Application
 * Shared Database Integration with Check-in Application
 *
 * CRITICAL SECURITY INVARIANTS:
 * 1. ONLY public anonymous (anon) key is permitted here.
 * 2. NEVER import, expose, or reference the Supabase service-role key in frontend code.
 * 3. In the absence of live production credentials, operates in Transparent Demo Mode
 *    using the shared LocalStorage persistence layer.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';

const normalizeEnvValue = (val: string | undefined): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

const rawSupabaseUrl = normalizeEnvValue(import.meta.env.VITE_SUPABASE_URL);
const rawSupabaseAnonKey = normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

// Hard security check: Verify service role key is not accidentally provided
if (
  typeof window !== 'undefined' &&
  Boolean((import.meta.env as Record<string, string | undefined>).VITE_SUPABASE_SERVICE_ROLE_KEY)
) {
  console.error(
    '[Checkout Security Violation] VITE_SUPABASE_SERVICE_ROLE_KEY detected in frontend environment! ' +
    'The service-role key bypasses all Row-Level Security (RLS) policies. Remove it immediately from client files.'
  );
  throw new Error('FATAL SECURITY VIOLATION: Supabase service_role key must never be exposed to the client application.');
}

const URL_PLACEHOLDER_PATTERNS: RegExp[] = [
  /your-project-id/i,
  /^(PASTE|REPLACE|INSERT|YOUR|ENTER)[_-]/i,
  /example\.invalid/i,
  /<[^>]+>/,
];

const KEY_PLACEHOLDER_PATTERNS: RegExp[] = [
  /^(PASTE|REPLACE|INSERT|YOUR|ENTER)[_-]/i,
  /your-supabase-anon-key/i,
  /supabase[_-]?publishable[_-]?key/i,
  /anon[_-]?key[_-]?here/i,
  /<[^>]+>/,
  /^changeme$/i,
];

function isPlaceholderMatch(value: string, patterns: RegExp[]): boolean {
  if (!value) return true;
  return patterns.some((pattern) => pattern.test(value));
}

export function extractProjectRefFromUrl(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'local';
    }
    if (host.endsWith('.supabase.co')) {
      const ref = host.slice(0, -'.supabase.co'.length);
      return ref && !ref.includes('.') ? ref : null;
    }
    return null;
  } catch {
    return null;
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) {
    return null;
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    let jsonText = '';
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      jsonText = new TextDecoder().decode(bytes);
    } else if (typeof Buffer !== 'undefined') {
      jsonText = Buffer.from(padded, 'base64').toString('utf8');
    } else {
      return null;
    }
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface SupabaseConfigDiagnostic {
  isConfigured: boolean;
  hasRealUrl: boolean;
  hasRealAnonKey: boolean;
  urlProjectRef: string | null;
  keyProjectRef: string | null;
  keyFormat: 'jwt_anon' | 'publishable' | 'secret_violation' | 'placeholder' | 'invalid';
  reason: string;
}

export interface SupabaseHealthCheckResult {
  ok: boolean;
  stage: 'config' | 'auth_gateway' | 'database' | 'healthy';
  message: string;
  projectRef: string | null;
  checkedAt: string;
}

/**
 * Pure validator for Supabase URL & public anon/publishable key pairs.
 * Detects missing values, template placeholders (including PASTE_*), leaked secret keys,
 * malformed tokens, and JWT project-ref mismatches.
 */
export function evaluateSupabaseConfig(rawUrl: string, rawKey: string): SupabaseConfigDiagnostic {
  const url = normalizeEnvValue(rawUrl);
  const anonKey = normalizeEnvValue(rawKey);

  const isValidOrigin =
    url.startsWith('https://') ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
  const urlPlaceholder = isPlaceholderMatch(url, URL_PLACEHOLDER_PATTERNS);
  const hasRealUrl = !urlPlaceholder && isValidOrigin;
  const urlProjectRef = hasRealUrl ? extractProjectRefFromUrl(url) : null;

  // Reject secret keys pasted into VITE_SUPABASE_ANON_KEY
  if (anonKey.startsWith('sb_secret_')) {
    return {
      isConfigured: false,
      hasRealUrl,
      hasRealAnonKey: false,
      urlProjectRef,
      keyProjectRef: null,
      keyFormat: 'secret_violation',
      reason:
        'SECURITY VIOLATION: A Supabase secret key (sb_secret_*) is set in VITE_SUPABASE_ANON_KEY. Replace it with ONLY the public anon/publishable key.',
    };
  }

  const keyPlaceholder = isPlaceholderMatch(anonKey, KEY_PLACEHOLDER_PATTERNS);
  let hasRealAnonKey = false;
  let keyProjectRef: string | null = null;
  let keyFormat: SupabaseConfigDiagnostic['keyFormat'] = keyPlaceholder ? 'placeholder' : 'invalid';
  let keyErrorReason = '';

  if (!keyPlaceholder) {
    if (/^sb_publishable_[A-Za-z0-9_.-]{12,}$/.test(anonKey)) {
      hasRealAnonKey = true;
      keyFormat = 'publishable';
    } else {
      const jwtClaims = decodeJwtPayload(anonKey);
      if (jwtClaims) {
        const role = typeof jwtClaims.role === 'string' ? jwtClaims.role : '';
        keyProjectRef = typeof jwtClaims.ref === 'string' ? jwtClaims.ref : null;
        if (role === 'service_role') {
          return {
            isConfigured: false,
            hasRealUrl,
            hasRealAnonKey: false,
            urlProjectRef,
            keyProjectRef,
            keyFormat: 'secret_violation',
            reason:
              'SECURITY VIOLATION: A Supabase service_role JWT is set in VITE_SUPABASE_ANON_KEY. Never expose service_role in frontend code; use ONLY the public anon/publishable key.',
          };
        }
        if (role && role !== 'anon') {
          keyFormat = 'invalid';
          keyErrorReason = `VITE_SUPABASE_ANON_KEY has unexpected JWT role "${role}" (expected "anon").`;
        } else {
          hasRealAnonKey = true;
          keyFormat = 'jwt_anon';
        }
      } else {
        keyFormat = 'invalid';
        keyErrorReason =
          'VITE_SUPABASE_ANON_KEY in .env.local is not a valid Supabase public anon JWT (eyJ...) or sb_publishable_* key.';
      }
    }
  }

  if (!hasRealUrl && !hasRealAnonKey) {
    return {
      isConfigured: false,
      hasRealUrl: false,
      hasRealAnonKey: false,
      urlProjectRef: null,
      keyProjectRef,
      keyFormat,
      reason:
        keyErrorReason ||
        'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local are missing or still set to template placeholders.',
    };
  }

  if (!hasRealUrl) {
    return {
      isConfigured: false,
      hasRealUrl: false,
      hasRealAnonKey: true,
      urlProjectRef: null,
      keyProjectRef,
      keyFormat,
      reason:
        'VITE_SUPABASE_URL in .env.local is missing, a placeholder, or not a valid HTTPS / localhost Supabase URL.',
    };
  }

  if (!hasRealAnonKey) {
    const projectHint = urlProjectRef && urlProjectRef !== 'local'
      ? ` for Supabase project "${urlProjectRef}"`
      : '';
    return {
      isConfigured: false,
      hasRealUrl: true,
      hasRealAnonKey: false,
      urlProjectRef,
      keyProjectRef: null,
      keyFormat,
      reason:
        keyErrorReason ||
        `VITE_SUPABASE_ANON_KEY in .env.local is ${anonKey ? 'still set to a template placeholder' : 'missing'}. Paste the public anon/publishable key${projectHint} and restart Vite.`,
    };
  }

  // Enforce project ref consistency between URL and JWT key when both are present
  if (
    urlProjectRef &&
    urlProjectRef !== 'local' &&
    keyProjectRef &&
    urlProjectRef !== keyProjectRef
  ) {
    return {
      isConfigured: false,
      hasRealUrl: true,
      hasRealAnonKey: false,
      urlProjectRef,
      keyProjectRef,
      keyFormat,
      reason: `Project mismatch: VITE_SUPABASE_URL targets project "${urlProjectRef}", but VITE_SUPABASE_ANON_KEY belongs to project "${keyProjectRef}". Both .env.local values must belong to the same test project.`,
    };
  }

  return {
    isConfigured: true,
    hasRealUrl: true,
    hasRealAnonKey: true,
    urlProjectRef,
    keyProjectRef,
    keyFormat,
    reason: 'Valid Supabase URL and public anon/publishable key format detected.',
  };
}

export function getSupabaseConfigDiagnostic(): SupabaseConfigDiagnostic {
  return evaluateSupabaseConfig(rawSupabaseUrl, rawSupabaseAnonKey);
}

/**
 * Validates whether real, non-placeholder Supabase credentials are configured.
 */
export const isSupabaseConfigured: boolean = getSupabaseConfigDiagnostic().isConfigured;

let clientInstance: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  try {
    clientInstance = createClient(rawSupabaseUrl, rawSupabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
      global: {
        headers: {
          'x-client-info': 'campuspass-checkout-web@1.0.0',
        },
      },
    });
    console.info('[Checkout CampusPass] Supabase shared backend client initialized.');
  } catch (error) {
    console.warn('[Checkout CampusPass] Failed to initialize Supabase client:', error);
    clientInstance = null;
  }
} else {
  console.info('[Checkout CampusPass] Running in Transparent Shared Storage Demo Mode.');
}

export const supabase: SupabaseClient | null = clientInstance;

export function getSupabase(): SupabaseClient {
  if (!clientInstance) {
    const diag = getSupabaseConfigDiagnostic();
    throw new Error(
      `Supabase client is not configured: ${diag.reason}`
    );
  }
  return clientInstance;
}

/**
 * Performs a safe, RLS-respecting live connection & project-key health check.
 * 1. Verifies static env configuration and project-ref match.
 * 2. Probes Supabase Auth gateway `/auth/v1/settings` with the public apikey to verify project ownership & reachability.
 * 3. Runs a zero-row head query on `visit_records` under RLS (`count: exact, head: true`) to confirm DB & PostgREST health without bypassing RLS.
 */
export async function verifySupabaseConnectionHealth(): Promise<SupabaseHealthCheckResult> {
  const checkedAt = new Date().toISOString();
  const diag = getSupabaseConfigDiagnostic();

  if (!diag.isConfigured || !clientInstance) {
    return {
      ok: false,
      stage: 'config',
      message: diag.reason,
      projectRef: diag.urlProjectRef,
      checkedAt,
    };
  }

  // Stage 1: Gateway & API key project ownership probe
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const settingsRes = await fetch(`${rawSupabaseUrl.replace(/\/+$/, '')}/auth/v1/settings`, {
      method: 'GET',
      headers: {
        apikey: rawSupabaseAnonKey,
      },
      signal: controller.signal,
    });

    if (!settingsRes.ok) {
      if (settingsRes.status === 401 || settingsRes.status === 403) {
        return {
          ok: false,
          stage: 'auth_gateway',
          message: `Supabase rejected VITE_SUPABASE_ANON_KEY for ${rawSupabaseUrl} (HTTP ${settingsRes.status}). Verify that the publishable/anon key belongs to project "${diag.urlProjectRef || rawSupabaseUrl}".`,
          projectRef: diag.urlProjectRef,
          checkedAt,
        };
      }
      return {
        ok: false,
        stage: 'auth_gateway',
        message: `Supabase Auth gateway health check returned HTTP ${settingsRes.status}.`,
        projectRef: diag.urlProjectRef,
        checkedAt,
      };
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error';
    return {
      ok: false,
      stage: 'auth_gateway',
      message: `Unable to reach Supabase project ${rawSupabaseUrl}: ${msg}`,
      projectRef: diag.urlProjectRef,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }

  // Stage 2: Safe RLS-enforced PostgREST/PostgreSQL schema & table probe
  // Uses GET .select('id').limit(1) rather than HEAD so missing tables return PGRST205 instead of empty 204.
  // With RLS enabled and no anon SELECT policy, healthy tables return [] (0 rows) with error === null.
  try {
    const requiredTables = ['profiles', 'visit_records'] as const;
    for (const tableName of requiredTables) {
      const { error: dbError } = await clientInstance
        .from(tableName)
        .select('id')
        .limit(1);

      if (dbError) {
        const isSchemaCacheMissing =
          dbError.code === 'PGRST205' ||
          dbError.message.toLowerCase().includes('schema cache');
        return {
          ok: false,
          stage: 'database',
          message: isSchemaCacheMissing
            ? `Missing table public.${tableName} in Supabase schema cache (${dbError.code}). Apply the CampusPass SQL migrations to project "${diag.urlProjectRef || rawSupabaseUrl}" and run NOTIFY pgrst, 'reload schema'.`
            : `Supabase database health check failed on public.${tableName}: ${dbError.message}`,
          projectRef: diag.urlProjectRef,
          checkedAt,
        };
      }
    }

    return {
      ok: true,
      stage: 'healthy',
      projectRef: diag.urlProjectRef,
      message: `Connected to Supabase project "${diag.urlProjectRef || rawSupabaseUrl}". Gateway, project-key match, and RLS schema probe (public.profiles, public.visit_records) succeeded.`,
      checkedAt,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unexpected database probe failure';
    return {
      ok: false,
      stage: 'database',
      message: `Supabase database probe failed: ${msg}`,
      projectRef: diag.urlProjectRef,
      checkedAt,
    };
  }
}

export const AUTHORIZED_STAFF_ROLES = ['ADMIN', 'SECURITY', 'STAFF'] as const;

export interface AuthorizedStaffContext {
  authorized: boolean;
  signedIn: boolean;
  accessToken?: string;
  userId?: string;
  email?: string;
  role?: string;
  fullName?: string;
  reason?: string;
}

export interface VerifyVisitorTokenApiResult {
  httpStatus: number;
  data: Record<string, unknown> | null;
  errorMessage?: string;
}

/**
 * Resolves the target Supabase Edge Function URL for `verify-visitor-token`.
 */
export function getVerifyVisitorTokenEndpoint(): string {
  const override = normalizeEnvValue(
    (import.meta.env as Record<string, string | undefined>).VITE_VERIFY_VISITOR_TOKEN_URL
  );
  if (override) {
    return override.replace(/\/+$/, '');
  }
  if (!rawSupabaseUrl) return '';
  return `${rawSupabaseUrl.replace(/\/+$/, '')}/functions/v1/verify-visitor-token`;
}

/**
 * Retrieves the active authenticated staff session JWT from Supabase Auth
 * and verifies that the signed-in user holds an active ADMIN or SECURITY/STAFF profile.
 * Never falls back to unauthenticated or service_role credentials.
 */
export async function getCurrentAuthorizedStaff(): Promise<AuthorizedStaffContext> {
  if (!isSupabaseConfigured || !clientInstance) {
    const diag = getSupabaseConfigDiagnostic();
    return {
      authorized: false,
      signedIn: false,
      reason: `Supabase backend is not configured: ${diag.reason}`,
    };
  }

  try {
    const { data: sessionData, error: sessionErr } = await clientInstance.auth.getSession();
    if (sessionErr) {
      return {
        authorized: false,
        signedIn: false,
        reason: `Unable to read Supabase staff session: ${sessionErr.message}`,
      };
    }

    let session = sessionData?.session ?? null;
    if (!session || !session.access_token || !session.user) {
      return {
        authorized: false,
        signedIn: false,
        reason: 'Staff authentication required. Please sign in with an authorized ADMIN or SECURITY/STAFF account.',
      };
    }

    // Proactively refresh near-expired access tokens while preserving real Supabase Auth verification
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof session.expires_at === 'number' && session.expires_at - nowSec < 30) {
      const { data: refreshed, error: refreshErr } = await clientInstance.auth.refreshSession();
      if (refreshErr || !refreshed?.session?.access_token) {
        return {
          authorized: false,
          signedIn: false,
          reason: 'Staff session has expired. Please sign in again.',
        };
      }
      session = refreshed.session;
    }

    const { data: profile, error: profileErr } = await clientInstance
      .from('profiles')
      .select('id, role, is_active, full_name')
      .eq('id', session.user.id)
      .maybeSingle();

    if (profileErr) {
      return {
        authorized: false,
        signedIn: true,
        reason: `Unable to verify staff authorization in public.profiles: ${profileErr.message}`,
      };
    }

    const normalizedRole = typeof profile?.role === 'string' ? profile.role.toUpperCase() : '';
    const isRoleAllowed = (AUTHORIZED_STAFF_ROLES as readonly string[]).includes(normalizedRole);

    if (!profile || profile.is_active !== true || !isRoleAllowed) {
      return {
        authorized: false,
        signedIn: true,
        reason: 'Access denied: Signed-in account does not hold an active ADMIN or SECURITY/STAFF role.',
      };
    }

    return {
      authorized: true,
      signedIn: true,
      accessToken: session.access_token,
      userId: session.user.id,
      email: session.user.email || '',
      role: normalizedRole,
      fullName: typeof profile.full_name === 'string' ? profile.full_name : 'Authorized Staff',
    };
  } catch (err: unknown) {
    return {
      authorized: false,
      signedIn: false,
      reason: err instanceof Error ? err.message : 'Unexpected staff authorization failure.',
    };
  }
}

/**
 * Signs in an authorized staff user via Supabase Auth password authentication
 * and confirms active ADMIN or SECURITY/STAFF role in public.profiles.
 */
export async function signInStaffWithPassword(
  email: string,
  password: string
): Promise<AuthorizedStaffContext> {
  if (!isSupabaseConfigured || !clientInstance) {
    const diag = getSupabaseConfigDiagnostic();
    return {
      authorized: false,
      signedIn: false,
      reason: `Supabase backend is not configured: ${diag.reason}`,
    };
  }

  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    return {
      authorized: false,
      signedIn: false,
      reason: 'Please enter both your staff email and password.',
    };
  }

  const { error: authErr } = await clientInstance.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });

  if (authErr) {
    return {
      authorized: false,
      signedIn: false,
      reason: authErr.message || 'Staff authentication failed.',
    };
  }

  const staff = await getCurrentAuthorizedStaff();
  if (!staff.authorized) {
    await clientInstance.auth.signOut().catch(() => {});
  }
  return staff;
}

export async function signOutStaff(): Promise<void> {
  if (!clientInstance) return;
  await clientInstance.auth.signOut();
}

/**
 * Calls the Supabase Edge Function `verify-visitor-token` with the scanned QR token
 * and the current authenticated staff session JWT in `Authorization: Bearer <jwt>`.
 */
export async function invokeVerifyVisitorToken(token: string): Promise<VerifyVisitorTokenApiResult> {
  const endpoint = getVerifyVisitorTokenEndpoint();
  if (!isSupabaseConfigured || !clientInstance || !endpoint) {
    const diag = getSupabaseConfigDiagnostic();
    return {
      httpStatus: 0,
      data: null,
      errorMessage: `Supabase backend is not configured: ${diag.reason}`,
    };
  }

  const staff = await getCurrentAuthorizedStaff();
  if (!staff.authorized || !staff.accessToken) {
    return {
      httpStatus: 401,
      data: null,
      errorMessage: staff.reason || 'Staff authorization required before verifying visitor QR tokens.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: rawSupabaseAnonKey,
        Authorization: `Bearer ${staff.accessToken}`,
      },
      body: JSON.stringify({ token }),
      signal: controller.signal,
    });

    let parsedBody: Record<string, unknown> | null = null;
    try {
      const json = await response.json();
      if (json && typeof json === 'object') {
        parsedBody = json as Record<string, unknown>;
      }
    } catch {
      parsedBody = null;
    }

    const backendError =
      (parsedBody && typeof parsedBody.error === 'string' && parsedBody.error) ||
      (parsedBody && typeof parsedBody.message === 'string' && parsedBody.message) ||
      undefined;

    return {
      httpStatus: response.status,
      data: parsedBody,
      errorMessage: !response.ok ? backendError || `Verification failed (HTTP ${response.status}).` : undefined,
    };
  } catch (err: unknown) {
    return {
      httpStatus: 0,
      data: null,
      errorMessage:
        err instanceof Error
          ? `Unable to reach verify-visitor-token service: ${err.message}`
          : 'Unable to reach verify-visitor-token service.',
    };
  } finally {
    clearTimeout(timer);
  }
}

