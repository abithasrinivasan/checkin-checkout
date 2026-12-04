/**
 * CampusPass Checkout Staff Auth & Edge Verification Service
 * Shares the single Supabase client configured in src/services/supabase.ts.
 */

import {
  supabase,
  isSupabaseConfigured,
  getSupabasePublicConfig,
} from '../../../services/supabase';

export const CHECKOUT_AUTHORIZED_STAFF_ROLES = ['ADMIN', 'SECURITY'] as const;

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
  const override = (
    (import.meta.env as Record<string, string | undefined>).VITE_VERIFY_VISITOR_TOKEN_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (override) {
    return override;
  }
  const { url } = getSupabasePublicConfig();
  return url ? `${url}/functions/v1/verify-visitor-token` : '';
}

/**
 * Retrieves the active authenticated staff session JWT from Supabase Auth
 * and verifies that the signed-in user holds an active ADMIN or SECURITY profile.
 */
export async function getCurrentAuthorizedStaff(): Promise<AuthorizedStaffContext> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      authorized: false,
      signedIn: false,
      reason:
        'Supabase backend is not configured. Supply VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable live checkout verification.',
    };
  }

  try {
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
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
        reason:
          'Staff authentication required. Please sign in with an authorized ADMIN or SECURITY account.',
      };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof session.expires_at === 'number' && session.expires_at - nowSec < 30) {
      const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
      if (refreshErr || !refreshed?.session?.access_token) {
        return {
          authorized: false,
          signedIn: false,
          reason: 'Staff session has expired. Please sign in again.',
        };
      }
      session = refreshed.session;
    }

    const { data: profile, error: profileErr } = await supabase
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
    const isRoleAllowed = (CHECKOUT_AUTHORIZED_STAFF_ROLES as readonly string[]).includes(
      normalizedRole
    );

    if (!profile || profile.is_active !== true || !isRoleAllowed) {
      return {
        authorized: false,
        signedIn: true,
        reason:
          'Access denied: Signed-in account does not hold an active ADMIN or SECURITY role.',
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
 * and confirms an active ADMIN or SECURITY profile role.
 */
export async function signInStaffWithPassword(
  email: string,
  password: string
): Promise<AuthorizedStaffContext> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      authorized: false,
      signedIn: false,
      reason: 'Supabase backend is not configured.',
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

  const { error: authErr } = await supabase.auth.signInWithPassword({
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
    await supabase.auth.signOut().catch(() => {});
  }
  return staff;
}

export async function signOutCheckoutStaff(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

/**
 * Calls the shared Supabase Edge Function `verify-visitor-token` with the scanned QR token
 * and the current authenticated staff session JWT in `Authorization: Bearer <jwt>`.
 */
export async function invokeVerifyVisitorToken(
  token: string
): Promise<VerifyVisitorTokenApiResult> {
  const endpoint = getVerifyVisitorTokenEndpoint();
  const { anonKey } = getSupabasePublicConfig();

  if (!isSupabaseConfigured || !supabase || !endpoint || !anonKey) {
    return {
      httpStatus: 0,
      data: null,
      errorMessage: 'Supabase backend is not configured.',
    };
  }

  const staff = await getCurrentAuthorizedStaff();
  if (!staff.authorized || !staff.accessToken) {
    return {
      httpStatus: 401,
      data: null,
      errorMessage:
        staff.reason || 'Staff authorization required before verifying visitor QR tokens.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: anonKey,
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
      errorMessage: !response.ok
        ? backendError || `Verification failed (HTTP ${response.status}).`
        : undefined,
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
