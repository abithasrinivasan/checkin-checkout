/**
 * CampusPass — DEVELOPMENT DEMO ONLY Checkout QR Service
 * -------------------------------------------------------------------------------------------------
 * Issues a real, short-lived, backend-registered `CPQR.v1.<token>` Checkout QR against the
 * shared Supabase test database using ONLY existing Edge Functions and hardened RPCs.
 *
 * STRICT SAFETY RULES:
 * 1. Compiled & permitted ONLY in development (`import.meta.env.DEV === true && !import.meta.env.PROD`).
 * 2. NEVER hardcodes fake tokens, NEVER bypasses backend validation, and NEVER uses real visitor PII.
 * 3. Fails closed if the shared Supabase test database is not configured.
 */

import {
  supabase,
  isSupabaseConfigured,
  getSupabaseConfigDiagnostic,
  verifySupabaseConnectionHealth,
} from './supabase';
import { CheckoutService, CheckoutQrValidationResult } from './checkoutService';
import { CHECKOUT_QR_PREFIX } from '../utils/qrUrlService';
import { Visitor, VisitRecord, CheckoutResult } from '../types';

export interface DevDemoQrBundle {
  visitorId: string;
  visitId: string;
  qrPayload: string;
  checkoutToken: string;
  expiresAt: string;
  visitor: Visitor;
  visitRecord: VisitRecord;
}

export interface DevRejectionCheckItem {
  label: string;
  payload: string;
  rejected: boolean;
  message: string;
}

export const SYNTHETIC_DEMO_VISITOR = {
  fullName: 'Demo Test Visitor (DEV)',
  phone: '+91 90000 00001',
  email: 'dev.demo.visitor@example.invalid',
  purpose: 'Development Demo QR Integration Test',
  hostName: 'Prof. Test Host (DEV)',
  hostDepartment: 'QA & Security Verification',
  gateId: 'gate-01',
  consentGiven: true,
} as const;

export function isDevDemoAllowed(): boolean {
  return import.meta.env.DEV === true && import.meta.env.PROD !== true;
}

export class DevDemoCheckoutService {
  /**
   * Provisions a synthetic test visitor + INSIDE visit + real backend checkout token
   * via the development-only backend middleware (`/__dev-demo/provision`), requiring
   * zero staff sign-in or staff credentials in visitor-facing frontend code.
   */
  public static async provisionBackendDemoCheckoutQr(): Promise<{
    success: boolean;
    bundle?: DevDemoQrBundle;
    error?: string;
  }> {
    if (!isDevDemoAllowed()) {
      return {
        success: false,
        error: 'DEVELOPMENT DEMO ONLY: Disabled outside local development mode.',
      };
    }

    if (!isSupabaseConfigured || !supabase) {
      const diag = getSupabaseConfigDiagnostic();
      return {
        success: false,
        error: `Shared Supabase test database is not configured (${diag.reason}). Supply real test project VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.`,
      };
    }

    const health = await verifySupabaseConnectionHealth();
    if (!health.ok) {
      return {
        success: false,
        error: health.message,
      };
    }

    try {
      const response = await fetch('/__dev-demo/provision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      });

      const payload = (await response.json().catch(() => null)) as {
        success?: boolean;
        bundle?: DevDemoQrBundle;
        error?: string;
      } | null;

      if (!response.ok || !payload?.success || !payload.bundle) {
        return {
          success: false,
          error:
            payload?.error ||
            `Development demo provisioning failed (HTTP ${response.status}).`,
        };
      }

      return {
        success: true,
        bundle: payload.bundle,
      };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Unexpected error creating demo checkout QR.',
      };
    }
  }

  /**
   * Verifies live backend status of a demo QR via `verify-visitor-token`.
   */
  public static async verifyLiveStatus(qrPayload: string): Promise<CheckoutQrValidationResult> {
    if (!isDevDemoAllowed()) {
      return { valid: false, errorCode: 'SERVER_ERROR', message: 'Disabled in production.' };
    }
    return CheckoutService.validateCheckoutQr(qrPayload);
  }

  /**
   * Executes real backend checkout for the demo visit and confirms post-exit replay fails.
   */
  public static async executeLiveCheckoutAndVerifyReplay(bundle: DevDemoQrBundle): Promise<{
    checkoutResult: CheckoutResult;
    replayCheck: CheckoutQrValidationResult;
  }> {
    const checkoutResult = await CheckoutService.executeCheckout({
      visitor: bundle.visitor,
      visitRecord: bundle.visitRecord,
      token: bundle.checkoutToken,
      gateId: bundle.visitRecord.gateId || 'gate-01',
    });

    const replayCheck = await CheckoutService.validateCheckoutQr(bundle.qrPayload);
    return { checkoutResult, replayCheck };
  }

  /**
   * Runs real backend validation checks against fake and invalid QR payloads.
   */
  public static async runInvalidAndFakeQrChecks(): Promise<DevRejectionCheckItem[]> {
    const candidates = [
      { label: 'Invalid plain text', payload: 'not-a-valid-checkout-qr' },
      { label: 'Web URL / signboard payload', payload: 'https://campuspass.example.invalid/checkout' },
      { label: 'Raw visitor ID', payload: 'CPV-2026-0001' },
      { label: 'Fake unissued cpchk token', payload: `${CHECKOUT_QR_PREFIX}cpchk_${'0'.repeat(64)}` },
    ];

    const results: DevRejectionCheckItem[] = [];
    for (const c of candidates) {
      const res = await CheckoutService.validateCheckoutQr(c.payload);
      results.push({
        label: c.label,
        payload: c.payload,
        rejected: res.valid === false,
        message: res.message,
      });
    }
    return results;
  }
}
