import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface CheckoutRequest {
  visitId: string;
  token?: string;
  gateId?: string;
  reason?: string;
}

export async function handleVisitorCheckout(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const body: CheckoutRequest = await req.json();

    if (!body.visitId) {
      return new Response(
        JSON.stringify({ success: false, error: 'visitId is required for checkout.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = (typeof Deno !== 'undefined' && Deno?.env ? Deno.env.get('SUPABASE_URL') : (typeof process !== 'undefined' ? process.env.SUPABASE_URL : '')) || '';
    const supabaseServiceKey = (typeof Deno !== 'undefined' && Deno?.env ? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') : (typeof process !== 'undefined' ? process.env.SUPABASE_SERVICE_ROLE_KEY : '')) || '';
    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'Server environment misconfigured.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    let verifiedStaffUserId: string | null = null;
    let rawVisitorToken: string | null = null;

    // 1. Check for incoming Authorization header
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const candidateToken = authHeader.substring(7).trim();
      const isJwt = candidateToken.split('.').length === 3;

      if (isJwt) {
        // Authenticate as a Supabase Auth user JWT
        try {
          const { data: userData, error: userError } = await supabase.auth.getUser(candidateToken);
          if (userData?.user && !userError) {
            // Query database profile to verify current role (never trust client claims)
            const { data: profile } = await supabase
              .from('profiles')
              .select('id, role, is_active')
              .eq('id', userData.user.id)
              .maybeSingle();

            if (profile && profile.is_active && (profile.role === 'SECURITY' || profile.role === 'ADMIN')) {
              verifiedStaffUserId = profile.id;
            } else {
              // Non-staff user attempting staff operation
              return new Response(
                JSON.stringify({
                  success: false,
                  error: 'Forbidden: Insufficient privileges. Security staff authorization required.',
                }),
                { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }
          } else {
            // JWT token failed verification (expired, invalid signature, or revoked)
            return new Response(
              JSON.stringify({
                success: false,
                error: 'Unauthorized: Invalid or expired authentication token.',
              }),
              { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
        } catch {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Unauthorized: Invalid or expired authentication token.',
            }),
            { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      } else {
        // Not a JWT: Treat candidate token as raw visitor access token
        rawVisitorToken = candidateToken;
      }
    }

    // 2. Check for visitor token in request body if not verified as staff
    if (!verifiedStaffUserId && body.token && body.token.trim()) {
      rawVisitorToken = body.token.trim();
    }

    // 3. Ensure caller has either staff verification OR visitor token
    if (!verifiedStaffUserId && !rawVisitorToken) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Authentication required: A valid visitor access token or staff authorization must be provided.',
        }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 4. Call hardened visitor_checkout stored procedure
    // Note: p_token is passed as the RAW plaintext token.
    // PostgreSQL computes SHA256(raw_token) exactly once.
    const { data: rpcData, error: rpcError } = await supabase.rpc('visitor_checkout', {
      p_visit_id: body.visitId,
      p_gate_id: body.gateId || 'gate-01',
      p_reason: body.reason || (verifiedStaffUserId ? 'STAFF_MANUAL_CHECKOUT' : 'VISITOR_SELF_CHECKOUT'),
      p_token: rawVisitorToken,
      p_staff_user_id: verifiedStaffUserId,
    });

    if (rpcError) {
      return new Response(
        JSON.stringify({ success: false, error: rpcError.message }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (rpcData && typeof rpcData === 'object' && rpcData.success === false) {
      const isAlreadyCheckedOut = rpcData.message?.includes('already checked out');
      return new Response(
        JSON.stringify({
          success: false,
          error: rpcData.message || 'Checkout failed.',
          alreadyCheckedOut,
        }),
        {
          status: isAlreadyCheckedOut ? 409 : 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        visitId: body.visitId,
        checkoutTime: rpcData?.check_out_time || new Date().toISOString(),
        message: 'Visitor checkout processed successfully.',
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return new Response(JSON.stringify({ success: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
}

// @ts-ignore Deno global
if (typeof Deno !== 'undefined' && Deno.serve) {
  // @ts-ignore Deno global
  Deno.serve(handleVisitorCheckout);
}
