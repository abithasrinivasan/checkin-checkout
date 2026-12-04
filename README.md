# CampusPass — Check-in & Checkout Applications

CampusPass is an enterprise visitor management and gate access control platform backed by a shared **Supabase** PostgreSQL + Row-Level Security (RLS) + Edge Functions architecture.

This repository contains **two independent frontend applications** maintained separately:

- **`checkin/`** — Visitor self-registration, OTP verification, consent & photo capture, digital visitor pass generation (`CPQR.v1.*`), guard gate console, and campus GPS lifecycle monitoring.
- **`checkout/`** — Standalone Visitor Pass QR checkout terminal (`CPQR.v1.*` camera scanning via `html5-qrcode`, staff JWT verification via `verify-visitor-token`, `STAY IN` / `EXIT` workflows, and departure receipt confirmation).

> **Note:** Both `checkin/` and `checkout/` are independently installable, runnable, and buildable Vite + React + TypeScript applications sharing the same Supabase project. The Admin portal is maintained separately and is not included in this repository.

---

## Technology Stack

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS, React Router v7, Lucide React
- **QR Scanning & Rendering:** `html5-qrcode`, `jsqr`, `qrcode.react`
- **Backend (Shared):** Supabase (`@supabase/supabase-js`, PostgreSQL + RLS, Edge Functions, SHA-256 token verification)

---

## Repository Structure

```text
checkin-checkout/
├── checkin/                  # Independent Check-in & Visitor Portal Vite app
│   ├── public/               # Static assets & campus background media
│   ├── src/                  # React source code (pages, components, services, types)
│   ├── supabase/             # SQL schema/migrations & Edge Functions
│   ├── functions/            # Legacy Firebase Cloud Functions source (preserved)
│   ├── test/                 # Check-in GPS lifecycle test suite
│   ├── .env.example          # Environment variable template (placeholders only)
│   ├── package.json
│   ├── package-lock.json
│   └── vite.config.ts
│
├── checkout/                 # Independent Checkout Terminal Vite app
│   ├── public/               # Static assets & background media
│   ├── scripts/              # Development demo checkout helper script
│   ├── src/                  # React source code (scanner, staff auth, checkout service)
│   ├── supabase/             # Profiles RBAC migration script
│   ├── test/                 # Checkout security & integration test suites
│   ├── .env.example          # Environment variable template (placeholders only)
│   ├── package.json
│   ├── package-lock.json
│   └── vite.config.ts
│
├── .gitignore                # Protects .env*, node_modules/, dist/, logs, keys
└── README.md
```

---

## Independent Setup & Development

Each application has its own `package.json`, dependencies, and `.env.local` configuration. Install and run them from their respective directories.

### 1. Check-in Application (`checkin/`)

```powershell
cd checkin
npm install
copy .env.example .env.local
npm run dev
```

Build and test Check-in:

```powershell
cd checkin
npm run build
node test/gps_lifecycle_suite.test.cjs
```

*(Note: `checkin/package.json` defines `dev`, `build`, and `preview`; it does not define an `npm test` script.)*

---

### 2. Checkout Application (`checkout/`)

```powershell
cd checkout
npm install
copy .env.example .env.local
npm run dev
```

Build and run Checkout test suites:

```powershell
cd checkout
npm run build
npm test
node test/dev_demo_checkout_qr.test.cjs
node test/supabase_config_validation.test.cjs
node test/verify_visitor_token_integration.test.cjs
```

---

## Environment Configuration (`.env.example`)

Copy `.env.example` to `.env.local` inside each application folder and supply your project values:

- **`VITE_SUPABASE_URL`** — Your shared Supabase project URL (`https://<project-ref>.supabase.co`)
- **`VITE_SUPABASE_ANON_KEY`** — Public Supabase **anon / publishable** key only
- **`VITE_DEFAULT_GATE_ID`** / **`VITE_DEFAULT_GATE_NAME`** — Default checkpoint identifiers (e.g., `gate-01`, `North Main Gate`)
- **Check-in specific:** `VITE_CHECKOUT_URL` (URL of the Checkout terminal) and optional Firebase keys if using legacy Firestore mode
- **Checkout specific:** `VITE_LAN_IP` (LAN IPv4 for mobile testing on port `5174`)

---

## Shared Supabase Requirements

Both applications target the **same Supabase backend**:

1. Apply database tables, RLS policies, and `SECURITY DEFINER` RPCs (`approve_visitor`, `check_in_visitor`, `visitor_checkout`, `record_visitor_location`, `public.profiles`) from `checkin/supabase/migrations/` and `checkout/supabase/migrations/`.
2. Deploy the Supabase Edge Functions (`register-visitor`, `register-group`, `verify-visitor-token`, `visitor-checkout`, `record-gps-location`).
3. Ensure `CHECKOUT_ALLOWED_ORIGINS` (Supabase Edge Function secret) includes the active frontend origins (for example `http://localhost:5173` and `http://localhost:5174`) so `verify-visitor-token` permits CORS requests.
4. Staff checkout verification requires an authenticated Supabase Auth user whose `public.profiles` row has `is_active = true` and role `ADMIN` or `SECURITY`.

---

## Security Warnings

- **NEVER** commit `.env`, `.env.local`, `service-account.json`, private keys, or database passwords.
- **NEVER** put a Supabase `service_role` key (`sb_secret_*` or `service_role` JWT) into frontend `VITE_*` variables or client code.
- **NEVER** enable `DEV_DEMO_ENABLED=true` against a production Supabase project.
- Visitor Checkout QR codes carry opaque single-pass tokens (`CPQR.v1.*`) hashed with SHA-256 on the server and contain zero visitor PII.
