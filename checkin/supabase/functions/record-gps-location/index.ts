import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Campus Geofence Reference Constants
const CAMPUS_CONFIG = {
  centerLatitude: 13.0827,
  centerLongitude: 80.2707,
  radiusMeters: 350,
  minIntervalMs: 10000, // 10s rate limit
};

function calculateHaversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth's radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

interface RecordGpsRequest {
  visitId: string;
  token?: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp?: string;
}

export async function handleRecordGpsLocation(req: Request): Promise<Response> {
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
    const body: RecordGpsRequest = await req.json();

    // 1. Validate Visit ID
    if (!body.visitId) {
      return new Response(
        JSON.stringify({ success: false, error: 'visitId is required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Validate Coordinate Boundaries
    if (
      typeof body.latitude !== 'number' ||
      typeof body.longitude !== 'number' ||
      typeof body.accuracy !== 'number' ||
      !isFinite(body.latitude) ||
      !isFinite(body.longitude) ||
      body.latitude < -90 ||
      body.latitude > 90 ||
      body.longitude < -180 ||
      body.longitude > 180 ||
      !isFinite(body.accuracy) ||
      body.accuracy < 0
    ) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid geographic coordinates or accuracy.' }),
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

    // 3. Verify caller authentication (Staff JWT vs Visitor Token)
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const candidateToken = authHeader.substring(7).trim();
      const isJwt = candidateToken.split('.').length === 3;

      if (isJwt) {
        try {
          const { data: userData, error: userError } = await supabase.auth.getUser(candidateToken);
          if (userData?.user && !userError) {
            const { data: profile } = await supabase
              .from('profiles')
              .select('id, role, is_active')
              .eq('id', userData.user.id)
              .maybeSingle();

            if (profile && profile.is_active && (profile.role === 'SECURITY' || profile.role === 'ADMIN')) {
              verifiedStaffUserId = profile.id;
            } else {
              return new Response(
                JSON.stringify({
                  success: false,
                  error: 'Forbidden: Insufficient privileges. Security staff authorization required.',
                }),
                { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }
          } else {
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
        // Not a JWT: Treat as raw visitor token
        rawVisitorToken = candidateToken;
      }
    }

    // Check body token if not verified as staff
    if (!verifiedStaffUserId && body.token && body.token.trim()) {
      rawVisitorToken = body.token.trim();
    }

    if (!verifiedStaffUserId && !rawVisitorToken) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Authentication required: A valid visitor access token or staff authorization must be provided.',
        }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 4. Server-side Geofence Evaluation
    const distanceMeters = calculateHaversineMeters(
      CAMPUS_CONFIG.centerLatitude,
      CAMPUS_CONFIG.centerLongitude,
      body.latitude,
      body.longitude
    );

    const geofenceStatus = distanceMeters <= CAMPUS_CONFIG.radiusMeters ? 'INSIDE_CAMPUS' : 'OUTSIDE_CAMPUS';

    // 5. Invoke hardened record_visitor_location stored procedure
    // Note: p_token is passed as the RAW plaintext token.
    // PostgreSQL computes SHA256(raw_token) exactly once.
    const { data: rpcData, error: rpcError } = await supabase.rpc('record_visitor_location', {
      p_visit_id: body.visitId,
      p_token: rawVisitorToken,
      p_latitude: body.latitude,
      p_longitude: body.longitude,
      p_accuracy: body.accuracy,
      p_geofence_status: geofenceStatus,
      p_distance_meters: distanceMeters,
      p_client_timestamp: body.timestamp || new Date().toISOString(),
      p_staff_user_id: verifiedStaffUserId,
    });

    if (rpcError) {
      return new Response(
        JSON.stringify({ success: false, error: rpcError.message }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (rpcData && typeof rpcData === 'object' && rpcData.success === false) {
      return new Response(
        JSON.stringify({ success: false, error: rpcData.error || 'Failed to record location.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        geofenceStatus,
        distanceMeters,
        possibleExitAlert: rpcData?.possible_exit_alert || false,
        message: 'GPS location recorded successfully.',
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
  Deno.serve(handleRecordGpsLocation);
}
