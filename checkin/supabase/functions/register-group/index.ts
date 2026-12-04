import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface GroupMemberInput {
  fullName: string;
  phone: string;
  isLeader?: boolean;
  photoUrl?: string;
}

interface RegisterGroupRequest {
  groupName: string;
  organization?: string;
  leaderName: string;
  leaderPhone: string;
  purpose: string;
  hostName: string;
  hostDepartment?: string;
  expectedCount: number;
  gateId?: string;
  members: GroupMemberInput[];
}

export async function handleRegisterGroup(req: Request): Promise<Response> {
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
    const body: RegisterGroupRequest = await req.json();

    if (!body.groupName || !body.leaderName || !body.leaderPhone || !body.purpose || !body.hostName) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Missing required group fields (groupName, leaderName, leaderPhone, purpose, hostName).',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!body.members || !Array.isArray(body.members) || body.members.length === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'At least one group member is required.',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'Server environment misconfigured.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const randomSuffix = crypto.randomUUID().substring(0, 8).toUpperCase();
    const groupId = `GRP-2026-${randomSuffix}`;

    // 1. Create Leader Visitor Identity Profile
    const leaderVisitorId = `CPV-LDR-${randomSuffix}`;
    const { data: leaderData, error: leaderError } = await supabase
      .from('visitors')
      .insert({
        visitor_id: leaderVisitorId,
        full_name: body.leaderName,
        phone: body.leaderPhone,
        id_type: 'GOVT_ID',
        id_number: 'NOT_PROVIDED',
      })
      .select('id')
      .single();

    if (leaderError || !leaderData) {
      return new Response(
        JSON.stringify({ success: false, error: leaderError?.message || 'Failed to create group leader.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Create Group in public.visitor_groups
    const { data: groupData, error: groupError } = await supabase
      .from('visitor_groups')
      .insert({
        group_id: groupId,
        group_name: body.groupName,
        organization: body.organization || null,
        leader_id: leaderData.id,
        total_expected_members: body.expectedCount || body.members.length,
        status: 'PENDING',
      })
      .select('id')
      .single();

    if (groupError || !groupData) {
      return new Response(
        JSON.stringify({ success: false, error: groupError?.message || 'Failed to create group record.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Register Roster Members & Issue Cryptographic Individual Access Tokens
    const createdMembers = [];
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    for (let i = 0; i < body.members.length; i++) {
      const member = body.members[i];
      const memberVisitorId = `CPV-MBR-${randomSuffix}-${i + 1}`;
      const isLeader = member.isLeader || (i === 0);

      // Create distinct visitor profile
      const { data: memVisitor } = await supabase
        .from('visitors')
        .insert({
          visitor_id: memberVisitorId,
          full_name: member.fullName,
          phone: member.phone,
          photo_url: member.photoUrl || null,
        })
        .select('id')
        .single();

      if (memVisitor) {
        // Link to group delegation
        await supabase.from('visitor_group_members').insert({
          group_id: groupData.id,
          visitor_id: memVisitor.id,
          is_leader: isLeader,
          member_index: i + 1,
          verification_status: 'PENDING',
        });

        // Create individual visit record in PENDING status
        const memVisitId = `REC-GRP-${randomSuffix}-${i + 1}`;
        const { data: memVisitRecord } = await supabase
          .from('visit_records')
          .insert({
            visit_id: memVisitId,
            visitor_id: memVisitor.id,
            group_id: groupData.id,
            visitor_type: isLeader ? 'GROUP_LEADER' : 'GROUP_MEMBER',
            purpose: body.purpose,
            host_faculty: body.hostName,
            host_department: body.hostDepartment || null,
            gate_id: body.gateId || 'gate-01',
            status: 'PENDING',
          })
          .select('id')
          .single();

        // Generate distinct 32-byte cryptographic access token for this member
        const rawTokenBytes = new Uint8Array(32);
        crypto.getRandomValues(rawTokenBytes);
        const memberRawToken = Array.from(rawTokenBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

        const hashBuf = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(memberRawToken)
        );
        const memberTokenHash = Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

        // Generate separate opaque 32-byte Checkout QR token bound solely to this member
        const checkoutBytes = new Uint8Array(32);
        crypto.getRandomValues(checkoutBytes);
        const memberCheckoutToken =
          'cpchk_' +
          Array.from(checkoutBytes)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');

        const checkoutHashBuf = await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(memberCheckoutToken)
        );
        const memberCheckoutTokenHash = Array.from(new Uint8Array(checkoutHashBuf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

        // Store SHA-256 token hashes bound to this exact member and visit
        if (memVisitRecord) {
          await supabase.from('visitor_access_tokens').insert([
            {
              token_hash: memberTokenHash,
              visit_id: memVisitRecord.id,
              visitor_id: memVisitor.id,
              expires_at: expiresAt,
              is_revoked: false,
            },
            {
              token_hash: memberCheckoutTokenHash,
              visit_id: memVisitRecord.id,
              visitor_id: memVisitor.id,
              expires_at: expiresAt,
              is_revoked: false,
            },
          ]);
        }

        createdMembers.push({
          visitorId: memberVisitorId,
          visitId: memVisitId,
          fullName: member.fullName,
          phone: member.phone,
          isLeader,
          token: memberRawToken,
          checkoutToken: memberCheckoutToken,
          expiresAt,
        });
      }
    }

    // 4. Record Audit Log
    await supabase.from('audit_logs').insert({
      actor_role: 'LEADER',
      action: 'VISITOR_REGISTERED',
      target_entity: 'visitor_groups',
      target_id: groupId,
      details: {
        leaderName: body.leaderName,
        totalMembers: createdMembers.length,
        purpose: body.purpose,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        groupId,
        leaderVisitorId,
        membersCount: createdMembers.length,
        members: createdMembers,
        message: 'Visitor delegation group and individual member tokens issued successfully.',
      }),
      { status: 201, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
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
  Deno.serve(handleRegisterGroup);
}
