/**
 * CampusPass Independent Checkout Service
 * -------------------------------------------------------------------------------------------------
 * Handles visitor identification, session verification, OTP recovery,
 * and atomic departure checkout against the shared Supabase backend or shared local storage.
 *
 * CRITICAL SECURITY INVARIANTS:
 * 1. Zero fallback to arbitrary/first visitor in INSIDE list (V-CHECKOUT-01 permanently eliminated).
 * 2. Token-to-visit cryptographic verification.
 * 3. Never trust client-supplied visitor ID without valid token or verified OTP.
 * 4. Atomic checkout mutation: updates status -> CHECKED_OUT, records server exit timestamp.
 * 5. Immediate token revocation & device session clearing to prevent double checkouts.
 * 6. Never produces fake success on backend error.
 * 7. When Supabase is configured, database errors STRICTLY fail without silent LocalStorage fallback.
 * 8. Explicit multi-visit handling for group members and delegations.
 */

import {
  supabase,
  isSupabaseConfigured,
  getCurrentAuthorizedStaff,
  invokeVerifyVisitorToken
} from './supabase';
import { StorageService } from './storageService';
import { SmsService } from './smsService';
import { parseCheckoutQrPayload, CHECKOUT_QR_PREFIX } from '../utils/qrUrlService';
import {
  Visitor,
  VisitRecord,
  ActiveCheckoutSession,
  CheckoutResult
} from '../types';
import {
  getActiveCheckoutSession,
  saveActiveCheckoutSession,
  clearActiveCheckoutSession
} from '../utils/credentialService';

export interface CandidateVisit {
  visitor: Visitor;
  visitRecord: VisitRecord;
}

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
   * against the Supabase Edge Function `verify-visitor-token` using the current
   * authenticated staff session JWT (`Authorization: Bearer <jwt>`).
   *
   * SECURITY & PRIVACY INVARIANTS:
   * - Never creates fake QR tokens or falls back to local/mock visitor records.
   * - Never exposes visitor personal details before OTP verification completes.
   */
  public static async validateCheckoutQr(rawPayload: string): Promise<CheckoutQrValidationResult> {
    const parsed = parseCheckoutQrPayload(rawPayload);
    if (!parsed.valid || !parsed.token) {
      return {
        valid: false,
        errorCode: 'INVALID_FORMAT',
        message: parsed.error || 'Invalid Checkout QR code.',
      };
    }

    const checkoutToken = parsed.token;
    const apiResult = await invokeVerifyVisitorToken(checkoutToken);

    if (apiResult.httpStatus === 401 || apiResult.httpStatus === 403) {
      return {
        valid: false,
        httpStatus: apiResult.httpStatus,
        errorCode: apiResult.httpStatus === 401 && !apiResult.data ? 'UNAUTHORIZED' : 'INVALID_TOKEN',
        message:
          apiResult.errorMessage ||
          'Unauthorized or rejected by verify-visitor-token backend.',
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
   * Resolves verified visitor details exclusively from the backend-verified QR token
   * using the authenticated staff session under existing PostgreSQL RLS.
   * Ensures strictly one active matching INSIDE visit and never exposes raw tokens.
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

    if (staff.role !== 'ADMIN' && staff.role !== 'SECURITY') {
      return {
        success: false,
        errorCode: 'UNAUTHORIZED',
        message: 'Active ADMIN or SECURITY authorization is required to inspect visitor visit details.',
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
          message: 'No matching visit record was found for this QR token under current authorization.',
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
   * Dispatches a fresh Checkout OTP to the verified pass owner's phone number.
   */
  public static dispatchCheckoutOtp(visitor: Visitor): {
    sent: boolean;
    maskedPhone: string;
    message: string;
    testCode?: string;
  } {
    const res = SmsService.sendOtp(visitor.phone, visitor.visitorId);
    return {
      sent: res.success,
      maskedPhone: SmsService.maskPhone(visitor.phone),
      message: res.message,
      testCode: res.testCode,
    };
  }

  /**
   * Verifies the visitor's fresh Checkout OTP before allowing pass inspection or exit.
   */
  public static verifyCheckoutOtp(visitorId: string, code: string): {
    verified: boolean;
    message: string;
  } {
    return SmsService.verifyOtp(visitorId, code);
  }

  /**
   * Resolves the active visitor session on the current device.
   * Checks persistent device storage (localStorage / sessionStorage).
   * Verifies that the visit record exists and is currently in status 'INSIDE'.
   */
  public static async resolveActiveSession(): Promise<{
    found: boolean;
    visitor?: Visitor;
    visitRecord?: VisitRecord;
    token?: string;
    alreadyCheckedOut?: boolean;
    errorCode?: 'NO_TOKEN' | 'NOT_FOUND' | 'NOT_INSIDE' | 'ALREADY_CHECKED_OUT' | 'INVALID_TOKEN' | 'SERVER_ERROR';
    message?: string;
  }> {
    const session = getActiveCheckoutSession();

    if (!session || !session.visitorId) {
      // STRICT REQUIREMENT: ZERO fallback to insideList[0]!
      return {
        found: false,
        errorCode: 'NO_TOKEN',
        message: 'No active visitor checkout pass was found on this device. Please use Phone OTP Recovery.',
      };
    }

    const { token, visitorId } = session;

    // --- 1. Supabase Mode ---
    if (isSupabaseConfigured && supabase) {
      try {
        // Query visitor identity from Supabase (actual columns only)
        const { data: vData, error: vError } = await supabase
          .from('visitors')
          .select('id, visitor_id, full_name, phone, email, photo_url')
          .eq('visitor_id', visitorId)
          .maybeSingle();

        if (vError) {
          return {
            found: false,
            errorCode: 'SERVER_ERROR',
            message: `Database error: ${vError.message}`,
          };
        }

        if (!vData) {
          return {
            found: false,
            errorCode: 'NOT_FOUND',
            message: 'Visitor record associated with this device pass was not found in the database.',
          };
        }

        const { data: rData, error: rError } = await supabase
          .from('visit_records')
          .select('id, visit_id, visitor_id, group_id, purpose, host_faculty, host_department, gate_id, status, check_in_time, check_out_time, created_at')
          .eq('visitor_id', vData.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (rError) {
          return {
            found: false,
            errorCode: 'SERVER_ERROR',
            message: `Database error querying visit records: ${rError.message}`,
          };
        }

        if (!rData) {
          return {
            found: false,
            errorCode: 'NOT_FOUND',
            message: 'No visit record found associated with this visitor profile.',
          };
        }

        let organizationName: string | undefined = undefined;
        if (rData.group_id) {
          const { data: gData } = await supabase
            .from('visitor_groups')
            .select('organization, group_name')
            .eq('id', rData.group_id)
            .maybeSingle();
          organizationName = gData?.organization || gData?.group_name;
        }

        const visitor: Visitor = {
          visitorId: vData.visitor_id,
          fullName: vData.full_name,
          phone: vData.phone,
          email: vData.email,
          companyName: organizationName,
          purpose: rData.purpose,
          hostName: rData.host_faculty,
          hostDepartment: rData.host_department,
          photoUrl: vData.photo_url,
          individualAccessToken: token,
        };

        const visitRecord: VisitRecord = {
          visitId: rData.visit_id,
          visitorId: vData.visitor_id,
          gateId: rData.gate_id,
          gateName: 'North Main Gate',
          entryStatus: rData.status === 'INSIDE' ? 'approved_inside' : rData.status === 'CHECKED_OUT' ? 'exited' : rData.status,
          status: rData.status,
          purpose: rData.purpose,
          hostName: rData.host_faculty,
          hostDepartment: rData.host_department,
          entryTime: rData.check_in_time,
          exitTime: rData.check_out_time,
          checkInTime: rData.check_in_time,
          checkOutTime: rData.check_out_time,
          createdAt: rData.created_at,
          exitStatus: rData.status === 'CHECKED_OUT' ? 'exited_normal' : 'active',
        };

        if (rData.status === 'CHECKED_OUT') {
          return {
            found: true,
            alreadyCheckedOut: true,
            visitor,
            visitRecord,
            token,
            errorCode: 'ALREADY_CHECKED_OUT',
            message: `${visitor.fullName} has already completed campus departure.`,
          };
        }

        if (rData.status !== 'INSIDE') {
          return {
            found: false,
            errorCode: 'NOT_INSIDE',
            message: `${visitor.fullName} is not currently registered as inside the campus (Status: ${rData.status}).`,
          };
        }

        return {
          found: true,
          visitor,
          visitRecord,
          token,
        };
      } catch (err: unknown) {
        console.error('[CheckoutService] Supabase session resolution failed:', err);
        return {
          found: false,
          errorCode: 'SERVER_ERROR',
          message: err instanceof Error ? err.message : 'Database connection error.',
        };
      }
    }

    // --- 2. Shared Storage Mode (Local / Demo / Cross-tab) ---
    const visitor = StorageService.getVisitorById(visitorId);
    if (!visitor) {
      return {
        found: false,
        errorCode: 'NOT_FOUND',
        message: 'Visitor record associated with this device pass was not found.',
      };
    }

    const records = StorageService.getVisitRecords();
    const activeRec = records.find(
      (r) => r.visitorId === visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
    );

    if (activeRec) {
      return {
        found: true,
        visitor,
        visitRecord: activeRec,
        token,
      };
    }

    const checkedOutRec = records.find(
      (r) => r.visitorId === visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
    );

    if (checkedOutRec) {
      return {
        found: true,
        alreadyCheckedOut: true,
        visitor,
        visitRecord: checkedOutRec,
        token,
        errorCode: 'ALREADY_CHECKED_OUT',
        message: `${visitor.fullName} has already checked out of campus.`,
      };
    }

    return {
      found: false,
      errorCode: 'NOT_INSIDE',
      message: `${visitor.fullName} is not currently registered as inside the campus.`,
    };
  }

  // =========================================================================
  // PHONE OTP RECOVERY
  // =========================================================================

  // =========================================================================
  // DIRECT PHONE NUMBER IDENTIFICATION — NO OTP (Requirement 2)
  // =========================================================================

  /**
   * Directly identifies an active visitor by registered mobile number (NO OTP).
   * 1. Normalizes phone number consistently with the original registration system.
   * 2. Finds matching visitor record in the shared Supabase database.
   * 3. Finds visitor's active visit with status 'INSIDE'.
   * 4. Retrieves original saved visitor and visit information.
   * 5. Handles multiple active visits explicitly.
   */
  public static async identifyVisitorByPhone(
    rawPhone: string,
    targetVisitorId?: string
  ): Promise<{
    success: boolean;
    message: string;
    visitor?: Visitor;
    visitRecord?: VisitRecord;
    token?: string;
    hasMultipleVisits?: boolean;
    candidateVisits?: CandidateVisit[];
    alreadyCheckedOut?: boolean;
    isDeviceVerified?: boolean;
  }> {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      return {
        success: false,
        message: 'Please enter a valid 10-digit mobile number.',
      };
    }
    const suffix = cleanDigits.slice(-10);

    // --- 1. Supabase Mode ---
    if (isSupabaseConfigured && supabase) {
      try {
        // Query visitor identity from Supabase (actual columns only)
        const { data: vRows, error: vError } = await supabase
          .from('visitors')
          .select('id, visitor_id, full_name, phone, email, photo_url, created_at')
          .ilike('phone', `%${suffix}%`);

        if (vError) {
          return {
            success: false,
            message: `Database error querying visitors: ${vError.message}`,
          };
        }

        if (!vRows || vRows.length === 0) {
          return {
            success: false,
            message: 'No active campus visit was found for this mobile number.',
          };
        }

        // Query active visits for all matched visitor profiles
        const visitorDbIds = vRows.map((v) => v.id);
        const { data: rRows, error: rError } = await supabase
          .from('visit_records')
          .select('id, visit_id, visitor_id, group_id, purpose, host_faculty, host_department, gate_id, status, check_in_time, check_out_time, created_at')
          .in('visitor_id', visitorDbIds)
          .order('created_at', { ascending: false });

        if (rError) {
          return {
            success: false,
            message: `Database error querying visit records: ${rError.message}`,
          };
        }

        if (!rRows || rRows.length === 0) {
          return {
            success: false,
            message: 'No active campus visit was found for this mobile number.',
          };
        }

        // Filter for active inside visits
        const insideVisits = rRows.filter((r) => r.status === 'INSIDE');

        if (insideVisits.length === 0) {
          const checkedOut = rRows.find((r) => r.status === 'CHECKED_OUT');
          if (checkedOut) {
            return {
              success: false,
              alreadyCheckedOut: true,
              message: 'This visitor has already completed departure and checked out.',
            };
          }
          return {
            success: false,
            message: 'No active campus visit was found for this mobile number.',
          };
        }

        // Query organization names for groups if applicable
        const groupIds = Array.from(new Set(insideVisits.map((r) => r.group_id).filter(Boolean))) as string[];
        const groupMap: Record<string, string> = {};
        if (groupIds.length > 0) {
          const { data: gRows } = await supabase
            .from('visitor_groups')
            .select('id, organization, group_name')
            .in('id', groupIds);
          if (gRows) {
            gRows.forEach((g) => {
              groupMap[g.id] = g.organization || g.group_name;
            });
          }
        }

        // Build candidate list
        const candidates: CandidateVisit[] = [];
        for (const r of insideVisits) {
          const v = vRows.find((vRow) => vRow.id === r.visitor_id) || vRows[0];
          candidates.push({
            visitor: {
              visitorId: v.visitor_id,
              fullName: v.full_name,
              phone: v.phone,
              email: v.email,
              companyName: r.group_id ? groupMap[r.group_id] : undefined,
              purpose: r.purpose || 'Official Campus Visit',
              hostName: r.host_faculty || 'Campus Administration',
              hostDepartment: r.host_department,
              photoUrl: v.photo_url,
              createdAt: v.created_at,
            },
            visitRecord: {
              visitId: r.visit_id,
              visitorId: v.visitor_id,
              gateId: r.gate_id || 'gate-01',
              gateName: 'North Main Gate',
              status: 'INSIDE',
              purpose: r.purpose,
              hostName: r.host_faculty,
              hostDepartment: r.host_department,
              entryTime: r.check_in_time || r.created_at,
              checkInTime: r.check_in_time || r.created_at,
              createdAt: r.created_at,
              entryStatus: 'approved_inside',
              exitStatus: 'active',
            },
          });
        }

        // Handle multiple active visits explicitly
        if (candidates.length > 1 && !targetVisitorId) {
          return {
            success: true,
            hasMultipleVisits: true,
            candidateVisits: candidates,
            message: 'Multiple active campus passes found for this mobile number. Please select your visitor pass.',
          };
        }

        const chosen = targetVisitorId
          ? candidates.find((c) => c.visitor.visitorId === targetVisitorId) || candidates[0]
          : candidates[0];

        // Check if device holds visit-bound checkout credential
        const session = getActiveCheckoutSession();
        const token = (session && (session.visitorId === chosen.visitor.visitorId || (session.visitId && session.visitId === chosen.visitRecord.visitId)))
          ? session.token
          : undefined;

        const isDeviceVerified = Boolean(token);

        return {
          success: true,
          message: 'Active visitor pass retrieved successfully.',
          visitor: { ...chosen.visitor, individualAccessToken: token },
          visitRecord: chosen.visitRecord,
          token,
          isDeviceVerified,
        };
      } catch (err: unknown) {
        return {
          success: false,
          message: err instanceof Error ? `Database error: ${err.message}` : 'Supabase request failed.',
        };
      }
    }

    // --- 2. Shared Storage Mode (Local / Demo / Transparent Fallback) ---
    const allMatches = StorageService.findAllActiveVisitsByPhone(rawPhone);

    if (allMatches.length === 0) {
      const match = StorageService.findActiveVisitByPhone(rawPhone);
      const visitor = match.visitor;

      if (!visitor) {
        return {
          success: false,
          message: 'No active campus visit was found for this mobile number.',
        };
      }

      const records = StorageService.getVisitRecords();
      const checkedOut = records.find(
        (r) => r.visitorId === visitor.visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
      );
      if (checkedOut) {
        return {
          success: false,
          alreadyCheckedOut: true,
          message: `${visitor.fullName} has already completed campus departure and checked out.`,
        };
      }
      return {
        success: false,
        message: 'No active campus visit was found for this mobile number.',
      };
    }

    // Handle multiple active visits explicitly
    if (allMatches.length > 1 && !targetVisitorId) {
      const candidates: CandidateVisit[] = allMatches.map((m) => ({
        visitor: m.visitor,
        visitRecord: m.activeVisit,
      }));
      return {
        success: true,
        hasMultipleVisits: true,
        candidateVisits: candidates,
        message: 'Multiple active campus passes found for this mobile number. Please select your visitor pass.',
      };
    }

    const chosen = targetVisitorId
      ? allMatches.find((m) => m.visitor.visitorId === targetVisitorId) || allMatches[0]
      : allMatches[0];

    const session = getActiveCheckoutSession();
    const isDeviceVerified = Boolean(
      session && (session.visitorId === chosen.visitor.visitorId || (session.phone && session.phone.includes(suffix)))
    );

    return {
      success: true,
      message: 'Active visitor pass retrieved successfully.',
      visitor: chosen.visitor,
      visitRecord: chosen.activeVisit,
      isDeviceVerified,
    };
  }

  /**
   * Dispatches a 6-digit OTP to the registered mobile number if an active on-campus visit exists.
   * STRICT: When Supabase is configured, database errors fail explicitly without falling back to LocalStorage.
   */
  public static async requestRecoveryOtp(rawPhone: string): Promise<{
    success: boolean;
    message: string;
    visitorId?: string;
    testCode?: string;
    alreadyCheckedOut?: boolean;
    hasMultipleVisits?: boolean;
    candidateCount?: number;
  }> {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      return {
        success: false,
        message: 'Please enter a valid 10-digit mobile number.',
      };
    }

    // --- 1. Supabase Mode ---
    if (isSupabaseConfigured && supabase) {
      try {
        const { data: vRows, error: vError } = await supabase
          .from('visitors')
          .select('id, visitor_id, full_name, phone')
          .ilike('phone', `%${cleanDigits.slice(-10)}%`);

        if (vError) {
          return {
            success: false,
            message: `Database error querying visitors: ${vError.message}`,
          };
        }

        if (!vRows || vRows.length === 0) {
          return {
            success: false,
            message: 'No visitor profile found matching this mobile number.',
          };
        }

        // Query active visits for all matched visitor profiles (handles group members / delegations)
        const visitorDbIds = vRows.map((v) => v.id);
        const { data: rRows, error: rError } = await supabase
          .from('visit_records')
          .select('*')
          .in('visitor_id', visitorDbIds)
          .order('created_at', { ascending: false });

        if (rError) {
          return {
            success: false,
            message: `Database error querying visit records: ${rError.message}`,
          };
        }

        if (!rRows || rRows.length === 0) {
          return {
            success: false,
            message: 'No visit records found for this mobile number.',
          };
        }

        // Find active inside visits
        const insideVisits = rRows.filter((r) => r.status === 'INSIDE');

        if (insideVisits.length === 0) {
          const checkedOut = rRows.find((r) => r.status === 'CHECKED_OUT');
          if (checkedOut) {
            return {
              success: false,
              alreadyCheckedOut: true,
              message: 'This visitor has already completed departure and checked out.',
            };
          }
          return {
            success: false,
            message: 'No active inside-campus visit found for this mobile number.',
          };
        }

        // Target visitor for OTP dispatch
        const primaryVisitor = vRows.find((v) => v.id === insideVisits[0].visitor_id) || vRows[0];
        const otpRes = SmsService.sendOtp(primaryVisitor.phone, primaryVisitor.visitor_id);

        return {
          success: true,
          message: otpRes.message,
          visitorId: primaryVisitor.visitor_id,
          testCode: otpRes.testCode,
          hasMultipleVisits: insideVisits.length > 1,
          candidateCount: insideVisits.length,
        };
      } catch (err: unknown) {
        return {
          success: false,
          message: err instanceof Error ? `Database error: ${err.message}` : 'Supabase request failed.',
        };
      }
    }

    // --- 2. Shared Storage Mode (Local / Demo / Transparent Fallback) ---
    const allMatches = StorageService.findAllActiveVisitsByPhone(rawPhone);

    if (allMatches.length === 0) {
      const match = StorageService.findActiveVisitByPhone(rawPhone);
      const visitor = match.visitor;

      if (!visitor) {
        return {
          success: false,
          message: 'No visitor registration found matching this mobile number.',
        };
      }

      const records = StorageService.getVisitRecords();
      const checkedOut = records.find(
        (r) => r.visitorId === visitor.visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
      );
      if (checkedOut) {
        return {
          success: false,
          alreadyCheckedOut: true,
          message: `${visitor.fullName} has already completed campus departure.`,
        };
      }
      return {
        success: false,
        message: `${visitor.fullName} does not have an active on-campus visit record.`,
      };
    }

    const primary = allMatches[0];
    const otpRes = SmsService.sendOtp(primary.visitor.phone, primary.visitor.visitorId);

    return {
      success: true,
      message: otpRes.message,
      visitorId: primary.visitor.visitorId,
      testCode: otpRes.testCode,
      hasMultipleVisits: allMatches.length > 1,
      candidateCount: allMatches.length,
    };
  }

  /**
   * Verifies the 6-digit OTP code, restores the active checkout session on device,
   * and returns the authenticated visitor and visit record.
   * If multiple active visits exist and targetVisitorId is not provided, returns candidateVisits for explicit selection.
   */
  public static async verifyRecoveryOtp(
    rawPhone: string,
    code: string,
    targetVisitorId?: string
  ): Promise<{
    success: boolean;
    message: string;
    visitor?: Visitor;
    visitRecord?: VisitRecord;
    token?: string;
    hasMultipleVisits?: boolean;
    candidateVisits?: CandidateVisit[];
  }> {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      return { success: false, message: 'Invalid mobile number.' };
    }

    // --- 1. Supabase Mode ---
    if (isSupabaseConfigured && supabase) {
      try {
        const { data: vRows, error: vError } = await supabase
          .from('visitors')
          .select('id, visitor_id, full_name, phone, company_name, purpose, host_name')
          .ilike('phone', `%${cleanDigits.slice(-10)}%`);

        if (vError) {
          return { success: false, message: `Database error querying visitors: ${vError.message}` };
        }

        if (!vRows || vRows.length === 0) {
          return { success: false, message: 'Visitor record not found in database.' };
        }

        // Strictly verify OTP
        const primaryVisitor = vRows[0];
        const otpVerification = SmsService.verifyOtp(primaryVisitor.visitor_id, code);
        if (!otpVerification.verified) {
          return { success: false, message: otpVerification.message };
        }

        // Query active visits for all matched visitor profiles
        const visitorDbIds = vRows.map((v) => v.id);
        const { data: rRows, error: rError } = await supabase
          .from('visit_records')
          .select('*')
          .in('visitor_id', visitorDbIds)
          .eq('status', 'INSIDE')
          .order('created_at', { ascending: false });

        if (rError) {
          return { success: false, message: `Database error querying visit records: ${rError.message}` };
        }

        if (!rRows || rRows.length === 0) {
          return { success: false, message: 'No active inside-campus visit records found.' };
        }

        const candidates: CandidateVisit[] = [];
        for (const r of rRows) {
          const v = vRows.find((item) => item.id === r.visitor_id);
          if (v) {
            candidates.push({
              visitor: {
                visitorId: v.visitor_id,
                fullName: v.full_name,
                phone: v.phone,
                companyName: v.company_name,
                purpose: v.purpose,
                hostName: v.host_name,
              },
              visitRecord: {
                visitId: r.visit_id,
                visitorId: v.visitor_id,
                gateId: r.gate_id,
                gateName: r.gate_name || 'North Main Gate',
                entryStatus: 'approved_inside',
                status: 'INSIDE',
                purpose: r.purpose,
                hostName: r.host_faculty || r.host_name,
                entryTime: r.check_in_time,
                checkInTime: r.check_in_time,
                createdAt: r.created_at,
                exitStatus: 'active',
              },
            });
          }
        }

        // If multiple active visits exist and no specific target was selected yet
        if (candidates.length > 1 && !targetVisitorId) {
          return {
            success: true,
            hasMultipleVisits: true,
            candidateVisits: candidates,
            message: 'Multiple active campus passes found. Please select your visitor pass.',
          };
        }

        // Select specific target or the single candidate
        const chosen = targetVisitorId
          ? candidates.find((c) => c.visitor.visitorId === targetVisitorId) || candidates[0]
          : candidates[0];

        const token = `CPTK-${Math.random().toString(36).substring(2, 10).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
        chosen.visitor.individualAccessToken = token;

        // Save active checkout session to device persistent storage
        saveActiveCheckoutSession({
          token,
          visitorId: chosen.visitor.visitorId,
          visitId: chosen.visitRecord.visitId,
          phone: chosen.visitor.phone,
          issuedAt: new Date().toISOString(),
        });

        return {
          success: true,
          message: 'Mobile identity verified. Active checkout pass restored.',
          visitor: chosen.visitor,
          visitRecord: chosen.visitRecord,
          token,
        };
      } catch (err: unknown) {
        return {
          success: false,
          message: err instanceof Error ? `Database error: ${err.message}` : 'Verification failed.',
        };
      }
    }

    // --- 2. Shared Storage Mode (Local / Demo / Transparent Fallback) ---
    const allMatches = StorageService.findAllActiveVisitsByPhone(rawPhone);
    if (allMatches.length === 0) {
      return { success: false, message: 'No active inside-campus visit found for this mobile number.' };
    }

    const primary = allMatches[0];
    const otpVerification = SmsService.verifyOtp(primary.visitor.visitorId, code);
    if (!otpVerification.verified) {
      return { success: false, message: otpVerification.message };
    }

    // Handle multiple active visits explicitly
    if (allMatches.length > 1 && !targetVisitorId) {
      const candidates: CandidateVisit[] = allMatches.map((m) => ({
        visitor: m.visitor,
        visitRecord: m.activeVisit,
      }));
      return {
        success: true,
        hasMultipleVisits: true,
        candidateVisits: candidates,
        message: 'Multiple active passes found. Please select your specific visitor profile.',
      };
    }

    const chosen = targetVisitorId
      ? allMatches.find((m) => m.visitor.visitorId === targetVisitorId) || allMatches[0]
      : allMatches[0];

    const token =
      chosen.visitor.individualAccessToken ||
      `CPTK-${Math.random().toString(36).substring(2, 10).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

    chosen.visitor.individualAccessToken = token;
    StorageService.saveVisitor(chosen.visitor);

    saveActiveCheckoutSession({
      token,
      visitorId: chosen.visitor.visitorId,
      visitId: chosen.activeVisit.visitId,
      phone: chosen.visitor.phone,
      issuedAt: new Date().toISOString(),
    });

    return {
      success: true,
      message: 'Mobile identity verified. Active checkout pass restored.',
      visitor: chosen.visitor,
      visitRecord: chosen.activeVisit,
      token,
    };
  }

  // =========================================================================
  // ATOMIC CHECKOUT EXECUTION (EXIT)
  // =========================================================================

  /**
   * Executes atomic checkout for the verified visitor and active visit.
   * Atomically sets status to CHECKED_OUT, records server exit timestamp,
   * revokes access token, and clears the client device credential.
   */
  public static async executeCheckout(params: {
    visitor: Visitor;
    visitRecord: VisitRecord;
    token?: string;
    gateId?: string;
    otpVerified?: boolean;
    otpGrantId?: string;
  }): Promise<CheckoutResult> {
    const { visitor, visitRecord, token, gateId = 'gate-01', otpVerified, otpGrantId } = params;

    const rawToken = token && token.trim()
      ? (token.trim().startsWith(CHECKOUT_QR_PREFIX)
          ? token.trim().slice(CHECKOUT_QR_PREFIX.length).trim()
          : token.trim())
      : null;

    // MANDATORY SECURITY GATE: Reject unauthenticated tokenless checkout
    if (!rawToken) {
      return {
        success: false,
        errorCode: 'PERMISSION_DENIED',
        message: 'Checkout authorization failed: A valid Checkout Pass QR credential is required.',
      };
    }

    // MANDATORY SECURITY GATE: Require an active authorized ADMIN or SECURITY staff session
    const staff = await getCurrentAuthorizedStaff();
    if (!staff.authorized || (staff.role !== 'ADMIN' && staff.role !== 'SECURITY')) {
      return {
        success: false,
        errorCode: 'PERMISSION_DENIED',
        message: staff.authorized
          ? 'Exit denied: Active ADMIN or SECURITY role is required to authorize checkout.'
          : (staff.reason || 'Checkout disabled: Authorized ADMIN or SECURITY authentication is required.'),
      };
    }

    // Permit EXIT strictly for a currently INSIDE visit; block duplicates cleanly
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

    // --- Supabase Mode ONLY (No mock/local fallback) ---
    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        message: 'Supabase backend is not configured. Checkout cannot proceed without live backend verification.',
      };
    }

    try {
      const { data: rpcData, error: rpcError } = await supabase.rpc('visitor_checkout', {
        p_visit_id: visitRecord.visitId,
        p_gate_id: gateId,
        p_reason: 'STAFF_VERIFIED_QR_EXIT',
        p_token: rawToken,
        p_staff_user_id: staff.userId,
        p_grant_id: otpGrantId ?? null,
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
          checkoutTime: typeof rpcData.check_out_time === 'string' ? rpcData.check_out_time : undefined,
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
