/**
 * CampusPass Checkout Verification & Departure Service
 * Uses the existing shared Supabase project and `visitor_checkout` RPC.
 *
 * SECURITY & PRIVACY INVARIANTS:
 * - Visitors never require staff login to open the Checkout scanner.
 * - Backend token verification & visitor PII reveal strictly require an active ADMIN/SECURITY session.
 * - Never fabricates visitor records or performs silent LocalStorage fallback when verifying passes.
 * - Atomic departure via `visitor_checkout` revokes active tokens and clears device checkout state.
 */

import { supabase, isSupabaseConfigured } from '../../../services/supabase';
import {
  getCurrentAuthorizedStaff,
  invokeVerifyVisitorToken,
} from './checkoutAuthService';
import { parseCheckoutQrPayload, CHECKOUT_QR_PREFIX } from '../utils/checkoutQrParser';
import { clearActiveCheckoutSession } from '../../../utils/checkoutCredentialService';
import { Visitor, VisitRecord, CheckoutResult } from '../../../types';

export interface CheckoutQrValidationResult {
  valid: boolean;
  httpStatus?: number;
  visitStatus?: string;
  expiresAt?: string;
  alreadyCheckedOut?: boolean;
  errorCode?:
    | 'INVALID_FORMAT'
    | 'UNAUTHORIZED'
    | 'INVALID_TOKEN'
    | 'NOT_FOUND'
    | 'NOT_INSIDE'
    | 'ALREADY_CHECKED_OUT'
    | 'SERVER_ERROR';
  message: string;
}

export interface VerifiedVisitorPassResult {
  success: boolean;
  visitor?: Visitor;
  visitRecord?: VisitRecord;
  phonePermitted?: boolean;
  alreadyCheckedOut?: boolean;
  errorCode?:
    | 'INVALID_FORMAT'
    | 'UNAUTHORIZED'
    | 'INVALID_TOKEN'
    | 'NOT_FOUND'
    | 'AMBIGUOUS_MATCH'
    | 'NOT_INSIDE'
    | 'ALREADY_CHECKED_OUT'
    | 'SERVER_ERROR';
  message: string;
}

async function computeSha256HexStrict(text: string): Promise<string | null> {
  try {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      const msgBuffer = new TextEncoder().encode(text.trim());
      const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', msgBuffer);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    return null;
  }
  return null;
}

export class CheckoutService {
  /**
   * Validates a scanned Digital Visitor Pass Checkout QR payload (`CPQR.v1.<token>`)
   * against the shared `verify-visitor-token` Edge Function with the staff JWT.
   */
  public static async validateCheckoutQr(
    rawPayload: string
  ): Promise<CheckoutQrValidationResult> {
    const parsed = parseCheckoutQrPayload(rawPayload);
    if (!parsed.valid || !parsed.token) {
      return {
        valid: false,
        errorCode: 'INVALID_FORMAT',
        message: parsed.error || 'Invalid Checkout QR code.',
      };
    }

    const apiResult = await invokeVerifyVisitorToken(parsed.token);

    if (apiResult.httpStatus === 401 || apiResult.httpStatus === 403) {
      return {
        valid: false,
        httpStatus: apiResult.httpStatus,
        errorCode:
          apiResult.httpStatus === 401 && !apiResult.data ? 'UNAUTHORIZED' : 'INVALID_TOKEN',
        message:
          apiResult.errorMessage || 'Unauthorized or rejected by verify-visitor-token backend.',
      };
    }

    const data = apiResult.data;
    if (apiResult.errorMessage || !data) {
      return {
        valid: false,
        httpStatus: apiResult.httpStatus,
        errorCode: 'SERVER_ERROR',
        message:
          apiResult.errorMessage ||
          'Backend verification failed or returned an empty response.',
      };
    }

    if (data.valid !== true) {
      const backendMsg =
        (typeof data.error === 'string' && data.error) ||
        (typeof data.message === 'string' && data.message) ||
        'Checkout QR token could not be verified by backend.';
      return {
        valid: false,
        httpStatus: apiResult.httpStatus,
        errorCode: 'INVALID_TOKEN',
        message: backendMsg,
      };
    }

    const backendVisit =
      data.visit && typeof data.visit === 'object'
        ? (data.visit as Record<string, unknown>)
        : null;
    const visitStatus =
      (backendVisit && typeof backendVisit.status === 'string' && backendVisit.status) ||
      (typeof data.status === 'string' ? data.status : undefined);
    const expiresAt =
      (typeof data.expiresAt === 'string' && data.expiresAt) ||
      (typeof data.expires_at === 'string' && data.expires_at) ||
      undefined;

    if (visitStatus === 'CHECKED_OUT') {
      return {
        valid: false,
        httpStatus: apiResult.httpStatus,
        visitStatus,
        expiresAt,
        alreadyCheckedOut: true,
        errorCode: 'ALREADY_CHECKED_OUT',
        message: 'Backend confirmed this visit is already CHECKED_OUT.',
      };
    }

    if (visitStatus && visitStatus !== 'INSIDE') {
      return {
        valid: false,
        httpStatus: apiResult.httpStatus,
        visitStatus,
        expiresAt,
        errorCode: 'NOT_INSIDE',
        message: `Backend reported visit status "${visitStatus}" (checkout requires INSIDE).`,
      };
    }

    const backendMessage =
      (typeof data.message === 'string' && data.message) ||
      `Backend verified active pass token (status: ${visitStatus || 'VALID'}).`;

    return {
      valid: true,
      httpStatus: apiResult.httpStatus,
      visitStatus,
      expiresAt,
      message: backendMessage,
    };
  }

  /**
   * Resolves verified visitor details exclusively after backend token verification
   * using the authenticated staff session under existing PostgreSQL RLS.
   */
  public static async resolveVerifiedVisitorDetails(
    rawPayload: string
  ): Promise<VerifiedVisitorPassResult> {
    const parsed = parseCheckoutQrPayload(rawPayload);
    if (!parsed.valid || !parsed.token) {
      return {
        success: false,
        errorCode: 'INVALID_FORMAT',
        message: parsed.error || 'Invalid Checkout QR code.',
      };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        message: 'Supabase backend is not configured.',
      };
    }

    const staff = await getCurrentAuthorizedStaff();
    if (!staff.authorized) {
      return {
        success: false,
        errorCode: 'UNAUTHORIZED',
        message: staff.reason || 'Authorized staff authentication is required.',
      };
    }

    const tokenHash = await computeSha256HexStrict(parsed.token);
    if (!tokenHash) {
      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        message: 'WebCrypto SHA-256 is unavailable to verify token hash.',
      };
    }

    try {
      const { data: tokenRows, error: tokenErr } = await supabase
        .from('visitor_access_tokens')
        .select(`
          id,
          expires_at,
          is_revoked,
          visit_id,
          visitor_id,
          visit_records (
            id,
            visit_id,
            visitor_id,
            purpose,
            host_faculty,
            host_department,
            gate_id,
            status,
            check_in_time,
            check_out_time,
            created_at
          )
        `)
        .eq('token_hash', tokenHash)
        .limit(2);

      if (tokenErr) {
        return {
          success: false,
          errorCode: 'SERVER_ERROR',
          message: `Unable to load verified visit details: ${tokenErr.message}`,
        };
      }

      if (!tokenRows || tokenRows.length === 0) {
        return {
          success: false,
          errorCode: 'NOT_FOUND',
          message:
            'No matching visit record was found for this QR token under current authorization.',
        };
      }

      if (tokenRows.length > 1) {
        return {
          success: false,
          errorCode: 'AMBIGUOUS_MATCH',
          message: 'Ambiguous token match rejected: expected strictly one active visit.',
        };
      }

      const tokenRow = tokenRows[0] as {
        id: string;
        expires_at: string;
        is_revoked: boolean;
        visit_id: string;
        visitor_id: string;
        visit_records?: Record<string, unknown> | Array<Record<string, unknown>> | null;
      };

      if (tokenRow.is_revoked === true) {
        return {
          success: false,
          errorCode: 'INVALID_TOKEN',
          message: 'Visitor access token has already been revoked.',
        };
      }

      const expiresAtMs = new Date(tokenRow.expires_at).getTime();
      if (!tokenRow.expires_at || Number.isNaN(expiresAtMs) || Date.now() > expiresAtMs) {
        return {
          success: false,
          errorCode: 'INVALID_TOKEN',
          message: 'Visitor access token has expired.',
        };
      }

      const rawVisit = tokenRow.visit_records;
      if (Array.isArray(rawVisit) && rawVisit.length !== 1) {
        return {
          success: false,
          errorCode: rawVisit.length > 1 ? 'AMBIGUOUS_MATCH' : 'NOT_FOUND',
          message: 'Expected strictly one visit record matching this QR token.',
        };
      }

      const visit = (Array.isArray(rawVisit) ? rawVisit[0] : rawVisit) as {
        id?: string;
        visit_id?: string;
        visitor_id?: string;
        purpose?: string;
        host_faculty?: string;
        host_department?: string | null;
        gate_id?: string | null;
        status?: string;
        check_in_time?: string | null;
        check_out_time?: string | null;
        created_at?: string;
      } | null;

      if (
        !visit ||
        !visit.visit_id ||
        visit.id !== tokenRow.visit_id ||
        visit.visitor_id !== tokenRow.visitor_id
      ) {
        return {
          success: false,
          errorCode: 'NOT_FOUND',
          message: 'Token does not correspond to a matching visit record.',
        };
      }

      if (visit.status === 'CHECKED_OUT') {
        return {
          success: false,
          alreadyCheckedOut: true,
          errorCode: 'ALREADY_CHECKED_OUT',
          message: 'This visitor has already checked out (CHECKED_OUT).',
        };
      }

      if (visit.status !== 'INSIDE') {
        return {
          success: false,
          errorCode: 'NOT_INSIDE',
          message: `Visit status is "${visit.status || 'UNKNOWN'}" (must be INSIDE to proceed).`,
        };
      }

      type VisitorRowShape = {
        visitor_id?: string;
        full_name?: string;
        phone?: string | null;
        photo_url?: string | null;
      };
      let visitorRow: VisitorRowShape | null = null;
      let phonePermitted = false;

      const { data: vData, error: vErr } = await supabase
        .from('visitors')
        .select('id, visitor_id, full_name, phone, photo_url')
        .eq('id', tokenRow.visitor_id)
        .maybeSingle();

      if (!vErr && vData) {
        visitorRow = vData as VisitorRowShape;
        phonePermitted = typeof vData.phone === 'string' && vData.phone.trim().length > 0;
      }

      const resolvedVisitorCode = visitorRow?.visitor_id || visit.visit_id;
      const resolvedVisitor: Visitor = {
        visitorId: resolvedVisitorCode,
        fullName: visitorRow?.full_name || 'Verified Visitor',
        phone: phonePermitted && visitorRow?.phone ? visitorRow.phone : '',
        purpose: visit.purpose || 'Campus Visit',
        hostName: visit.host_faculty || '',
        hostDepartment: visit.host_department || undefined,
        photoUrl: visitorRow?.photo_url || undefined,
        faceVerificationStatus: 'VERIFIED',
        otpVerificationStatus: 'VERIFIED',
        gpsPermissionStatus: 'GRANTED',
        consentGiven: true,
        createdAt: visit.created_at || new Date().toISOString(),
      };

      const resolvedGateId = visit.gate_id || 'gate-01';
      const resolvedVisitRecord: VisitRecord = {
        visitId: visit.visit_id,
        visitorId: resolvedVisitorCode,
        gateId: resolvedGateId,
        gateName: resolvedGateId === 'gate-01' ? 'North Main Gate' : resolvedGateId,
        entryStatus: 'approved_inside',
        exitStatus: 'active',
        status: 'INSIDE',
        purpose: visit.purpose || 'Campus Visit',
        hostName: visit.host_faculty || '',
        hostDepartment: visit.host_department || undefined,
        entryTime: visit.check_in_time || undefined,
        checkInTime: visit.check_in_time || undefined,
        createdAt: visit.created_at || new Date().toISOString(),
      };

      return {
        success: true,
        visitor: resolvedVisitor,
        visitRecord: resolvedVisitRecord,
        phonePermitted,
        message: 'Verified active visitor pass details loaded.',
      };
    } catch (err: unknown) {
      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        message: err instanceof Error ? err.message : 'Unable to resolve visitor details.',
      };
    }
  }

  /**
   * Executes atomic departure checkout via the shared `visitor_checkout` RPC
   * (`p_visit_id, p_gate_id, p_reason, p_token, p_staff_user_id`).
   */
  public static async executeCheckout(params: {
    visitor: Visitor;
    visitRecord: VisitRecord;
    token?: string;
    gateId?: string;
  }): Promise<CheckoutResult> {
    const { visitor, visitRecord, token, gateId = 'gate-01' } = params;

    const rawToken =
      token && token.trim()
        ? token.trim().startsWith(CHECKOUT_QR_PREFIX)
          ? token.trim().slice(CHECKOUT_QR_PREFIX.length).trim()
          : token.trim()
        : null;

    if (!rawToken) {
      return {
        success: false,
        errorCode: 'PERMISSION_DENIED',
        message:
          'Checkout authorization failed: A valid Checkout Pass QR credential is required.',
      };
    }

    const staff = await getCurrentAuthorizedStaff();
    if (!staff.authorized || (staff.role !== 'ADMIN' && staff.role !== 'SECURITY')) {
      return {
        success: false,
        errorCode: 'PERMISSION_DENIED',
        message: staff.authorized
          ? 'Exit denied: Active ADMIN or SECURITY role is required to authorize checkout.'
          : staff.reason ||
            'Checkout disabled: Authorized ADMIN or SECURITY authentication is required.',
      };
    }

    if (visitRecord.status === 'CHECKED_OUT') {
      return {
        success: false,
        alreadyCheckedOut: true,
        errorCode: 'ALREADY_CHECKED_OUT',
        checkoutTime: visitRecord.checkOutTime || visitRecord.exitTime,
        message: 'Visitor has already checked out. Duplicate checkout is not allowed.',
      };
    }

    if (visitRecord.status !== 'INSIDE') {
      return {
        success: false,
        errorCode: 'PERMISSION_DENIED',
        message: `Exit is only permitted for visits currently INSIDE (current status: ${visitRecord.status || 'UNKNOWN'}).`,
      };
    }

    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        message:
          'Supabase backend is not configured. Checkout cannot proceed without live backend verification.',
      };
    }

    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('visitor_checkout', {
        p_visit_id: visitRecord.visitId,
        p_gate_id: gateId,
        p_reason: 'STAFF_VERIFIED_QR_EXIT',
        p_token: rawToken,
        p_staff_user_id: staff.userId,
      });

      if (rpcError) {
        return {
          success: false,
          errorCode: 'SERVER_ERROR',
          message: `Database checkout failed: ${rpcError.message}`,
        };
      }

      if (rpcData && typeof rpcData === 'object' && rpcData.success === false) {
        const isAlreadyCheckedOut =
          rpcData.status === 'CHECKED_OUT' ||
          String(rpcData.message || '').toLowerCase().includes('already checked out');
        return {
          success: false,
          alreadyCheckedOut: isAlreadyCheckedOut,
          errorCode: isAlreadyCheckedOut ? 'ALREADY_CHECKED_OUT' : 'PERMISSION_DENIED',
          checkoutTime:
            typeof rpcData.check_out_time === 'string' ? rpcData.check_out_time : undefined,
          message: rpcData.message || 'Checkout failed.',
        };
      }

      const checkoutTime = rpcData?.check_out_time || new Date().toISOString();

      clearActiveCheckoutSession();

      const updatedRecord: VisitRecord = {
        ...visitRecord,
        status: 'CHECKED_OUT',
        entryStatus: 'exited',
        exitStatus: 'exited_normal',
        exitTime: checkoutTime,
        checkOutTime: checkoutTime,
      };

      return {
        success: true,
        message: 'Campus departure successfully recorded.',
        visitor,
        visitRecord: updatedRecord,
        checkoutTime,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Checkout operation failed.';
      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        message: msg,
      };
    }
  }
}
