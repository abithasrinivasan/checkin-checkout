import { createClient } from 'npm:@supabase/supabase-js@2';

const DEFAULT_CHECKOUT_ALLOWED_ORIGINS = [
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://192.168.0.2:5174',
  'http://192.168.0.4:5174',
] as const;

const AUTHORIZED_STAFF_ROLES = new Set(['ADMIN', 'SECURITY', 'STAFF']);

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function getAllowedOrigins(): Set<string> {
  const configured =
    Deno.env.get('CHECKOUT_ALLOWED_ORIGINS') ||
    Deno.env.get('ALLOWED_ORIGINS') ||
    Deno.env.get('ALLOWED_ORIGIN') ||
    '';

  const parsedConfigured = configured
    .split(',')
    .map((entry) => normalizeOrigin(entry))
    .filter((entry) => entry.length > 0 && entry !== '*' && /^https?:\/\/[^/\s]+$/i.test(entry));

  if (parsedConfigured.length > 0) {
    return new Set(parsedConfigured);
  }

  return new Set(DEFAULT_CHECKOUT_ALLOWED_ORIGINS);
}

function buildCorsHeaders(allowedOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export async function handleVerifyVisitorToken(req: Request): Promise<Response> {
  const allowedOrigins = getAllowedOrigins();
  const rawOrigin = req.headers.get('Origin') || req.headers.get('origin') || '';
  const normalizedOrigin = rawOrigin ? normalizeOrigin(rawOrigin) : '';
  const isOriginAllowed = !normalizedOrigin || allowedOrigins.has(normalizedOrigin);
  const corsHeaders = buildCorsHeaders(
    normalizedOrigin && isOriginAllowed ? normalizedOrigin : null
  );

  if (!isOriginAllowed) {
    return jsonResponse(
      { valid: false, error: 'Forbidden: Request origin is not in Checkout allowlist.' },
      403,
      corsHeaders
    );
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ valid: false, error: 'Method not allowed. Use POST.' }, 405, corsHeaders);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !supabaseServiceKey) {
      return jsonResponse(
        { valid: false, error: 'Server environment misconfigured.' },
        500,
        corsHeaders
      );
    }

    // 1. Extract and cryptographically verify authenticated staff JWT from Authorization Bearer header
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse(
        { valid: false, error: 'Staff authentication required (missing Authorization Bearer JWT).' },
        401,
        corsHeaders
      );
    }

    const staffJwt = authHeader.slice('Bearer '.length).trim();
    if (!staffJwt || staffJwt.startsWith('CPQR.v1.') || staffJwt.startsWith('cpchk_')) {
      return jsonResponse(
        { valid: false, error: 'Invalid Authorization header: expected authenticated staff JWT.' },
        401,
        corsHeaders
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(staffJwt);
    if (userError || !userData?.user) {
      return jsonResponse(
        { valid: false, error: 'Invalid or expired staff authentication token.' },
        401,
        corsHeaders
      );
    }

    // 2. Enforce server-side authorization in public.profiles (is_active + ADMIN/SECURITY/STAFF)
    const { data: staffProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id, role, is_active')
      .eq('id', userData.user.id)
      .maybeSingle();

    const staffRole = typeof staffProfile?.role === 'string' ? staffProfile.role.toUpperCase() : '';
    if (
      profileError ||
      !staffProfile ||
      staffProfile.is_active !== true ||
      !AUTHORIZED_STAFF_ROLES.has(staffRole)
    ) {
      return jsonResponse(
        {
          valid: false,
          error: 'Forbidden: Active ADMIN, SECURITY, or STAFF profile authorization is required.',
        },
        403,
        corsHeaders
      );
    }

    // 3. Read visitor QR token strictly from JSON POST body { "token": "..." }
    let parsedBody: Record<string, unknown> | null = null;
    try {
      const json = await req.json();
      if (json && typeof json === 'object') {
        parsedBody = json as Record<string, unknown>;
      }
    } catch {
      return jsonResponse({ valid: false, error: 'Invalid JSON request body.' }, 400, corsHeaders);
    }

    let token = typeof parsedBody?.token === 'string' ? parsedBody.token.trim() : '';
    if (!token) {
      return jsonResponse(
        { valid: false, error: 'Visitor QR token is required in JSON body { "token": "..." }.' },
        400,
        corsHeaders
      );
    }

    // Unwrap opaque QR payload prefix if passed directly
    if (token.startsWith('CPQR.v1.')) {
      token = token.slice('CPQR.v1.'.length).trim();
    }

    if (!/^[a-zA-Z0-9_-]{16,160}$/.test(token)) {
      return jsonResponse({ valid: false, error: 'Malformed visitor pass QR token.' }, 400, corsHeaders);
    }

    // 4. Compute SHA-256 hash of token and look up in public.visitor_access_tokens (non-PII columns only)
    const tokenHashBuffer = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(token)
    );
    const tokenHash = Array.from(new Uint8Array(tokenHashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const { data: tokenRow, error: tokenError } = await supabaseAdmin
      .from('visitor_access_tokens')
      .select(`
        id,
        expires_at,
        is_revoked,
        visit_id,
        visitor_id,
        visit_records (
          id,
          visitor_id,
          status
        )
      `)
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (tokenError || !tokenRow) {
      return jsonResponse(
        { valid: false, error: 'Invalid or unrecognized visitor access token.' },
        401,
        corsHeaders
      );
    }

    // 5. Enforce revocation and expiration
    if (tokenRow.is_revoked === true) {
      return jsonResponse(
        { valid: false, error: 'Visitor access token has been revoked.' },
        403,
        corsHeaders
      );
    }

    const expiresAtMs = new Date(tokenRow.expires_at).getTime();
    if (!tokenRow.expires_at || Number.isNaN(expiresAtMs) || Date.now() > expiresAtMs) {
      return jsonResponse(
        { valid: false, error: 'Visitor access token has expired.' },
        401,
        corsHeaders
      );
    }

    const visit = (
      Array.isArray(tokenRow.visit_records) ? tokenRow.visit_records[0] : tokenRow.visit_records
    ) as { id?: string; visitor_id?: string; status?: string } | null;

    if (!visit || visit.id !== tokenRow.visit_id || visit.visitor_id !== tokenRow.visitor_id) {
      return jsonResponse(
        { valid: false, error: 'Token authorization does not match an active visit.' },
        403,
        corsHeaders
      );
    }

    // 6. Enforce active campus presence (status MUST be INSIDE)
    if (visit.status === 'CHECKED_OUT') {
      return jsonResponse(
        {
          valid: false,
          status: visit.status,
          error: 'Visitor has already checked out. Checkout QR codes cannot be reused.',
        },
        409,
        corsHeaders
      );
    }

    if (visit.status !== 'INSIDE') {
      return jsonResponse(
        {
          valid: false,
          status: visit.status,
          error: `Checkout is only permitted for visits currently INSIDE campus (current status: ${visit.status}).`,
        },
        403,
        corsHeaders
      );
    }

    // 7. Return strictly non-PII verification result before OTP verification
    return jsonResponse(
      {
        valid: true,
        status: visit.status,
        expiresAt: tokenRow.expires_at,
        verifiedByRole: staffRole,
        message: 'Visitor pass token verified (INSIDE). OTP verification required before revealing details or checkout.',
      },
      200,
      corsHeaders
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return jsonResponse({ valid: false, error: msg }, 500, corsHeaders);
  }
}

// @ts-ignore Deno global
if (typeof Deno !== 'undefined' && Deno.serve) {
  // @ts-ignore Deno global
  Deno.serve(handleVerifyVisitorToken);
}
