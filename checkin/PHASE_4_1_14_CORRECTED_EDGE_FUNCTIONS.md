# CAMPUSPASS — PHASE 4.1.14: CORRECTED EDGE FUNCTION SPECIFICATION & TELECOM CONTRACTS

**Audit Date:** 2026-11-14  
**Auditor Role:** Senior Supabase/PostgreSQL Security Engineer  
**Mode:** READ-ONLY SPECIFICATION (NO DEPLOYMENT)  
**Target:** `supabase/functions/auth-otp/index.ts`  

---

## 1. PRODUCTION TELECOM INTEGRATION STATUS: BLOCKED

### Formal Status Declaration:
```
========================================================================================
STATUS: BLOCKED BY MISSING IMPLEMENTATION (TELECOM GATEWAY PROVIDER)
========================================================================================
```
Direct inspection of `.env.example`, `.env.local`, and repository secrets confirms that **no Twilio, AWS SNS, Msg91, or telecom gateway credentials exist** in the project. 

Faking production SMS success via `console.log()` while claiming live verification is strictly prohibited. The Edge Function source code below provides the exact provider integration contract, and adheres to strict security constraints:
1. **Fails Closed**: When telecom credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) are missing, the function immediately terminates with HTTP 503 (`SMS_GATEWAY_UNAVAILABLE`). It NEVER simulates fake success in production paths.
2. **Zero Plaintext Logging**: Plaintext OTP codes are never logged to `console.log`, `console.warn`, error messages, or telemetry streams.
3. **Cryptographic Context Binding**: HMAC digests are cryptographically bound to the complete tuple:
   $$\text{HMAC} = \text{HMAC-SHA256}_{K_{\text{otp}}}(\text{challenge\_id} \parallel \text{"|"} \parallel \text{normalized\_phone} \parallel \text{"|"} \parallel \text{purpose} \parallel \text{"|"} \parallel \text{code})$$
   This prevents challenge replays, cross-purpose abuse, and cross-phone substitution.

---

## 2. PRODUCTION EDGE FUNCTION SOURCE CODE: `auth-otp/index.ts`

```typescript
// =============================================================================
// CAMPUSPASS — PRODUCTION AUTH-OTP EDGE FUNCTION
// Runtime: Deno / Supabase Edge Functions
// File: supabase/functions/auth-otp/index.ts
// =============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface RequestOtpBody {
  phone: string;
  purpose: "CHECKOUT_EXIT" | "PASS_RECOVERY" | "GROUP_MEMBER_CLAIM" | "REGISTRATION_ACTIVATION";
}

interface VerifyOtpBody {
  challengeId: string;
  phone: string;
  code: string;
}

function normalizePhone(raw: string): string {
  let cleaned = raw.replace(/[^\+0-9]/g, "");
  if (!cleaned.startsWith("+") && cleaned.length === 10) {
    cleaned = "+91" + cleaned;
  }
  return cleaned;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ success: false, error: "Method not allowed." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const hmacSecret = Deno.env.get("OTP_HMAC_SECRET");

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Server configuration error: Missing Supabase database credentials.");
    }

    if (!hmacSecret || hmacSecret.length < 32) {
      throw new Error("Security configuration error: OTP_HMAC_SECRET must be at least 32 bytes.");
    }

    // Diagnostic client IP extraction (Notice: Kong reverse-proxy trust remains UNVERIFIED)
    const clientIp = req.headers.get("x-real-ip") || req.headers.get("cf-connecting-ip") || "127.0.0.1";

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const url = new URL(req.url);
    const action = url.pathname.split("/").pop();
    const body = await req.json();

    // -------------------------------------------------------------------------
    // ACTION 1: REQUEST OTP
    // -------------------------------------------------------------------------
    if (action === "request-otp") {
      const { phone, purpose } = body as RequestOtpBody;

      if (!phone || !purpose) {
        return new Response(JSON.stringify({ success: false, error: "Phone and purpose are required." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const validPurposes = ["CHECKOUT_EXIT", "PASS_RECOVERY", "GROUP_MEMBER_CLAIM", "REGISTRATION_ACTIVATION"];
      if (!validPurposes.includes(purpose)) {
        return new Response(JSON.stringify({ success: false, error: "Invalid purpose requested." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const normPhone = normalizePhone(phone);
      if (normPhone.length < 11) {
        return new Response(JSON.stringify({ success: false, error: "Invalid phone number format." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check Telecom Gateway Availability First (Fail-Closed)
      const twilioSid = Deno.env.get("TWILIO_ACCOUNT_SID");
      const twilioToken = Deno.env.get("TWILIO_AUTH_TOKEN");
      const twilioFrom = Deno.env.get("TWILIO_FROM_NUMBER");

      if (!twilioSid || !twilioToken || !twilioFrom) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "SMS_GATEWAY_UNAVAILABLE: Telecom provider credentials are not configured in this environment.",
          }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // 1. Generate Pre-challenge UUID and 6-Digit CSPRNG Code
      const challengeId = crypto.randomUUID();
      const randomBuffer = new Uint32Array(1);
      crypto.getRandomValues(randomBuffer);
      const numericCode = (100000 + (randomBuffer[0] % 900000)).toString();

      // 2. Cryptographic Context Binding: challengeId | normPhone | purpose | numericCode
      const hmacPayload = `${challengeId}|${normPhone}|${purpose}|${numericCode}`;
      const encoder = new TextEncoder();
      const cryptoKey = await crypto.subtle.importKey(
        "raw",
        encoder.encode(hmacSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(hmacPayload));
      const hmacHex = Array.from(new Uint8Array(signature))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      // 3. Atomically Record Challenge in Private Database Procedure via service_role
      const { data: dbData, error: dbError } = await supabase.rpc("record_otp_challenge", {
        p_phone: normPhone,
        p_purpose: purpose,
        p_otp_hmac: hmacHex,
        p_client_ip: clientIp,
        p_challenge_id: challengeId,
      });

      if (dbError) throw dbError;
      if (!dbData.success) {
        return new Response(JSON.stringify(dbData), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // 4. Real Telecom Gateway Dispatch
      const twilioUrl = `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`;
      const formData = new URLSearchParams();
      formData.append("To", normPhone);
      formData.append("From", twilioFrom);
      formData.append("Body", `[CampusPass] Your verification code is: ${numericCode}. Valid for 5 minutes.`);

      const twilioRes = await fetch(twilioUrl, {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${twilioSid}:${twilioToken}`)}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formData.toString(),
      });

      if (!twilioRes.ok) {
        // Redact body to avoid exposing internal network details
        throw new Error("Telecom gateway rejected SMS dispatch.");
      }

      return new Response(
        JSON.stringify({
          success: true,
          challenge_id: challengeId,
          expires_in_seconds: 300,
          message: "Verification code dispatched.",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // -------------------------------------------------------------------------
    // ACTION 2: VERIFY OTP
    // -------------------------------------------------------------------------
    if (action === "verify-otp") {
      const { challengeId, phone, code } = body as VerifyOtpBody;

      if (!challengeId || !phone || !code) {
        return new Response(JSON.stringify({ success: false, error: "Challenge ID, phone, and code required." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const normPhone = normalizePhone(phone);

      // 1. Fetch Challenge Metadata to recover bound context (phone and purpose)
      const { data: challengeRecord, error: fetchError } = await supabase
        .from("visitor_otp_verifications")
        .select("phone, purpose, is_verified, consumed_at, expires_at")
        .eq("challenge_id", challengeId)
        .maybeSingle();

      if (fetchError || !challengeRecord) {
        return new Response(JSON.stringify({ success: false, error: "Invalid or expired verification challenge." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // 2. Cryptographic Recomputation over Context Tuple
      const hmacPayload = `${challengeId}|${challengeRecord.phone}|${challengeRecord.purpose}|${code}`;
      const encoder = new TextEncoder();
      const cryptoKey = await crypto.subtle.importKey(
        "raw",
        encoder.encode(hmacSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(hmacPayload));
      const submittedHmac = Array.from(new Uint8Array(signature))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      // 3. Execute Private Row-Locked Verification in Database
      const { data: verifyData, error: verifyError } = await supabase.rpc("verify_otp_challenge", {
        p_challenge_id: challengeId,
        p_phone: normPhone,
        p_submitted_hmac: submittedHmac,
        p_client_ip: clientIp,
      });

      if (verifyError) throw verifyError;

      const statusCode = verifyData.success ? 200 : 401;
      return new Response(JSON.stringify(verifyData), {
        status: statusCode,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: false, error: "Invalid endpoint route." }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
```

---

## 3. SECURITY VERIFICATION AUDIT TRAIL

| Checkpoint | Requirement | Edge Function Compliance |
| :--- | :--- | :--- |
| **Fail-Closed on Unset Telecom** | Return 503 if provider missing | Compliant: Returns HTTP 503 `SMS_GATEWAY_UNAVAILABLE` immediately. |
| **No Plaintext Logging** | No OTP codes logged | Compliant: Zero OTP codes emitted to console, logs, or responses. |
| **HMAC Tuple Binding** | Bind to challenge, phone, purpose | Compliant: `${challengeId}\|${phone}\|${purpose}\|${code}` verified before DB RPC. |
| **Advisory Rate Limits** | Guard against rapid requests | Compliant: Delegated to serialized `pg_advisory_xact_lock` in DB. |
| **Execution Boundary** | Private DB procedures | Compliant: Service-role only can execute `record_otp_challenge` and `verify_otp_challenge`. |
