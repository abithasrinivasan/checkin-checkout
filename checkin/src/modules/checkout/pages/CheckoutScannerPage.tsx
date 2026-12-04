import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
  User,
  Phone,
  Target,
  Calendar,
  AlertCircle,
  ArrowLeft,
  House,
  UserRoundPlus,
  ScanQrCode,
} from 'lucide-react';
import { AmbientBackground } from '../../../components/AmbientBackground';
import { supabase } from '../../../services/supabase';
import {
  CheckoutService,
  VerifiedVisitorPassResult,
} from '../services/checkoutService';
import {
  AuthorizedStaffContext,
  getCurrentAuthorizedStaff,
  signOutCheckoutStaff,
} from '../services/checkoutAuthService';
import { parseCheckoutQrPayload } from '../utils/checkoutQrParser';
import { PassQrScanner } from '../components/PassQrScanner';
import { StaffAuthModal } from '../components/StaffAuthModal';
import { CheckoutReceipt } from '../components/CheckoutReceipt';
import { formatDateOnly, formatTimeOnly, maskPhoneNumber } from '../../../utils/formatters';
import { Visitor, VisitRecord } from '../../../types';

type CheckoutFlowStage = 'scanner' | 'visitor_details' | 'checkout_success';

interface VerifiedPassState {
  visitor: Visitor;
  visitRecord: VisitRecord;
  phonePermitted: boolean;
}

export const CheckoutScannerPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const shouldAutoStartScanner = searchParams.get('autostart') === '1';

  const [stage, setStage] = useState<CheckoutFlowStage>('scanner');
  const [isValidatingQr, setIsValidatingQr] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [verifiedPass, setVerifiedPass] = useState<VerifiedPassState | null>(null);
  const [completedExit, setCompletedExit] = useState<{
    visitor: Visitor;
    visitRecord: VisitRecord;
    checkoutTime: string;
    phonePermitted: boolean;
  } | null>(null);
  const [stayConfirmed, setStayConfirmed] = useState<boolean>(false);
  const [isExecutingExit, setIsExecutingExit] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAuthQr, setPendingAuthQr] = useState<string | null>(null);
  const [staffCtx, setStaffCtx] = useState<AuthorizedStaffContext>({
    authorized: false,
    signedIn: false,
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  const verifiedQrPayloadRef = useRef<string | null>(null);
  const exitInFlightRef = useRef<boolean>(false);

  const refreshStaffSession = useCallback(async () => {
    const ctx = await getCurrentAuthorizedStaff();
    setStaffCtx(ctx);
    return ctx;
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = 'Checkout Scanner | CampusPass';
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
   * Camera scanning opens without forcing visitor login.
   * Backend token verification & visitor details strictly require an authorized ADMIN or SECURITY session.
   */
  const handleQrScanned = useCallback(
    async (decodedText: string) => {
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
    },
    [refreshStaffSession, verifyScannedPayloadWithBackend]
  );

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
        visitor: result.visitor || verifiedPass.visitor,
        visitRecord:
          result.visitRecord || {
            ...verifiedPass.visitRecord,
            status: 'CHECKED_OUT',
            entryStatus: 'exited',
            exitStatus: 'exited_normal',
            exitTime: recordedExitTime,
            checkOutTime: recordedExitTime,
          },
        checkoutTime: recordedExitTime,
        phonePermitted: verifiedPass.phonePermitted,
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

  const handleStaffSignOut = async () => {
    await signOutCheckoutStaff();
    await refreshStaffSession();
  };

  const isStaffAuthorized =
    staffCtx.authorized && (staffCtx.role === 'ADMIN' || staffCtx.role === 'SECURITY');

  const renderModuleHeader = () => (
    <header className="relative z-30 pt-6 pb-2 px-4 sm:px-5 lg:px-8 max-w-[1400px] mx-auto w-full print:hidden">
      <div className="flex items-center justify-between gap-2 lg:gap-4">
        <div
          onClick={() => navigate('/')}
          className="flex items-center space-x-2 lg:space-x-3.5 cursor-pointer group shrink-0"
        >
          <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl flex items-center justify-center relative group-hover:scale-[1.03] transition-transform shrink-0">
            <Shield className="w-7 h-7 lg:w-8 lg:h-8 text-[#1769D2] stroke-[2] fill-white/80" />
            <span className="absolute text-[11px] lg:text-[12px] font-bold text-[#0F1E36] tracking-tight">
              C
            </span>
          </div>
          <div className="hidden lg:block w-[1px] h-7 bg-[#E5EAF2]" />
          <div className="whitespace-nowrap">
            <span className="font-bold text-lg sm:text-[19px] lg:text-2xl tracking-tight text-[#0F1E36]">
              Campus<span className="text-[#1769D2]">Pass</span>
            </span>
            <p className="hidden sm:block text-[10px] lg:text-[11px] font-medium text-[#3B4B61] leading-tight">
              Visitor Checkout Terminal
            </p>
          </div>
        </div>

        <nav className="hidden md:flex items-center space-x-1 p-1 lg:p-1.5 rounded-full glass-nav shrink-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-3 lg:px-4 py-1.5 lg:py-2 rounded-full text-xs font-medium text-[#475569] hover:text-[#0F1E36] hover:bg-white/60 flex items-center space-x-1.5 whitespace-nowrap transition-all"
          >
            <House className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8]" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/visitor?screen=register')}
            className="px-3 lg:px-4 py-1.5 lg:py-2 rounded-full text-xs font-medium text-[#475569] hover:text-[#0F1E36] hover:bg-white/60 flex items-center space-x-1.5 whitespace-nowrap transition-all"
          >
            <UserRoundPlus className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8]" />
            <span>Check-in</span>
          </button>
          <button
            type="button"
            onClick={resetToScanner}
            className="px-3 lg:px-4 py-1.5 lg:py-2 rounded-full text-xs font-semibold liquid-btn-primary text-white flex items-center space-x-1.5 whitespace-nowrap transition-all"
          >
            <ScanQrCode className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8]" />
            <span>Checkout</span>
          </button>
        </nav>

        <div className="flex items-center space-x-2 shrink-0">
          {isStaffAuthorized ? (
            <button
              type="button"
              onClick={handleStaffSignOut}
              className="liquid-btn-secondary inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-full cursor-pointer"
              title={`Signed in as ${staffCtx.role}. Click to sign out.`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>{staffCtx.role}</span>
              <LogOut className="w-3 h-3 text-[#475569]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="liquid-btn-secondary inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-full cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-[#1769D2]" />
              <span>Staff Sign In</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );

  return (
    <div className="min-h-screen bg-[#F4F9FD] text-[#0F1E36] flex flex-col relative overflow-x-hidden selection:bg-[#1769D2] selection:text-white">
      <AmbientBackground />
      {renderModuleHeader()}

      <main className="flex-1 relative z-10 w-full max-w-5xl mx-auto px-3 sm:px-6 py-6 sm:py-8">
        {stage === 'checkout_success' && completedExit ? (
          <CheckoutReceipt
            visitor={completedExit.visitor}
            visitRecord={completedExit.visitRecord}
            checkoutTime={completedExit.checkoutTime}
            phonePermitted={completedExit.phonePermitted}
            onDone={resetToScanner}
          />
        ) : stage === 'visitor_details' && verifiedPass ? (
          <div className="max-w-lg mx-auto animate-scaleUp space-y-4">
            <div className="apple-glass-card rounded-[28px] overflow-hidden">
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
                    verifiedPass.visitRecord.status === 'INSIDE'
                      ? 'text-emerald-100 bg-emerald-600/40 border-emerald-300/50'
                      : 'text-slate-100 bg-slate-600/40 border-slate-300/50'
                  }`}
                >
                  {verifiedPass.visitRecord.status || 'INSIDE'}
                </span>
              </div>

              <div className="p-6 sm:p-7 space-y-5">
                <div className="text-center space-y-1.5">
                  <div className="w-14 h-14 rounded-2xl glass-surface-inner flex items-center justify-center text-[#1769D2] mx-auto shadow-sm">
                    <User className="w-7 h-7" />
                  </div>
                  <h2 className="text-2xl font-extrabold text-[#0F1E36] tracking-tight">
                    {verifiedPass.visitor.fullName}
                  </h2>
                  <p className="text-xs text-[#475569]">Pass verified by backend token check</p>
                </div>

                <div className="glass-surface-inner rounded-2xl p-4 sm:p-5 text-xs sm:text-sm space-y-3">
                  <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                    <span className="text-slate-600 inline-flex items-center gap-2">
                      <User className="w-4 h-4 text-[#1769D2]" />
                      <span>Visitor Name</span>
                    </span>
                    <span className="font-bold text-[#0F1E36] text-right">
                      {verifiedPass.visitor.fullName}
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                    <span className="text-slate-600 inline-flex items-center gap-2">
                      <Phone className="w-4 h-4 text-[#1769D2]" />
                      <span>Phone Number</span>
                    </span>
                    <span className="font-mono font-semibold text-[#0F1E36] text-right">
                      {verifiedPass.phonePermitted && verifiedPass.visitor.phone
                        ? maskPhoneNumber(verifiedPass.visitor.phone)
                        : 'Restricted by authorization'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                    <span className="text-slate-600 inline-flex items-center gap-2">
                      <Target className="w-4 h-4 text-[#1769D2]" />
                      <span>Visit Purpose</span>
                    </span>
                    <span className="font-semibold text-[#0F1E36] text-right max-w-[220px] truncate">
                      {verifiedPass.visitRecord.purpose ||
                        verifiedPass.visitor.purpose ||
                        'Campus Visit'}
                    </span>
                  </div>

                  {verifiedPass.visitRecord.hostName && (
                    <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                      <span className="text-slate-600 inline-flex items-center gap-2">
                        <User className="w-4 h-4 text-[#1769D2]" />
                        <span>Host / Person to Meet</span>
                      </span>
                      <span className="font-semibold text-[#0F1E36] text-right max-w-[220px] truncate">
                        {verifiedPass.visitRecord.hostDepartment
                          ? `${verifiedPass.visitRecord.hostName} (${verifiedPass.visitRecord.hostDepartment})`
                          : verifiedPass.visitRecord.hostName}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
                    <span className="text-slate-600 inline-flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#1769D2]" />
                      <span>Check-in Time</span>
                    </span>
                    <span className="font-semibold text-[#0F1E36] text-right">
                      {verifiedPass.visitRecord.checkInTime || verifiedPass.visitRecord.entryTime
                        ? `${formatDateOnly(
                            verifiedPass.visitRecord.checkInTime ||
                              verifiedPass.visitRecord.entryTime
                          )} • ${formatTimeOnly(
                            verifiedPass.visitRecord.checkInTime ||
                              verifiedPass.visitRecord.entryTime
                          )}`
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
                        verifiedPass.visitRecord.status === 'INSIDE'
                          ? 'text-emerald-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {verifiedPass.visitRecord.status || 'INSIDE'}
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
                    disabled={isExecutingExit || verifiedPass.visitRecord.status !== 'INSIDE'}
                    className="liquid-btn-primary py-3.5 px-4 rounded-2xl transition-all flex flex-col items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
                  >
                    <span className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 text-white">
                      <LogOut className="w-5 h-5 text-white" />
                      <span>{isExecutingExit ? 'CHECKING OUT...' : 'CHECK OUT'}</span>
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
                    <span className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 text-[#0F1E36]">
                      <Check className="w-5 h-5 text-[#1769D2]" />
                      <span>STAY</span>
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
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-slate-600 hover:text-[#0F1E36] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Return to Scanner</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="animate-scaleUp space-y-4">
            {!isStaffAuthorized && (
              <div className="apple-glass-card rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-start sm:items-center gap-2.5 text-[#0F1E36]">
                  <Lock className="w-4 h-4 text-[#1769D2] shrink-0 mt-0.5 sm:mt-0" />
                  <span>
                    {pendingAuthQr
                      ? 'QR code read. Authorized ADMIN or SECURITY sign-in is required to verify and process this pass.'
                      : 'Visitors can scan without staff login. Staff authentication (ADMIN or SECURITY) is required only for backend verification and checkout.'}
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
                  autoStart={shouldAutoStartScanner}
                />
              </div>

              <div className="md:col-span-5">
                <div className="glass-card-info rounded-[28px] p-6 sm:p-7 space-y-5">
                  <div className="flex items-center space-x-3">
                    <div
                      className="w-10 h-10 rounded-full text-white flex items-center justify-center shadow-md shadow-[#1769D2]/25 border border-white/60"
                      style={{
                        background: 'linear-gradient(135deg, #2D80F2 0%, #1769D2 100%)',
                      }}
                    >
                      <Shield className="w-5 h-5 text-white" />
                    </div>
                    <h3 className="font-extrabold text-lg text-[#0F1E36] tracking-tight">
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
                      <span>Inspect verified visitor pass details after authorization</span>
                    </div>
                    <div className="flex items-start space-x-3">
                      <Check className="w-4 h-4 text-[#1769D2] stroke-[3] shrink-0 mt-0.5" />
                      <span>Choose CHECK OUT to exit or STAY to keep INSIDE status</span>
                    </div>
                  </div>

                  <div className="glass-surface-inner rounded-2xl p-3.5 flex items-start gap-3 text-xs text-[#475569]">
                    <div className="w-8 h-8 rounded-xl bg-[#EAF3FF] border border-[#DBEAFE] flex items-center justify-center shrink-0">
                      <QrCode className="w-4 h-4 text-[#1769D2]" />
                    </div>
                    <span className="leading-relaxed">
                      Only opaque pass tokens (<code className="font-mono font-semibold text-[#1769D2]">CPQR.v1.*</code>) are accepted. Arbitrary text or unverified visitor IDs are rejected.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <StaffAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthenticated={(ctx) => {
          void handleStaffAuthenticated(ctx);
        }}
      />
    </div>
  );
};
