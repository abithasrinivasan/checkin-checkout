import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  QrCode,
  Shield,
  Check,
  Lock,
  LogIn,
  LogOut,
  Clock,
  RefreshCw,
  User,
  Phone,
  Target,
  Calendar,
  AlertCircle,
  ArrowLeft
} from 'lucide-react';
import {
  CheckoutService,
  VerifiedVisitorPassResult
} from '../services/checkoutService';
import {
  supabase,
  AuthorizedStaffContext,
  getCurrentAuthorizedStaff
} from '../services/supabase';
import { parseCheckoutQrPayload } from '../utils/qrUrlService';
import { PassQrScanner } from '../components/PassQrScanner';
import { StaffAuthModal } from '../components/StaffAuthModal';
import { formatDateOnly, formatTimeOnly, maskPhoneNumber } from '../utils/formatters';
import { Visitor, VisitRecord } from '../types';

type CheckoutFlowStage = 'scanner' | 'visitor_details' | 'checkout_success';

interface VerifiedPassState {
  visitor: Visitor;
  visitRecord: VisitRecord;
  phonePermitted: boolean;
}

interface CompletedExitState {
  visitorName: string;
  purpose: string;
  status: string;
  checkoutTime: string;
  message: string;
}

export const CheckoutLandingPage: React.FC = () => {
  const [stage, setStage] = useState<CheckoutFlowStage>('scanner');
  const [isValidatingQr, setIsValidatingQr] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [verifiedPass, setVerifiedPass] = useState<VerifiedPassState | null>(null);
  const [completedExit, setCompletedExit] = useState<CompletedExitState | null>(null);
  const [stayConfirmed, setStayConfirmed] = useState<boolean>(false);
  const [isExecutingExit, setIsExecutingExit] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAuthQr, setPendingAuthQr] = useState<string | null>(null);
  const [staffCtx, setStaffCtx] = useState<AuthorizedStaffContext>({
    authorized: false,
    signedIn: false,
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  // Keep raw scanned QR token out of rendered JSX and persist across handler calls safely
  const verifiedQrPayloadRef = useRef<string | null>(null);
  const exitInFlightRef = useRef<boolean>(false);

  const refreshStaffSession = useCallback(async () => {
    const ctx = await getCurrentAuthorizedStaff();
    setStaffCtx(ctx);
    return ctx;
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'Scan Visitor Checkout Pass | CampusPass Checkout';
    }
    void refreshStaffSession();
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void refreshStaffSession();
    });
    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, [refreshStaffSession]);

  const resetToScanner = useCallback(() => {
    verifiedQrPayloadRef.current = null;
    exitInFlightRef.current = false;
    setStage('scanner');
    setScanError(null);
    setActionError(null);
    setStayConfirmed(false);
    setIsExecutingExit(false);
    setVerifiedPass(null);
    setCompletedExit(null);
    setPendingAuthQr(null);
  }, []);

  const verifyScannedPayloadWithBackend = useCallback(async (decodedText: string) => {
    setIsValidatingQr(true);
    setScanError(null);
    setActionError(null);
    setStayConfirmed(false);

    try {
      const validation = await CheckoutService.validateCheckoutQr(decodedText);
      if (!validation.valid) {
        verifiedQrPayloadRef.current = null;
        setScanError(validation.message || 'Backend token verification failed.');
        return;
      }

      const details: VerifiedVisitorPassResult =
        await CheckoutService.resolveVerifiedVisitorDetails(decodedText);
      if (!details.success || !details.visitor || !details.visitRecord) {
        verifiedQrPayloadRef.current = null;
        setScanError(details.message || 'Unable to load verified visitor details.');
        return;
      }

      verifiedQrPayloadRef.current = decodedText;
      setPendingAuthQr(null);
      setVerifiedPass({
        visitor: details.visitor,
        visitRecord: details.visitRecord,
        phonePermitted: Boolean(details.phonePermitted),
      });
      setStage('visitor_details');
    } catch (err: unknown) {
      verifiedQrPayloadRef.current = null;
      setScanError(
        err instanceof Error ? err.message : 'Unable to verify Visitor Pass QR with backend.'
      );
    } finally {
      setIsValidatingQr(false);
    }
  }, []);

  /**
   * Camera scanning is always open to read a visitor's Checkout QR without forcing visitor auth.
   * Once decoded, protected backend verification and EXIT require an active ADMIN or SECURITY session.
   */
  const handleQrScanned = useCallback(async (decodedText: string) => {
    const parsed = parseCheckoutQrPayload(decodedText);
    if (!parsed.valid) {
      setPendingAuthQr(null);
      setScanError(parsed.error || 'Invalid Checkout QR code.');
      return;
    }

    const latestStaff = await refreshStaffSession();
    if (!latestStaff.authorized || (latestStaff.role !== 'ADMIN' && latestStaff.role !== 'SECURITY')) {
      setPendingAuthQr(decodedText);
      setScanError(
        'Visitor QR scanned successfully. Authorized ADMIN or SECURITY sign-in is required to verify and process this pass.'
      );
      setIsAuthModalOpen(true);
      return;
    }

    await verifyScannedPayloadWithBackend(decodedText);
  }, [refreshStaffSession, verifyScannedPayloadWithBackend]);

  const handleStaffAuthenticated = useCallback(
    async (ctx: AuthorizedStaffContext) => {
      setStaffCtx(ctx);
      if (ctx.authorized && (ctx.role === 'ADMIN' || ctx.role === 'SECURITY') && pendingAuthQr) {
        const qrToVerify = pendingAuthQr;
        setPendingAuthQr(null);
        await verifyScannedPayloadWithBackend(qrToVerify);
      } else if (ctx.authorized && ctx.role !== 'ADMIN' && ctx.role !== 'SECURITY') {
        setScanError('Access denied: Active ADMIN or SECURITY role is required for visitor checkout.');
      }
    },
    [pendingAuthQr, verifyScannedPayloadWithBackend]
  );

  const handleStayIn = useCallback(() => {
    if (isExecutingExit) return;
    // Zero database mutations: preserve INSIDE status cleanly
    setActionError(null);
    setStayConfirmed(true);
  }, [isExecutingExit]);

  const handleExit = useCallback(async () => {
    if (exitInFlightRef.current || !verifiedPass) return;
    if (verifiedPass.visitRecord.status !== 'INSIDE') {
      setActionError(
        `Exit denied: visit status is already ${verifiedPass.visitRecord.status || 'CHECKED_OUT'}.`
      );
      return;
    }

    const tokenPayload = verifiedQrPayloadRef.current;
    if (!tokenPayload) {
      setActionError('Missing verified QR credential. Please rescan the visitor pass.');
      return;
    }

    exitInFlightRef.current = true;
    setIsExecutingExit(true);
    setActionError(null);
    setStayConfirmed(false);

    try {
      const result = await CheckoutService.executeCheckout({
        visitor: verifiedPass.visitor,
        visitRecord: verifiedPass.visitRecord,
        token: tokenPayload,
        gateId: verifiedPass.visitRecord.gateId || 'gate-01',
      });

      if (result.alreadyCheckedOut) {
        verifiedQrPayloadRef.current = null;
        setVerifiedPass((prev) =>
          prev
            ? {
                ...prev,
                visitRecord: {
                  ...prev.visitRecord,
                  status: 'CHECKED_OUT',
                  entryStatus: 'exited',
                  exitStatus: 'exited_normal',
                  checkOutTime: result.checkoutTime || prev.visitRecord.checkOutTime,
                },
              }
            : prev
        );
        setActionError(result.message || 'This visitor has already checked out.');
        return;
      }

      if (!result.success) {
        setActionError(result.message || 'Checkout failed. Please verify authorization and retry.');
        return;
      }

      verifiedQrPayloadRef.current = null;
      const recordedExitTime =
        result.checkoutTime || result.visitRecord?.checkOutTime || new Date().toISOString();
      setCompletedExit({
        visitorName: verifiedPass.visitor.fullName,
        purpose: verifiedPass.visitRecord.purpose || verifiedPass.visitor.purpose,
        status: 'CHECKED_OUT',
        checkoutTime: recordedExitTime,
        message: result.message || 'Campus departure successfully recorded.',
      });
      setStage('checkout_success');
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : 'Unexpected error executing visitor checkout.'
      );
    } finally {
      exitInFlightRef.current = false;
      setIsExecutingExit(false);
    }
  }, [verifiedPass]);

  // ===========================================================================
  // STAGE 3: CHECKOUT SUCCESS CONFIRMATION
  // ===========================================================================
  if (stage === 'checkout_success' && completedExit) {
    return (
      <div className="py-8 px-4 sm:px-6 max-w-md mx-auto animate-scale-in">
        <div className="apple-glass-card rounded-[24px] overflow-hidden">
          <div
            className="text-white py-3.5 px-5 flex items-center justify-between border-b border-white/35"
            style={{
              background: 'linear-gradient(90deg, #1660C8 0%, #2678EB 55%, #3B8DF6 100%)',
            }}
          >
            <div className="flex items-center space-x-2">
              <div className="w-6 h-6 rounded-lg bg-white/20 border border-white/40 flex items-center justify-center">
                <ShieldCheck className="w-3.5 h-3.5 text-white" />
              </div>
              <span className="font-bold text-sm text-white tracking-tight">
                Checkout Confirmed
              </span>
            </div>
            <span className="text-[10px] text-emerald-100 font-bold uppercase tracking-wider bg-emerald-600/40 px-2.5 py-0.5 rounded-full border border-emerald-300/50">
              {completedExit.status}
            </span>
          </div>

          <div className="p-6 sm:p-7 space-y-5 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-100/90 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto shadow-md shadow-emerald-500/15">
              <CheckCircle2 className="w-9 h-9 stroke-[2.5]" />
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl font-extrabold text-[#17243A] tracking-tight">
                Exit Confirmed
              </h2>
              <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                {completedExit.message}
              </p>
            </div>

            <div className="glass-surface-inner rounded-2xl p-4 text-left text-xs space-y-2">
              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-500">Visitor Name:</span>
                <span className="font-bold text-[#17243A]">{completedExit.visitorName}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-500">Visit Purpose:</span>
                <span className="font-semibold text-[#17243A]">{completedExit.purpose}</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
                <span className="text-slate-500">Current Status:</span>
                <span className="font-mono font-bold text-emerald-700">{completedExit.status}</span>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-slate-500">Checkout Time:</span>
                <span className="font-semibold text-[#17243A]">
                  {formatDateOnly(completedExit.checkoutTime)} • {formatTimeOnly(completedExit.checkoutTime)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={resetToScanner}
              className="liquid-btn-primary w-full py-3.5 px-5 rounded-2xl font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Scan Another Pass</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // STAGE 2: VERIFIED VISITOR DETAILS (EXIT / STAY IN — ZERO OTP)
  // ===========================================================================
  if (stage === 'visitor_details' && verifiedPass) {
    const { visitor, visitRecord, phonePermitted } = verifiedPass;
    const checkInTime = visitRecord.checkInTime || visitRecord.entryTime;
    const hostDisplay = visitRecord.hostDepartment
      ? `${visitRecord.hostName} (${visitRecord.hostDepartment})`
      : visitRecord.hostName;
    const isInside = visitRecord.status === 'INSIDE';

    return (
      <div className="py-8 px-4 sm:px-6 max-w-lg mx-auto animate-scale-in space-y-4">
        <div className="apple-glass-card rounded-[24px] overflow-hidden">
          <div
            className="text-white py-3.5 px-6 flex items-center justify-between border-b border-white/35"
            style={{
              background: 'linear-gradient(90deg, #1660C8 0%, #2678EB 55%, #3B8DF6 100%)',
            }}
          >
            <div className="flex items-center space-x-2">
              <div className="w-6 h-6 rounded-lg bg-white/20 border border-white/40 flex items-center justify-center">
                <ShieldCheck className="w-3.5 h-3.5 text-white" />
              </div>
              <span className="font-bold text-sm text-white tracking-tight">
                Verified Visitor Pass
              </span>
            </div>
            <span
              className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                isInside
                  ? 'text-emerald-100 bg-emerald-600/40 border-emerald-300/50'
                  : 'text-slate-100 bg-slate-600/40 border-slate-300/50'
              }`}
            >
              {visitRecord.status || 'INSIDE'}
            </span>
          </div>

          <div className="p-6 sm:p-7 space-y-5">
            <div className="text-center space-y-1.5">
              <div className="w-14 h-14 rounded-2xl glass-surface-inner flex items-center justify-center text-[#1769D2] mx-auto shadow-sm">
                <User className="w-7 h-7" />
              </div>
              <h2 className="text-2xl font-extrabold text-[#17243A] tracking-tight">
                {visitor.fullName}
              </h2>
              <p className="text-xs text-[#475569]">
                Pass verified by backend token check
              </p>
            </div>

            <div className="glass-surface-inner rounded-2xl p-4 sm:p-5 text-xs sm:text-sm space-y-3">
              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600 inline-flex items-center gap-2">
                  <User className="w-4 h-4 text-[#1769D2]" />
                  <span>Visitor Name</span>
                </span>
                <span className="font-bold text-[#17243A] text-right">{visitor.fullName}</span>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600 inline-flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#1769D2]" />
                  <span>Phone Number</span>
                </span>
                <span className="font-mono font-semibold text-[#17243A] text-right">
                  {phonePermitted && visitor.phone
                    ? maskPhoneNumber(visitor.phone)
                    : 'Restricted by authorization'}
                </span>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600 inline-flex items-center gap-2">
                  <Target className="w-4 h-4 text-[#6366F1]" />
                  <span>Visit Purpose</span>
                </span>
                <span className="font-semibold text-[#17243A] text-right max-w-[220px] truncate">
                  {visitRecord.purpose || visitor.purpose || 'Campus Visit'}
                </span>
              </div>

              {hostDisplay && (
                <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                  <span className="text-slate-600 inline-flex items-center gap-2">
                    <User className="w-4 h-4 text-[#1769D2]" />
                    <span>Host / Person to Meet</span>
                  </span>
                  <span className="font-semibold text-[#17243A] text-right max-w-[220px] truncate">
                    {hostDisplay}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-600 inline-flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#1769D2]" />
                  <span>Check-in Time</span>
                </span>
                <span className="font-semibold text-[#17243A] text-right">
                  {checkInTime
                    ? `${formatDateOnly(checkInTime)} • ${formatTimeOnly(checkInTime)}`
                    : 'Recorded at Gate'}
                </span>
              </div>

              <div className="flex items-center justify-between py-1">
                <span className="text-slate-600 inline-flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#1769D2]" />
                  <span>Current Visit Status</span>
                </span>
                <span
                  className={`font-mono font-bold ${
                    isInside ? 'text-emerald-700' : 'text-slate-700'
                  }`}
                >
                  {visitRecord.status || 'INSIDE'}
                </span>
              </div>
            </div>

            {stayConfirmed && (
              <div className="rounded-2xl bg-sky-50/90 border border-sky-200 p-3.5 text-xs sm:text-sm text-[#0F2C5C] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-[#1769D2] shrink-0" />
                  <span>You are still checked in.</span>
                </div>
                <button
                  type="button"
                  onClick={resetToScanner}
                  className="text-xs font-bold text-[#1769D2] underline shrink-0 cursor-pointer"
                >
                  Return to Scanner
                </button>
              </div>
            )}

            {actionError && (
              <div className="rounded-2xl bg-rose-50/90 border border-rose-200 p-3.5 text-xs sm:text-sm text-rose-900 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3.5 pt-1">
              <button
                type="button"
                onClick={handleExit}
                disabled={isExecutingExit || !isInside}
                className="liquid-btn-primary py-3.5 px-4 rounded-2xl transition-all flex flex-col items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                <span className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 text-white">
                  {isExecutingExit ? (
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                  ) : (
                    <LogOut className="w-5 h-5 text-white" />
                  )}
                  <span>{isExecutingExit ? 'CHECKING OUT...' : 'EXIT'}</span>
                </span>
                <span className="text-xs text-sky-100/95 font-medium pt-0.5">
                  Complete checkout
                </span>
              </button>

              <button
                type="button"
                onClick={handleStayIn}
                disabled={isExecutingExit}
                className="liquid-btn-secondary py-3.5 px-4 rounded-2xl transition-all flex flex-col items-center justify-center cursor-pointer disabled:opacity-50 active:scale-[0.98]"
              >
                <span className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 text-[#17243A]">
                  <Check className="w-5 h-5 text-[#1769D2]" />
                  <span>STAY IN</span>
                </span>
                <span className="text-xs text-slate-600 font-medium pt-0.5">
                  Keep INSIDE status
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={resetToScanner}
              disabled={isExecutingExit}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-slate-600 hover:text-[#17243A] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Scanner</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // STAGE 1: SCAN VISITOR CHECKOUT PASS (PRIMARY CAMERA SCANNER)
  // ===========================================================================
  const isStaffAuthorized =
    staffCtx.authorized && (staffCtx.role === 'ADMIN' || staffCtx.role === 'SECURITY');

  return (
    <>
      <div className="py-6 sm:py-8 px-3 sm:px-4 max-w-5xl mx-auto animate-scale-in space-y-4">
        {!isStaffAuthorized && (
          <div className="apple-glass-card rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start sm:items-center gap-2.5 text-[#17243A]">
              <Lock className="w-4 h-4 text-[#1769D2] shrink-0 mt-0.5 sm:mt-0" />
              <span>
                {pendingAuthQr
                  ? 'QR code read. Authorized ADMIN or SECURITY sign-in is required to verify and process this pass.'
                  : 'Camera is ready to scan visitor pass QRs. Staff authentication (ADMIN or SECURITY) is required for verification and checkout.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In as Staff</span>
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          <div className="md:col-span-7">
            <PassQrScanner
              onScanSuccess={handleQrScanned}
              externalError={scanError}
              isVerifying={isValidatingQr}
            />
          </div>

          {/* Translucent Ice-Blue Glass Information Card */}
          <div className="md:col-span-5">
            <div className="glass-card-info rounded-[24px] p-6 sm:p-7 space-y-5">
              <div className="flex items-center space-x-3">
                <div
                  className="w-10 h-10 rounded-full text-white flex items-center justify-center shadow-md shadow-[#1769D2]/25 border border-white/60"
                  style={{
                    background: 'linear-gradient(135deg, #2D80F2 0%, #4F46E5 100%)',
                  }}
                >
                  <Shield className="w-5 h-5 text-white" />
                </div>
                <h3 className="font-extrabold text-lg text-[#17243A] tracking-tight">
                  Visitor Pass QR Checkout
                </h3>
              </div>

              <div className="space-y-3.5 pt-1 text-xs sm:text-sm text-[#1E293B] font-medium">
                <div className="flex items-start space-x-3">
                  <Check className="w-4 h-4 text-[#1769D2] stroke-[3] shrink-0 mt-0.5" />
                  <span>Scan visitor-specific Checkout QR directly with the camera</span>
                </div>
                <div className="flex items-start space-x-3">
                  <Check className="w-4 h-4 text-[#1769D2] stroke-[3] shrink-0 mt-0.5" />
                  <span>Authorized staff verifies token via backend JWT check</span>
                </div>
                <div className="flex items-start space-x-3">
                  <Check className="w-4 h-4 text-[#1769D2] stroke-[3] shrink-0 mt-0.5" />
                  <span>Inspect verified visitor pass details immediately</span>
                </div>
                <div className="flex items-start space-x-3">
                  <Check className="w-4 h-4 text-[#1769D2] stroke-[3] shrink-0 mt-0.5" />
                  <span>Choose EXIT to record departure or STAY IN to keep INSIDE</span>
                </div>
              </div>

              <div className="glass-surface-inner rounded-2xl p-3.5 flex items-start gap-3 text-xs text-[#475569]">
                <div className="w-8 h-8 rounded-xl bg-indigo-50/90 border border-indigo-200/70 flex items-center justify-center shrink-0">
                  <QrCode className="w-4 h-4 text-[#6366F1]" />
                </div>
                <span className="leading-relaxed">
                  Only opaque pass tokens (<code className="font-mono font-semibold text-[#1769D2]">CPQR.v1.*</code>) are accepted. Arbitrary text or unverified visitor IDs are rejected.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <StaffAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthenticated={(ctx) => {
          void handleStaffAuthenticated(ctx);
        }}
      />
    </>
  );
};
