import { defineConfig, loadEnv, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import os from 'os';
import { createClient } from '@supabase/supabase-js';
import type { IncomingMessage, ServerResponse } from 'http';

function getLocalLanIp(): string {
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (net.family === 'IPv4' && !net.internal) {
          return net.address;
        }
      }
    }
  } catch (e) {
    console.warn('[ViteConfig] Could not inspect network interfaces:', e);
  }
  return '192.168.0.3';
}

const activeLanIp = getLocalLanIp();

const SYNTHETIC_DEMO_VISITOR = {
  fullName: 'Demo Test Visitor (DEV)',
  phone: '+91 90000 00001',
  email: 'dev.demo.visitor@example.invalid',
  purpose: 'Development Demo QR Integration Test',
  hostName: 'Prof. Test Host (DEV)',
  hostDepartment: 'QA & Security Verification',
  gateId: 'gate-01',
  consentGiven: true,
} as const;

const AUTHORIZED_STAFF_ROLES = new Set(['ADMIN', 'SECURITY', 'STAFF']);

const normalizeEnv = (val: string | undefined): string =>
  (val || '').trim().replace(/^["']|["']$/g, '').trim();

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readBoundedBody(req: IncomingMessage, maxBytes = 4096): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk: Buffer | string) => {
      body += chunk.toString();
      if (Buffer.byteLength(body, 'utf8') > maxBytes) {
        reject(new Error('BODY_TOO_LARGE'));
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function devDemoProvisionPlugin(lanIp: string): Plugin {
  return {
    name: 'campuspass-dev-demo-provision',
    apply: 'serve',
    configureServer(server) {
      // Hard guard: never register outside active Vite dev server
      if (server.config.command !== 'serve' || process.env.NODE_ENV === 'production') {
        return;
      }

      server.middlewares.use('/__dev-demo/provision', async (req, res, next) => {
        if (!req.url || (req.url !== '/' && req.url !== '')) {
          next();
          return;
        }

        if (req.method !== 'POST') {
          sendJson(res, 405, {
            success: false,
            error: 'Method not allowed. Use POST on /__dev-demo/provision.',
          });
          return;
        }

        const env = loadEnv(server.config.mode, server.config.envDir || process.cwd(), '');
        const devPort = String(server.config.server.port || 5174);
        const configuredLan = normalizeEnv(env.VITE_LAN_IP);

        // 1. Validate Host and Origin/Sec-Fetch-Site to block unauthorized cross-origin requests
        const allowedHosts = new Set([
          `localhost:${devPort}`,
          `127.0.0.1:${devPort}`,
          `${lanIp}:${devPort}`,
          ...(configuredLan ? [`${configuredLan}:${devPort}`] : []),
        ]);
        const allowedOrigins = new Set(Array.from(allowedHosts).map((h) => `http://${h}`));

        const reqHost = String(req.headers.host || '').trim().toLowerCase();
        if (!reqHost || !allowedHosts.has(reqHost)) {
          sendJson(res, 403, {
            success: false,
            error: 'Forbidden: Untrusted host for development demo endpoint.',
          });
          return;
        }

        const reqOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '').toLowerCase();
        if (reqOrigin && !allowedOrigins.has(reqOrigin)) {
          sendJson(res, 403, {
            success: false,
            error: 'Forbidden: Cross-origin requests to /__dev-demo/provision are not allowed.',
          });
          return;
        }

        const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
        if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
          sendJson(res, 403, {
            success: false,
            error: 'Forbidden: Cross-site request blocked.',
          });
          return;
        }

        // 2. Explicit opt-in dev gate + anti-leakage checks
        if (normalizeEnv(env.DEV_DEMO_ENABLED) !== 'true') {
          sendJson(res, 503, {
            success: false,
            error:
              'DEV DEMO provisioning is disabled. Set DEV_DEMO_ENABLED=true (without VITE_ prefix) in .env.local and restart Vite.',
          });
          return;
        }

        if (
          env.VITE_DEV_DEMO_STAFF_EMAIL ||
          env.VITE_DEV_DEMO_STAFF_PASSWORD ||
          env.VITE_SUPABASE_SERVICE_ROLE_KEY
        ) {
          sendJson(res, 500, {
            success: false,
            error:
              'SECURITY VIOLATION: Privileged credentials must never use a VITE_ prefix.',
          });
          return;
        }

        // 3. Reject arbitrary visitor payloads; accept empty body or {} only
        try {
          const rawBody = (await readBoundedBody(req)).trim();
          if (rawBody) {
            const parsed = JSON.parse(rawBody);
            if (
              !parsed ||
              typeof parsed !== 'object' ||
              Array.isArray(parsed) ||
              Object.keys(parsed).length > 0
            ) {
              sendJson(res, 400, {
                success: false,
                error:
                  'Arbitrary visitor payloads are rejected. Demo provisioning uses a fixed synthetic test visitor only.',
              });
              return;
            }
          }
        } catch (bodyErr: unknown) {
          const isTooLarge = bodyErr instanceof Error && bodyErr.message === 'BODY_TOO_LARGE';
          sendJson(res, isTooLarge ? 413 : 400, {
            success: false,
            error: 'Invalid or oversized request payload.',
          });
          return;
        }

        // 4. Verify exact allowed development/test Supabase project before provisioning
        const supabaseUrl = normalizeEnv(env.VITE_SUPABASE_URL).replace(/\/+$/, '');
        const supabaseAnonKey = normalizeEnv(env.VITE_SUPABASE_ANON_KEY);
        const allowedSupabaseUrl = normalizeEnv(env.DEV_DEMO_ALLOWED_SUPABASE_URL).replace(/\/+$/, '');

        if (!supabaseUrl || !supabaseAnonKey) {
          sendJson(res, 503, {
            success: false,
            error: 'Shared Supabase test database credentials are not configured in .env.local.',
          });
          return;
        }

        if (!allowedSupabaseUrl || allowedSupabaseUrl !== supabaseUrl) {
          sendJson(res, 403, {
            success: false,
            error:
              'Supabase project is not explicitly allowlisted for demo provisioning. Set DEV_DEMO_ALLOWED_SUPABASE_URL to match your test VITE_SUPABASE_URL.',
          });
          return;
        }

        // 5. Server-only test staff authentication (never sent to or exposed in frontend)
        const staffEmail = normalizeEnv(env.DEV_DEMO_STAFF_EMAIL);
        const staffPassword = normalizeEnv(env.DEV_DEMO_STAFF_PASSWORD);
        if (!staffEmail || !staffPassword) {
          sendJson(res, 503, {
            success: false,
            error:
              'Server-side DEV_DEMO_STAFF_EMAIL and DEV_DEMO_STAFF_PASSWORD must be configured in .env.local (without VITE_ prefix).',
          });
          return;
        }

        const sb = createClient(supabaseUrl, supabaseAnonKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        try {
          const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
            email: staffEmail,
            password: staffPassword,
          });
          const staffAccessToken = authData?.session?.access_token;
          const staffUser = authData?.user;
          if (authErr || !staffAccessToken || !staffUser) {
            sendJson(res, 401, {
              success: false,
              error: `Server-side test staff authentication failed: ${authErr?.message || 'no session returned'}.`,
            });
            return;
          }

          const { data: profile, error: profileErr } = await sb
            .from('profiles')
            .select('id, role, is_active')
            .eq('id', staffUser.id)
            .maybeSingle();

          const staffRole = typeof profile?.role === 'string' ? profile.role.toUpperCase() : '';
          if (
            profileErr ||
            !profile ||
            profile.is_active !== true ||
            !AUTHORIZED_STAFF_ROLES.has(staffRole)
          ) {
            sendJson(res, 403, {
              success: false,
              error:
                'Configured DEV_DEMO_STAFF account does not hold an active ADMIN, SECURITY, or STAFF profile role.',
            });
            return;
          }

          // 6. Execute full authorized lifecycle: register-visitor -> approve_visitor -> check_in_visitor -> verify-visitor-token
          const regRes = await fetch(`${supabaseUrl}/functions/v1/register-visitor`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${staffAccessToken}`,
            },
            body: JSON.stringify(SYNTHETIC_DEMO_VISITOR),
          });
          const regData = (await regRes.json().catch(() => null)) as Record<string, unknown> | null;
          if (
            !regRes.ok ||
            !regData ||
            regData.success !== true ||
            typeof regData.visitId !== 'string' ||
            typeof regData.visitorId !== 'string' ||
            typeof regData.checkoutToken !== 'string'
          ) {
            sendJson(res, 502, {
              success: false,
              error:
                (typeof regData?.error === 'string' && regData.error) ||
                `register-visitor failed with HTTP ${regRes.status}.`,
            });
            return;
          }

          const { data: approveData, error: approveErr } = await sb.rpc('approve_visitor', {
            p_visit_id: regData.visitId,
            p_decision: 'APPROVED',
            p_officer_notes: 'DEVELOPMENT DEMO ONLY test approval',
          });
          if (approveErr || (approveData && approveData.success === false)) {
            sendJson(res, 502, {
              success: false,
              error:
                approveErr?.message ||
                approveData?.message ||
                'approve_visitor RPC failed for synthetic test visit.',
            });
            return;
          }

          const { data: checkInData, error: checkInErr } = await sb.rpc('check_in_visitor', {
            p_visit_id: regData.visitId,
            p_gate_id: SYNTHETIC_DEMO_VISITOR.gateId,
            p_guard_notes: 'DEVELOPMENT DEMO ONLY physical check-in',
          });
          if (checkInErr || (checkInData && checkInData.success === false)) {
            sendJson(res, 502, {
              success: false,
              error:
                checkInErr?.message ||
                checkInData?.message ||
                'check_in_visitor RPC failed for synthetic test visit.',
            });
            return;
          }

          const verifyRes = await fetch(`${supabaseUrl}/functions/v1/verify-visitor-token`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: supabaseAnonKey,
              Authorization: `Bearer ${staffAccessToken}`,
              Origin: `http://localhost:${devPort}`,
            },
            body: JSON.stringify({ token: regData.checkoutToken }),
          });
          const verifyData = (await verifyRes.json().catch(() => null)) as Record<string, unknown> | null;
          if (!verifyRes.ok || !verifyData || verifyData.valid !== true) {
            sendJson(res, 502, {
              success: false,
              error:
                (typeof verifyData?.error === 'string' && verifyData.error) ||
                `verify-visitor-token failed to confirm INSIDE status (HTTP ${verifyRes.status}).`,
            });
            return;
          }

          const qrPayload = `CPQR.v1.${regData.checkoutToken}`;
          const expiresAt =
            (typeof verifyData.expiresAt === 'string' && verifyData.expiresAt) ||
            (typeof regData.expiresAt === 'string' && regData.expiresAt) ||
            new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

          sendJson(res, 200, {
            success: true,
            bundle: {
              visitorId: regData.visitorId,
              visitId: regData.visitId,
              qrPayload,
              checkoutToken: regData.checkoutToken,
              expiresAt,
              visitor: {
                visitorId: regData.visitorId,
                fullName: SYNTHETIC_DEMO_VISITOR.fullName,
                phone: SYNTHETIC_DEMO_VISITOR.phone,
                email: SYNTHETIC_DEMO_VISITOR.email,
                purpose: SYNTHETIC_DEMO_VISITOR.purpose,
                hostName: SYNTHETIC_DEMO_VISITOR.hostName,
                hostDepartment: SYNTHETIC_DEMO_VISITOR.hostDepartment,
                checkoutQrToken: regData.checkoutToken,
              },
              visitRecord: {
                visitId: regData.visitId,
                visitorId: regData.visitorId,
                gateId: SYNTHETIC_DEMO_VISITOR.gateId,
                gateName: 'North Main Gate',
                entryStatus: 'approved_inside',
                exitStatus: 'active',
                status: 'INSIDE',
                purpose: SYNTHETIC_DEMO_VISITOR.purpose,
                hostName: SYNTHETIC_DEMO_VISITOR.hostName,
                hostDepartment: SYNTHETIC_DEMO_VISITOR.hostDepartment,
                createdAt: new Date().toISOString(),
              },
            },
          });
        } catch (err: unknown) {
          sendJson(res, 500, {
            success: false,
            error: err instanceof Error ? err.message : 'Unexpected dev demo provisioning error.',
          });
        } finally {
          await sb.auth.signOut().catch(() => {});
        }
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), devDemoProvisionPlugin(activeLanIp)],
  server: {
    host: '0.0.0.0', // Accessible to mobile smartphones on the same Wi-Fi / local network
    port: 5174,
  },
  define: {
    __APP_LAN_IP__: JSON.stringify(activeLanIp),
  },
});
