
/// <reference lib="deno.ns" />

import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface RegisterVisitorRequest {
  fullName: string;
  phone: string;
  email?: string;
  purpose: string;
  hostName: string;
  hostDepartment?: string;
  idType?: string;
  idNumber?: string;
  photoUrl?: string;
  consentGiven: boolean;
  gateId?: string;
}

function jsonResponse(
  data: Record<string, unknown>,
  status: number
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function generateSecureToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function hashToken(token: string): Promise<string> {
  const hashBuffer = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token)
  );

  return Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function handleRegisterVisitor(
  req: Request
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse(
      { success: false, error: 'Method not allowed.' },
      405
    );
  }

  let visitorId: string | null = null;
  let visitRecordId: string | null = null;

  try {
    const body = await req.json() as RegisterVisitorRequest;

    // 1. Validate required fields.
    if (
      typeof body.fullName !== 'string' ||
      !body.fullName.trim() ||
      typeof body.phone !== 'string' ||
      !body.phone.trim() ||
      typeof body.purpose !== 'string' ||
      !body.purpose.trim() ||
      typeof body.hostName !== 'string' ||
      !body.hostName.trim()
    ) {
      return jsonResponse(
        {
          success: false,
          error:
            'Missing required visitor fields (fullName, phone, purpose, hostName).',
        },
        400
      );
    }

    // 2. Require explicit visitor consent.
    if (body.consentGiven !== true) {
      return jsonResponse(
        {
          success: false,
          error: 'Explicit visitor consent is required.',
        },
        400
      );
    }

    // 3. Initialize server-side Supabase client.
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get(
      'SUPABASE_SERVICE_ROLE_KEY'
    );

    if (!supabaseUrl || !supabaseServiceKey) {
      console.error('Supabase server environment is not configured.');

      return jsonResponse(
        {
          success: false,
          error: 'Server environment misconfigured.',
        },
        500
      );
    }

    const supabase = createClient(
      supabaseUrl,
      supabaseServiceKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    // 4. Generate unique visitor and visit identifiers.
    const randomSuffix = crypto.randomUUID()
      .substring(0, 8)
      .toUpperCase();

    const visitorCode = `CPV-2026-${randomSuffix}`;
    const visitCode = `REC-2026-${randomSuffix}`;

    // 5. Generate separate secure access and checkout tokens.
    const rawToken = generateSecureToken(32);

    const checkoutToken =
      'cpchk_' + generateSecureToken(32);

    // Store only SHA-256 hashes in the database.
    const tokenHash = await hashToken(rawToken);
    const checkoutTokenHash = await hashToken(checkoutToken);

    // 6. Create visitor profile.
    const { data: visitorData, error: visitorError } =
      await supabase
        .from('visitors')
        .insert({
          visitor_id: visitorCode,
          full_name: body.fullName.trim(),
          phone: body.phone.trim(),
          email: body.email?.trim() || null,
          id_type: body.idType || 'GOVT_ID',
          id_number: body.idNumber || 'NOT_PROVIDED',
          photo_url: body.photoUrl || null,
        })
        .select('id')
        .single();

    if (visitorError || !visitorData) {
      console.error('Visitor creation failed:', visitorError);

      return jsonResponse(
        {
          success: false,
          error: 'Failed to create visitor record.',
        },
        500
      );
    }

    visitorId = visitorData.id;

    // 7. Create visit record.
    const { data: visitData, error: visitError } =
      await supabase
        .from('visit_records')
        .insert({
          visit_id: visitCode,
          visitor_id: visitorData.id,
          visitor_type: 'INDIVIDUAL',
          purpose: body.purpose.trim(),
          host_faculty: body.hostName.trim(),
          host_department: body.hostDepartment || null,
          gate_id: body.gateId || 'gate-01',
          status: 'PENDING',
        })
        .select('id')
        .single();

    if (visitError || !visitData) {
      console.error('Visit creation failed:', visitError);

      return jsonResponse(
        {
          success: false,
          error: 'Failed to create visit record.',
        },
        500
      );
    }

    visitRecordId = visitData.id;

    // 8. Store both secure token hashes.
    // Tokens expire after 24 hours.
    const expiresAt = new Date(
      Date.now() + 24 * 60 * 60 * 1000
    ).toISOString();

    const { error: tokenError } = await supabase
      .from('visitor_access_tokens')
      .insert([
        {
          token_hash: tokenHash,
          visit_id: visitData.id,
          visitor_id: visitorData.id,
          expires_at: expiresAt,
          is_revoked: false,
        },
        {
          token_hash: checkoutTokenHash,
          visit_id: visitData.id,
          visitor_id: visitorData.id,
          expires_at: expiresAt,
          is_revoked: false,
        },
      ]);

    // IMPORTANT: Never report registration success
    // when secure token storage fails.
    if (tokenError) {
      console.error(
        'Visitor token storage failed:',
        tokenError.message
      );

      return jsonResponse(
        {
          success: false,
          error:
            'Failed to securely create visitor access tokens. Registration was not completed.',
        },
        500
      );
    }

    // 9. Record visitor registration in audit logs.
    const { error: auditError } = await supabase
      .from('audit_logs')
      .insert({
        actor_role: 'VISITOR',
        action: 'VISITOR_REGISTERED',
        target_entity: 'visitors',
        target_id: visitorCode,
        details: {
          visitId: visitCode,
          fullName: body.fullName.trim(),
          hostName: body.hostName.trim(),
        },
      });

    if (auditError) {
      console.error('Audit log insertion failed:', auditError);

      return jsonResponse(
        {
          success: false,
          error: 'Failed to record visitor registration audit.',
        },
        500
      );
    }

    // 10. Return tokens only after successful database operations.
    return jsonResponse(
      {
        success: true,
        visitorId: visitorCode,
        visitId: visitCode,
        token: rawToken,
        checkoutToken,
        expiresAt,
        message: 'Individual visitor registered successfully.',
      },
      201
    );

  } catch (err: unknown) {
    console.error('Register visitor error:', err);

    return jsonResponse(
      {
        success: false,
        error: 'An internal server error occurred.',
      },
      500
    );
  }
}

// Supabase Edge Function entry point.
if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve(handleRegisterVisitor);
}
