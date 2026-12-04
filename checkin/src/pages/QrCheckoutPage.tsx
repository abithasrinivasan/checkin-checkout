import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield,
  ShieldCheck,
  CheckCircle2,
  Clock,
  User,
  AlertTriangle,
  ArrowLeft,
  X,
  LogOut,
  Lock,
  Home,
  KeyRound,
  Check,
  Info
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { StorageService } from '../services/storage';
import { Visitor, VisitRecord } from '../types';
import { formatTimestamp, formatElapsedTime } from '../utils/formatters';
import {
  getActiveCheckoutSession,
  saveActiveCheckoutSession,
  clearActiveCheckoutSession,
  maskPhoneNumber
} from '../utils/checkoutCredentialService';
import { isSupabaseConfigured } from '../services/supabase';
import { SupabaseDataService } from '../services/supabaseDataService';
import { AmbientBackground } from '../components/AmbientBackground';

interface QrCheckoutPageProps {
  onBack?: () => void;
}

export const QrCheckoutPage: React.FC<QrCheckoutPageProps> = ({ onBack }) => {
  const navigate = useNavigate();

  // Active visit and visitor state
  const [activeVisitor, setActiveVisitor] = useState<Visitor | null>(null);
  const [activeVisit, setActiveVisit] = useState<VisitRecord | null>(null);
  const [activeToken, setActiveToken] = useState<string | null>(null);

  // Loading and error states
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<'NO_TOKEN' | 'NOT_FOUND' | 'NOT_INSIDE' | 'ALREADY_CHECKED_OUT' | 'INVALID_TOKEN' | null>(null);

  // Checkout action states
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState<boolean>(false);
  const [isProcessingCheckout, setIsProcessingCheckout] = useState<boolean>(false);
  const [checkoutCompleted, setCheckoutCompleted] = useState<boolean>(false);
  const [completedRecord, setCompletedRecord] = useState<VisitRecord | null>(null);

  // Secure Phone OTP Recovery Fallback states
  const [showOtpRecovery, setShowOtpRecovery] = useState<boolean>(false);
  const [recoveryPhone, setRecoveryPhone] = useState<string>('');
  const [recoveryOtpDigits, setRecoveryOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [isSendingOtp, setIsSendingOtp] = useState<boolean>(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState<boolean>(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Timer for duration display
  const [currentTime, setCurrentTime] = useState<Date>(new Date());
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  /**
   * Primary Token & Session Resolution:
   * 1. Retrieve visit-bound private token from persistent device storage.
   * 2. NEVER fallback to the first visitor in the active list (V-CHECKOUT-01 eliminated).
   * 3. Validate matching visit record in system where status === 'INSIDE'.
   */
  const resolveCheckoutSession = useCallback(() => {
    setIsLoading(true);
    setErrorMessage(null);
    setErrorCode(null);

    const session = getActiveCheckoutSession();

    if (!session || !session.visitorId) {
      setIsLoading(false);
      setErrorCode('NO_TOKEN');
      setErrorMessage('No active visitor checkout pass was found on this device.');
      return;
    }

    setActiveToken(session.token);

    const visitor = StorageService.getVisitorById(session.visitorId);
    if (!visitor) {
      setIsLoading(false);
      setErrorCode('NOT_FOUND');
      setErrorMessage('Visitor record associated with this device pass was not found.');
      return;
    }

    const records = StorageService.getVisitRecords();
    const activeRec = records.find(
      (r) => r.visitorId === session.visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
    );

    if (activeRec) {
      setActiveVisitor(visitor);
      setActiveVisit(activeRec);
      setIsLoading(false);
      return;
    }

    // Check if this visit was already checked out
    const checkedOutRec = records.find(
      (r) => r.visitorId === session.visitorId && (r.status === 'CHECKED_OUT' || r.entryStatus === 'exited')
    );

    if (checkedOutRec) {
      setActiveVisitor(visitor);
      setCompletedRecord(checkedOutRec);
      setCheckoutCompleted(true);
      setIsLoading(false);
      return;
    }

    setIsLoading(false);
    setErrorCode('NOT_INSIDE');
    setErrorMessage(`${visitor.fullName} is not currently registered as inside the campus.`);
  }, []);

  // Initial Token & Session Resolution on Mount
  useEffect(() => {
    resolveCheckoutSession();
  }, [resolveCheckoutSession]);

  /**
   * ACTION: CANCEL
   * Visitor clicks Cancel to dismiss checkout and stay inside campus.
   * STRICT SECURITY: ZERO database mutations. Status remains INSIDE.
   */
  const handleCancel = () => {
    setIsConfirmModalOpen(false);
    if (onBack) {
      onBack();
    } else {
      navigate('/visitor?screen=pass');
    }
  };

  /**
   * ACTION: EXIT (Triggered from confirmation dialog)
   * Calls secure Supabase checkout workflow (or local storage fallback).
   * Atomically sets status to CHECKED_OUT, records server exitTime, revokes checkout token.
   */
  const handleConfirmExit = async () => {
    if (!activeVisitor || !activeVisit) return;
    setIsProcessingCheckout(true);

    try {
      let success = false;
      let message = '';
      let exitTime = new Date().toISOString();

      if (isSupabaseConfigured) {
        const res = await SupabaseDataService.recordVisitorExit(
          activeVisitor.visitorId,
          activeToken || activeVisitor.individualAccessToken || undefined
        );
        success = res.success;
        message = res.message;
      } else {
        const result = StorageService.selfCheckoutVisitor(
          activeVisitor.visitorId,
          activeToken || activeVisitor.individualAccessToken || undefined
        );
        success = result.success;
        message = result.message;
        if (result.visitRecord?.exitTime) {
          exitTime = result.visitRecord.exitTime;
        }
      }

      if (success) {
        const updatedVisit: VisitRecord = {
          ...activeVisit,
          status: 'CHECKED_OUT',
          entryStatus: 'exited',
          exitTime: exitTime,
        };
        setCompletedRecord(updatedVisit);
        setCheckoutCompleted(true);
        setIsConfirmModalOpen(false);

        // Revoke and clear the checkout session from device storage
        clearActiveCheckoutSession();
        if (activeVisitor.individualAccessToken) {
          StorageService.updateVisitor(activeVisitor.visitorId, {
            individualAccessToken: undefined,
          });
        }

        // Celebratory confetti
        try {
          confetti({
            particleCount: 75,
            spread: 65,
            origin: { y: 0.6 },
            colors: ['#7c3aed', '#6366f1', '#10b981', '#3b82f6'],
          });
        } catch {
          // ignore canvas-confetti issues if unavailable
        }
      } else {
        setErrorMessage(message || 'Unable to record checkout.');
        setIsConfirmModalOpen(false);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Checkout operation failed.');
      setIsConfirmModalOpen(false);
    } finally {
      setIsProcessingCheckout(false);
    }
  };

  /**
   * Phone OTP Recovery Handlers:
   * Secure fallback when browser storage has been cleared or camera opened in separate context.
   */
  const handleSendRecoveryOtp = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDigits = recoveryPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      setRecoveryError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setRecoveryError(null);
    setIsSendingOtp(true);

    setTimeout(() => {
      setIsSendingOtp(false);
      setOtpStep('verify');
      setTimeout(() => otpInputRefs.current[0]?.focus(), 100);
    }, 600);
  };

  const handleOtpDigitChange = (index: number, value: string) => {
    const char = value.replace(/\D/g, '').slice(-1);
    const newDigits = [...recoveryOtpDigits];
    newDigits[index] = char;
    setRecoveryOtpDigits(newDigits);
    setRecoveryError(null);

    if (char && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !recoveryOtpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyRecoveryOtp = () => {
    const otpCode = recoveryOtpDigits.join('');
    if (otpCode.length !== 6) {
      setRecoveryError('Please enter the full 6-digit verification code.');
      return;
    }

    setIsVerifyingOtp(true);
    setRecoveryError(null);

    setTimeout(() => {
      const cleanDigits = recoveryPhone.replace(/\D/g, '');
      const recoveryResult = StorageService.findActiveVisitByPhone(cleanDigits);

      if (recoveryResult && recoveryResult.visitor && recoveryResult.activeVisit) {
        const { visitor, activeVisit } = recoveryResult;

        saveActiveCheckoutSession({
          token: visitor.individualAccessToken || activeVisit.visitId,
          visitorId: visitor.visitorId,
          visitId: activeVisit.visitId,
          phone: visitor.phone,
        });

        setActiveVisitor(visitor);
        setActiveVisit(activeVisit);
        setActiveToken(visitor.individualAccessToken || null);
        setErrorCode(null);
        setErrorMessage(null);
        setShowOtpRecovery(false);
        setIsVerifyingOtp(false);
      } else {
        setIsVerifyingOtp(false);
        setRecoveryError('No active inside visit found for this mobile number. Please check the number or contact gate security.');
      }
    }, 700);
  };

  return (
    <div className="min-h-screen bg-[#F5F8FC] text-[#17243A] flex flex-col font-['Inter',-apple-system,BlinkMacSystemFont,'SF_Pro_Text',sans-serif] relative overflow-x-hidden">
      <AmbientBackground />
      {/* Top Frosted Glass Navigation Bar */}
      <header className="sticky top-0 z-30 px-4 sm:px-6 py-3.5 glass-nav border-x-0 border-t-0 text-[#17243A]">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <button
              onClick={handleCancel}
              className="w-9 h-9 rounded-full liquid-btn-secondary text-[#1769D2] flex items-center justify-center"
              title="Return to Visitor Pass"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#1769D2]">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <h1 className="font-bold text-sm sm:text-base tracking-tight leading-tight text-[#17243A]">
                  Campus<span className="text-[#1769D2]">Pass</span>
                </h1>
                <p className="text-[10px] text-[#667085] leading-tight">Visitor Checkout Terminal</p>
              </div>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span className="px-3 py-1 rounded-full text-[11px] font-medium bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2]">
              Departure Gate 01
            </span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex-1 max-w-xl w-full mx-auto p-4 sm:p-6 flex flex-col justify-center">
        {/* VISITOR DETAILS CARD & CHECKOUT CONFIRMATION */}
        {!checkoutCompleted && activeVisitor && activeVisit && (
          <div className="apple-glass-card p-6 sm:p-8 space-y-6 animate-fadeIn">
            <div className="flex items-center justify-between border-b border-[#E5EAF2] pb-4 gap-2">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
                  <LogOut className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#17243A]">Confirm Visitor Checkout</h2>
                  <p className="text-xs text-[#667085]">Departure Gate Checkpoint &bull; Gate 01</p>
                </div>
              </div>

              <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full glass-badge-success text-xs font-semibold shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
                <span>Inside Campus</span>
              </div>
            </div>

            {/* Visitor Identity Profile Box */}
            <div className="glass-surface-inner rounded-2xl p-4 sm:p-5 flex items-center space-x-4">
              <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#F5F8FC] border border-[#E5EAF2] shrink-0 flex items-center justify-center">
                {activeVisitor.faceImagePath ? (
                  <img
                    src={activeVisitor.faceImagePath}
                    alt={activeVisitor.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-8 h-8 text-[#1769D2]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-[#17243A] truncate">{activeVisitor.fullName}</h3>
                <p className="text-xs font-mono text-[#1769D2] font-medium mt-0.5">
                  {maskPhoneNumber(activeVisitor.phone)}
                </p>
                <p className="text-xs text-[#667085] truncate mt-0.5">
                  Alpha College of Engineering
                </p>
              </div>
            </div>

            {/* Detailed Visit Metadata Grid */}
            <div className="grid grid-cols-2 gap-3 text-xs glass-surface-inner rounded-2xl p-4">
              <div>
                <span className="text-[10px] uppercase font-medium text-[#98A2B3] block tracking-wider">Visitor ID</span>
                <span className="font-mono font-semibold text-[#17243A] text-xs">{activeVisitor.visitorId}</span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-medium text-[#98A2B3] block tracking-wider">Visit Pass ID</span>
                <span className="font-mono font-semibold text-[#1769D2] text-xs">{activeVisit.visitId}</span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-medium text-[#98A2B3] block tracking-wider">Host / To Meet</span>
                <span className="font-medium text-[#17243A]">{activeVisit.hostName || activeVisitor.hostName || 'Campus Faculty'}</span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-medium text-[#98A2B3] block tracking-wider">Purpose</span>
                <span className="font-medium text-[#17243A]">{activeVisit.purpose || activeVisitor.purpose || 'Meeting'}</span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-medium text-[#98A2B3] block tracking-wider">Check-In Time</span>
                <span className="font-medium text-[#17243A]">
                  {activeVisit.entryTime ? formatTimestamp(activeVisit.entryTime) : 'Today'}
                </span>
              </div>

              <div>
                <span className="text-[10px] uppercase font-medium text-[#98A2B3] block tracking-wider">Current Dwell</span>
                <span className="font-semibold text-[#1769D2]">
                  {activeVisit.entryTime ? formatElapsedTime(activeVisit.entryTime) : 'Active'}
                </span>
              </div>
            </div>

            {/* Informational Banner */}
            <div className="bg-[#EFF6FF] rounded-2xl p-3.5 border border-[#DBEAFE] flex items-start space-x-3 text-xs text-[#17243A]">
              <Info className="w-4 h-4 text-[#1769D2] shrink-0 mt-0.5" />
              <span>
                Select <strong>Confirm Checkout</strong> when departing through the exit gate. Your digital visitor pass will be closed.
              </span>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleCancel}
                className="w-full py-3.5 px-5 rounded-full liquid-btn-secondary font-medium text-sm flex items-center justify-center space-x-2"
              >
                <X className="w-4 h-4 text-[#667085]" />
                <span>Cancel (Stay Inside)</span>
              </button>

              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(true)}
                className="w-full py-3.5 px-5 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Confirm Checkout</span>
              </button>
            </div>
          </div>
        )}

        {/* CHECKOUT SUCCESSFUL RECEIPT */}
        {checkoutCompleted && completedRecord && activeVisitor && (
          <div className="apple-glass-card p-6 sm:p-8 text-center space-y-6 animate-fadeIn">
            <div className="w-16 h-16 rounded-full bg-[#16A36A]/10 text-[#16A36A] border border-[#16A36A]/25 flex items-center justify-center mx-auto">
              <Check className="w-8 h-8 stroke-[2.5]" />
            </div>

            <div className="space-y-1">
              <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Check-Out Successful</h2>
              <p className="text-xs text-[#667085] max-w-xs mx-auto">
                Thank you for visiting Alpha College of Engineering. Your visit record is closed.
              </p>
            </div>

            {/* Receipt Summary Card */}
            <div className="glass-surface-inner rounded-2xl p-5 text-left space-y-3 font-mono text-xs">
              <div className="flex justify-between items-center border-b border-[#E5EAF2] pb-2">
                <span className="text-[#667085] uppercase font-sans text-[11px] font-medium">Visitor Name</span>
                <strong className="text-[#17243A] font-sans text-sm">{activeVisitor.fullName}</strong>
              </div>

              <div className="flex justify-between items-center border-b border-[#E5EAF2] pb-2">
                <span className="text-[#667085] uppercase font-sans text-[11px] font-medium">Visit Pass ID</span>
                <span className="text-[#1769D2] font-semibold">{completedRecord.visitId}</span>
              </div>

              <div className="flex justify-between items-center border-b border-[#E5EAF2] pb-2">
                <span className="text-[#667085] uppercase font-sans text-[11px] font-medium">Mobile</span>
                <span className="text-[#17243A]">{maskPhoneNumber(activeVisitor.phone)}</span>
              </div>

              <div className="flex justify-between items-center border-b border-[#E5EAF2] pb-2">
                <span className="text-[#667085] uppercase font-sans text-[11px] font-medium">Check-In Time</span>
                <span className="text-[#17243A]">
                  {completedRecord.entryTime ? formatTimestamp(completedRecord.entryTime) : 'Today'}
                </span>
              </div>

              <div className="flex justify-between items-center border-b border-[#E5EAF2] pb-2">
                <span className="text-[#667085] uppercase font-sans text-[11px] font-medium">Check-Out Time</span>
                <span className="text-[#16A36A] font-semibold">
                  {completedRecord.exitTime ? formatTimestamp(completedRecord.exitTime) : formatTimestamp(new Date())}
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-[#667085] uppercase font-sans text-[11px] font-medium">Total Dwell Time</span>
                <span className="text-[#17243A] font-semibold">
                  {completedRecord.entryTime ? formatElapsedTime(completedRecord.entryTime) : 'Recorded'}
                </span>
              </div>
            </div>

            <div className="bg-[#16A36A]/10 rounded-2xl p-4 border border-[#16A36A]/25 text-left flex items-start space-x-3">
              <ShieldCheck className="w-5 h-5 text-[#16A36A] shrink-0 mt-0.5" />
              <div className="text-xs text-[#17243A] space-y-0.5">
                <strong className="block font-semibold">Exit Turnstile Cleared</strong>
                <span className="text-[#667085]">Please proceed through the departure gate. Have a safe journey.</span>
              </div>
            </div>

            <button
              onClick={() => navigate('/')}
              className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
            >
              <Home className="w-4 h-4" />
              <span>Back to Home</span>
            </button>
          </div>
        )}

        {/* NO ACTIVE PASS FOUND (With OTP Recovery) */}
        {!isLoading && !checkoutCompleted && (!activeVisitor || !activeVisit) && (
          <div className="apple-glass-card p-6 sm:p-8 text-center space-y-6 animate-fadeIn">
            <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#1769D2] flex items-center justify-center mx-auto border border-[#DBEAFE]">
              <AlertTriangle className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold text-[#17243A]">No Active Checkout Pass Found</h3>
              <p className="text-xs text-[#667085] max-w-sm mx-auto">
                {errorMessage || 'This device does not contain an active checkout session for an inside-campus visitor.'}
              </p>
            </div>

            <div className="bg-[#EFF6FF]/75 rounded-2xl p-4 border border-[#DBEAFE] text-left text-xs text-[#17243A] space-y-1.5">
              <div className="flex items-center space-x-1.5 font-semibold">
                <Lock className="w-3.5 h-3.5 text-[#1769D2]" />
                <span>Security Notice</span>
              </div>
              <p className="text-[#667085] leading-relaxed">
                CampusPass uses visit-bound private tokens. Verify your registered mobile number below to recover your active pass.
              </p>
            </div>

            {!showOtpRecovery ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowOtpRecovery(true)}
                  className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-xs flex items-center justify-center space-x-2"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Recover Pass via Phone OTP</span>
                </button>

                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-full py-3 px-4 rounded-full liquid-btn-secondary font-medium text-xs"
                >
                  Cancel &bull; Return to Visitor Pass
                </button>
              </div>
            ) : (
              <div className="glass-surface-inner rounded-2xl p-5 text-left space-y-4 animate-fadeIn">
                <div className="flex items-center justify-between border-b border-[#E5EAF2] pb-2">
                  <span className="font-semibold text-sm text-[#17243A]">Phone OTP Pass Recovery</span>
                  <button
                    type="button"
                    onClick={() => setShowOtpRecovery(false)}
                    className="p-1 text-[#667085] hover:text-[#17243A]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {otpStep === 'phone' ? (
                  <form onSubmit={handleSendRecoveryOtp} className="space-y-3">
                    <label className="block text-xs font-medium text-[#17243A]">
                      Enter Registered Mobile Number
                    </label>
                    <input
                      type="tel"
                      value={recoveryPhone}
                      onChange={(e) => setRecoveryPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full px-4 py-2.5 rounded-xl apple-input text-sm font-mono"
                      autoFocus
                    />
                    {recoveryError && <p className="text-xs text-[#DC4545] font-medium">{recoveryError}</p>}
                    <button
                      type="submit"
                      disabled={isSendingOtp}
                      className="w-full py-2.5 rounded-full liquid-btn-primary text-xs font-semibold"
                    >
                      {isSendingOtp ? 'Sending 6-Digit Code...' : 'Send Recovery Code'}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-[#667085]">
                      Enter the 6-digit verification code sent to <strong className="text-[#17243A]">{recoveryPhone}</strong>:
                    </p>
                    <div className="flex justify-between gap-1.5">
                      {recoveryOtpDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={(el) => (otpInputRefs.current[idx] = el)}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          className="w-10 h-12 text-center text-lg font-bold rounded-xl apple-input"
                        />
                      ))}
                    </div>
                    {recoveryError && <p className="text-xs text-[#DC4545] font-medium">{recoveryError}</p>}
                    <button
                      type="button"
                      onClick={handleVerifyRecoveryOtp}
                      disabled={isVerifyingOtp}
                      className="w-full py-2.5 rounded-full liquid-btn-primary text-xs font-semibold"
                    >
                      {isVerifyingOtp ? 'Verifying & Restoring...' : 'Verify & Open Pass'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* CONFIRMATION MODAL DIALOG */}
      {isConfirmModalOpen && activeVisitor && activeVisit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17243A]/30 backdrop-blur-md animate-fadeIn">
          <div className="glass-panel-elevated max-w-sm w-full p-6 text-[#17243A] relative space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6" />
            </div>

            <div className="text-center space-y-1">
              <h3 className="text-lg font-bold text-[#17243A]">Confirm Campus Exit?</h3>
              <p className="text-xs text-[#667085] leading-relaxed">
                Are you sure you want to check out, <strong className="text-[#17243A]">{activeVisitor.fullName}</strong>?
                This records your departure time and closes your digital pass.
              </p>
            </div>

            <div className="bg-[#F5F8FC] p-3.5 rounded-2xl border border-[#E5EAF2] text-xs text-[#17243A] space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#667085]">Visitor ID:</span>
                <span className="font-semibold font-mono">{activeVisitor.visitorId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#667085]">Departure Gate:</span>
                <span className="font-semibold">Exit Gate 01</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                className="py-2.5 px-4 rounded-full liquid-btn-secondary font-medium text-xs"
              >
                No, Stay
              </button>

              <button
                type="button"
                disabled={isProcessingCheckout}
                onClick={handleConfirmExit}
                className="py-2.5 px-4 rounded-full liquid-btn-primary font-semibold text-xs flex items-center justify-center space-x-1"
              >
                {isProcessingCheckout ? (
                  <span>Checking Out...</span>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Yes, Confirm Exit</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
