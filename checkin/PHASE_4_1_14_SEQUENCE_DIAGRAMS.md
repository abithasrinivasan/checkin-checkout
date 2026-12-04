# CAMPUSPASS — PHASE 4.1.14.1: COMPLETE SYSTEM SEQUENCE DIAGRAMS

**Audit Date:** 2026-11-14  
**Auditor Role:** Senior Supabase/PostgreSQL Security Engineer  
**Mode:** READ-ONLY SPECIFICATION  

---

## 1. INDIVIDUAL REGISTRATION & PHYSICAL CHECK-IN (ZERO SECRET ISSUANCE BEFORE OTP)

```mermaid
sequenceDiagram
    autonumber
    actor Visitor as Visitor Mobile (:5173)
    actor Guard as Security Guard (:5175)
    participant Edge as Edge Function (/auth-otp)
    participant DB as Supabase PostgreSQL

    %% 1. Registration
    Note over Visitor, DB: Step 1: Initial Registration (Zero Secrets Disclosed)
    Visitor->>DB: rpc('register_visitor_application', {idempotency_key, full_name, phone...})
    Note over DB: Pre-claim lock on idempotency_key<br/>Creates profile & visit_records (PENDING)<br/>Stores registration with registration_secret_hash = NULL
    DB-->>Visitor: {success: true, visit_id: "REC-...", requires_phone_verification: true, registration_secret: null}

    %% 2. Phone Verification
    Note over Visitor, Edge: Step 2: Phone Ownership Verification
    Visitor->>Edge: POST /auth-otp/request-otp { phone, purpose: "REGISTRATION_ACTIVATION" }
    Note over Edge: Checks Twilio config (fails closed with 503 if missing)<br/>Generates challengeId = randomUUID()<br/>Computes HMAC over: challengeId|normPhone|purpose|code
    Edge->>DB: [service_role] private.record_otp_challenge(phone, purpose, hmac, ip, challengeId)
    Edge-->>Visitor: {challenge_id: "ch_...", message: "Code sent"}
    Visitor->>Edge: POST /auth-otp/verify-otp { challenge_id, phone, code }
    Note over Edge: Queries purpose & normPhone from DB<br/>Recomputes HMAC over tuple<br/>Submits to private DB RPC
    Edge->>DB: [service_role] private.verify_otp_challenge(challenge_id, phone, submitted_hmac, ip)
    DB-->>Edge: {authorization_grant_id: "grant_..."}
    Edge-->>Visitor: {authorization_grant_id: "grant_..."}

    %% 3. Activation
    Visitor->>DB: [service_role] private.claim_visit_with_authorization_grant(grant_id, visit_id, 'REGISTRATION_ACTIVATION')
    Note over DB: Mints registration_secret ONLY after OTP verified<br/>Hashes secret and updates registration_secret_hash<br/>Consumes grant
    DB-->>Visitor: {success: true, registration_secret: "reg_sec_..."}
    Visitor->>Visitor: Stores registration_secret in sessionStorage

    %% 4. Guard Approval & Entry
    Note over Guard, DB: Step 3: Guard Review & Gate Check-in
    Guard->>DB: rpc('approve_visitor', {p_visit_id: "REC-...", p_decision: 'APPROVED'})
    DB-->>Guard: {status: 'APPROVED'}
    Guard->>DB: rpc('check_in_visitor', {p_visit_id: "REC-...", p_gate_id: 'gate-01'})
    Note over DB: Trigger enforces status -> INSIDE<br/>Zero checkout tokens minted or returned to Guard
    DB-->>Guard: {status: 'INSIDE', badge_id: "VIS-..."}
```

---

## 2. CHECKOUT CREDENTIAL ACTIVATION, RECOVERY & HANDOFF

```mermaid
sequenceDiagram
    autonumber
    actor Visitor as Visitor Mobile
    participant Checkin as Check-in App (:5173)
    participant Checkout as Checkout App (:5174)
    participant DB as Supabase PostgreSQL

    %% 1. Activation
    Note over Visitor, Checkin: Step 1: In-App Credential Activation (Non-Destructive)
    Visitor->>Checkin: Navigates to Active Pass Screen
    Checkin->>DB: rpc('activate_and_retrieve_checkout_token', {visit_id, registration_secret})
    Note over DB: Validates status == 'INSIDE'<br/>If active_token_ciphertext exists: decrypts via AES-256-CBC<br/>Else: mints CSPRNG token (cptk_live_...), encrypts & stores envelope
    DB-->>Checkin: {success: true, token: "cptk_live_..."}

    %% 2. Cross-Port Handoff
    Note over Checkin, Checkout: Step 2: Cross-Port In-App Handoff
    Visitor->>Checkin: Clicks "Check Out of Campus"
    Checkin->>DB: rpc('request_checkout_handoff', {visit_id, token})
    Note over DB: Generates 256-bit ticket hash<br/>Sets 90-second TTL
    DB-->>Checkin: {handoff_ticket_id: "cptk_ho_..."}
    Checkin->>Checkout: Redirect to :5174/checkout#ticket=cptk_ho_...
    Note over Checkout: Immediately scrubs #ticket from URL<br/>window.history.replaceState()
    Checkout->>DB: rpc('claim_checkout_handoff', {ticket: "cptk_ho_..."})
    Note over DB: Locks ticket row FOR UPDATE<br/>Sets is_consumed = true, caches response<br/>Returns checkout token (idempotent within 60s)
    DB-->>Checkout: {success: true, token: "cptk_live_..."}

    %% 3. Final Checkout
    Note over Visitor, DB: Step 3: Atomic Departure
    Visitor->>Checkout: Clicks "Confirm Departure"
    Checkout->>DB: rpc('visitor_checkout', {visit_id, gate_id, token})
    Note over DB: Locks visit_records FOR UPDATE<br/>Status -> CHECKED_OUT<br/>Revokes all visit tokens<br/>Writes immutable audit log
    DB-->>Checkout: {success: true, message: "Checkout completed."}
```

---

## 3. CHECKOUT_EXIT OTP FLOW (DIRECT AUTHORIZED CHECKOUT TRANSITION)

```mermaid
sequenceDiagram
    autonumber
    actor Visitor as Visitor Handset (Lost Token / Fallback)
    participant Edge as Edge Function (/auth-otp)
    participant DB as Supabase PostgreSQL

    %% 1. Request
    Visitor->>Edge: POST /auth-otp/request-otp { phone: "+919876543210", purpose: "CHECKOUT_EXIT" }
    Note over Edge: Validates purpose & format<br/>Computes HMAC bound to tuple<br/>Dispatches SMS via telecom gateway
    Edge->>DB: [service_role] private.record_otp_challenge(phone, purpose, hmac, ip, challengeId)
    Note over DB: pg_advisory_xact_lock on phone hash<br/>Enforces max 3 requests / 15m & 60s cooldown
    DB-->>Edge: {challenge_id: "ch_..."}
    Edge-->>Visitor: {challenge_id: "ch_...", message: "Code dispatched."}

    %% 2. Verify
    Visitor->>Edge: POST /auth-otp/verify-otp { challenge_id, phone, code }
    Edge->>DB: [service_role] private.verify_otp_challenge(challenge_id, phone, hmac, ip)
    Note over DB: Validates HMAC & attempt counter<br/>Marks challenge verified & consumed<br/>Mints Authorization Grant (5m TTL, purpose: CHECKOUT_EXIT)
    DB-->>Edge: {success: true, authorization_grant_id: "grant_..."}
    Edge-->>Visitor: {authorization_grant_id: "grant_..."}

    %% 3. Claim Performs Actual Checkout
    Visitor->>Edge: POST /auth-otp/claim-checkout-exit { grant_id, visit_id: "REC-..." }
    Edge->>DB: [service_role] private.claim_visit_with_authorization_grant(grant_id, visit_id, 'CHECKOUT_EXIT')
    Note over DB: Validates visit status == 'INSIDE'<br/>Directly transitions status -> CHECKED_OUT<br/>Sets check_out_time = now()<br/>Revokes all access tokens<br/>Writes departure audit log<br/>Consumes authorization grant
    DB-->>Edge: {success: true, status: "CHECKED_OUT", message: "Checkout transition completed."}
    Edge-->>Visitor: {success: true, status: "CHECKED_OUT", message: "Checkout verified."}
```

---

## 4. GROUP REGISTRATION & INDIVIDUAL MEMBER CONSENT CLAIM

```mermaid
sequenceDiagram
    autonumber
    actor Leader as Group Leader (:5173)
    actor Member as Group Member Handset
    participant Edge as Edge Function (/auth-otp)
    participant DB as Supabase PostgreSQL

    %% 1. Group Creation
    Note over Leader, DB: Step 1: Delegation Submission (Zero Secrets Returned)
    Leader->>DB: rpc('register_visitor_group', {group_name, leader, members[], idempotency_key})
    Note over DB: Checks idempotency key<br/>Creates group & distinct visit records<br/>Assigns unique member_index (Leader=1, Members=2, 3...)<br/>Creates group_member_invitations with unguessable code hashes<br/>registration_secret_hash = NULL for all
    DB-->>Leader: {success: true, group_id: "GRP-...", leader_visit_id: "REC-...", requires_phone_verification: true, leader_secret: null}

    %% 2. Leader Phone Verification
    Note over Leader, Edge: Step 2: Leader verifies phone via OTP to obtain leader secret
    Leader->>Edge: POST /auth-otp/request-otp { phone: leader_phone, purpose: "REGISTRATION_ACTIVATION" }
    Leader->>Edge: POST /auth-otp/verify-otp { challenge_id, leader_phone, code }
    Edge->>DB: [service_role] private.claim_visit_with_authorization_grant(grant_id, leader_visit_id, 'REGISTRATION_ACTIVATION')
    DB-->>Leader: {success: true, registration_secret: "reg_sec_leader_..."}

    %% 3. Member Claim Flow
    Note over Member, DB: Step 3: Individual Member Claim & Explicit Consent
    Member->>Member: Receives invitation SMS with invitation_code
    Member->>Edge: POST /auth-otp/request-otp { phone: member_phone, purpose: "GROUP_MEMBER_CLAIM" }
    Edge->>Member: Dispatches SMS verification code
    Member->>Edge: POST /auth-otp/verify-otp { challenge_id, member_phone, code }
    Edge->>DB: [service_role] private.verify_otp_challenge(...)
    DB-->>Edge: {authorization_grant_id: "grant_member_..."}
    Edge-->>Member: Displays Campus Access Consent Form
    Member->>Edge: POST /auth-otp/claim-member-pass { grant_id, invitation_code, consent_accepted: true }
    Edge->>DB: [service_role] private.claim_group_member_pass(grant_id, invitation_code, consent_accepted: true)
    Note over DB: Validates invitation hash, verified phone match, visit ownership<br/>Verifies consent_accepted == true<br/>Records consent_timestamp<br/>Mints member registration secret and stores hash<br/>Consumes grant
    DB-->>Edge: {success: true, member_secret: "reg_sec_member_...", visit_id: "REC-..."}
    Edge-->>Member: {success: true, member_secret: "reg_sec_member_...", visit_id: "REC-..."}
```
