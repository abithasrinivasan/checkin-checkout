import React, { useState, useRef } from 'react';
import {
  Smartphone,
  ShieldCheck,
  KeyRound,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  Loader2,
  CheckCircle2,
  User,
  Building2,
  Briefcase,
  ChevronRight,
  HelpCircle
} from 'lucide-react';
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Alert } from './ui/Alert';
import { CheckoutService, CandidateVisit } from '../services/checkoutService';
import { DemoService, DEMO_OTP_CODE, DEMO_PHONE_NUMBER, DEMO_PHONE_DISPLAY } from '../services/demoService';
import { Visitor, VisitRecord } from '../types';

interface OtpRecoveryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVerified: (visitor: Visitor, visitRecord: VisitRecord, isDemo?: boolean) => void;
}

export const OtpRecoveryModal: React.FC<OtpRecoveryModalProps> = ({
  isOpen,
  onClose,
  onVerified,
}) => {
  const [step, setOtpStep] = useState<'phone' | 'verify' | 'select_member'>('phone');
  const [phone, setPhone] = useState<string>('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [candidateVisits, setCandidateVisits] = useState<CandidateVisit[]>([]);

  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const handleReset = () => {
    setOtpStep('phone');
    setPhone('');
    setDigits(['', '', '', '', '', '']);
    setErrorMessage(null);
    setDemoCode(null);
    setCandidateVisits([]);
    setIsLoading(false);
  };

  const handleModalClose = () => {
    handleReset();
    onClose();
  };

  // STEP 1: Request OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDigits = phone.replace(/\D/g, '');
    if (cleanDigits.length < 10) {
      setErrorMessage('Please enter a valid 10-digit mobile number.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    // 1. Local Demo Mode check
    if (DemoService.isAvailable() && DemoService.isDemoPhone(cleanDigits)) {
      const demoRes = DemoService.requestDemoOtp(cleanDigits);
      setIsLoading(false);
      if (demoRes.success) {
        setDemoCode(demoRes.testCode || DEMO_OTP_CODE);
        setOtpStep('verify');
        setTimeout(() => otpInputRefs.current[0]?.focus(), 150);
      } else {
        setErrorMessage(demoRes.message);
      }
      return;
    }

    // 2. Production / Database check
    try {
      const res = await CheckoutService.requestRecoveryOtp(cleanDigits);
      if (res.success) {
        setDemoCode(res.testCode || '123456');
        setOtpStep('verify');
        setTimeout(() => otpInputRefs.current[0]?.focus(), 150);
      } else {
        setErrorMessage(res.message);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to send OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  // OTP Digit Change
  const handleDigitChange = (index: number, val: string) => {
    const char = val.replace(/\D/g, '').slice(-1);
    const updated = [...digits];
    updated[index] = char;
    setDigits(updated);
    setErrorMessage(null);

    if (char && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const paste = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (paste) {
      const updated = [...digits];
      for (let i = 0; i < paste.length; i++) {
        updated[i] = paste[i];
      }
      setDigits(updated);
      const nextIndex = Math.min(paste.length, 5);
      otpInputRefs.current[nextIndex]?.focus();
    }
  };

  // STEP 2: Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = digits.join('');
    if (code.length < 6) {
      setErrorMessage('Please enter all 6 digits of the OTP.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    // 1. Local Demo Mode verify
    if (DemoService.isAvailable() && DemoService.isDemoPhone(phone)) {
      const demoVerify = DemoService.verifyDemoOtp(phone, code);
      setIsLoading(false);
      if (demoVerify.success && demoVerify.visitor && demoVerify.visitRecord) {
        onVerified(demoVerify.visitor, demoVerify.visitRecord, true);
        handleModalClose();
      } else {
        setErrorMessage(demoVerify.message);
      }
      return;
    }

    // 2. Production / Database verify
    try {
      const res = await CheckoutService.verifyRecoveryOtp(phone, code);
      if (res.success) {
        if (res.hasMultipleVisits && res.candidateVisits && res.candidateVisits.length > 1) {
          // Multiple members found registered with same phone (delegation / group)
          setCandidateVisits(res.candidateVisits);
          setOtpStep('select_member');
        } else if (res.visitor && res.visitRecord) {
          onVerified(res.visitor, res.visitRecord, false);
          handleModalClose();
        } else {
          setErrorMessage("We couldn't find an active campus visit for your verified account.");
        }
      } else {
        setErrorMessage(res.message || "We couldn't find an active campus visit for your verified account.");
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setIsLoading(false);
    }
  };

  // STEP 3: Multiple Member Selection
  const handleSelectCandidate = async (candidate: CandidateVisit) => {
    setIsLoading(true);
    const code = digits.join('');
    try {
      const res = await CheckoutService.verifyRecoveryOtp(phone, code, candidate.visitor.visitorId);
      if (res.success && res.visitor && res.visitRecord) {
        onVerified(res.visitor, res.visitRecord, false);
        handleModalClose();
      } else {
        setErrorMessage(res.message || 'Failed to select visitor pass.');
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Selection failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleModalClose}
      title={
        step === 'select_member'
          ? 'Select Your Visitor Pass'
          : 'Phone OTP Verification'
      }
      maxWidth={step === 'select_member' ? 'lg' : 'md'}
    >
      <div className="space-y-4">
        {step !== 'select_member' && (
          <p className="text-xs text-slate-600 leading-relaxed">
            Enter the registered phone number you used during entrance check-in to securely retrieve your active campus pass.
          </p>
        )}

        {errorMessage && (
          <Alert type="error" onClose={() => setErrorMessage(null)}>
            {errorMessage}
          </Alert>
        )}

        {/* STEP 1: Phone Input */}
        {step === 'phone' && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <Input
              label="Registered Mobile Number"
              type="tel"
              placeholder="e.g. 9876543210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              leftIcon={<Smartphone className="w-4 h-4" />}
              autoFocus
              required
            />

            {DemoService.isAvailable() && (
              <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-3 text-xs text-amber-950 space-y-1">
                <span className="font-bold flex items-center gap-1 text-amber-900">
                  <HelpCircle className="w-3.5 h-3.5" />
                  Development Demo Mode Active
                </span>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  To test without real SMS delivery, enter demo phone{' '}
                  <button
                    type="button"
                    onClick={() => setPhone(DEMO_PHONE_NUMBER)}
                    className="font-mono font-bold underline bg-amber-100 px-1 py-0.5 rounded text-amber-950"
                  >
                    {DEMO_PHONE_NUMBER}
                  </button>{' '}
                  (Documented Demo Code: <strong className="font-mono">{DEMO_OTP_CODE}</strong>).
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" type="button" onClick={handleModalClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                isLoading={isLoading}
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Send Verification OTP
              </Button>
            </div>
          </form>
        )}

        {/* STEP 2: 6-Digit OTP Input */}
        {step === 'verify' && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="bg-purple-50/70 p-3 rounded-xl border border-purple-100 flex items-center justify-between text-xs">
              <div>
                <span className="text-slate-500 font-medium">Mobile Number:</span>{' '}
                <span className="font-bold text-slate-900">{phone}</span>
              </div>
              <button
                type="button"
                onClick={() => setOtpStep('phone')}
                className="text-purple-700 hover:text-purple-900 font-semibold"
              >
                Change
              </button>
            </div>

            {demoCode && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-3 text-xs flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Verification Code:
                </span>
                <span className="font-mono font-extrabold text-sm text-emerald-950 tracking-wider">
                  {demoCode}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Enter 6-Digit Verification Code
              </label>
              <div className="flex justify-between gap-2" onPaste={handlePaste}>
                {digits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => (otpInputRefs.current[idx] = el)}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(idx, e)}
                    className="w-11 h-12 sm:w-12 sm:h-14 text-center text-lg sm:text-xl font-bold rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-purple-600 focus:border-purple-600 bg-white"
                  />
                ))}
              </div>
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button
                variant="ghost"
                type="button"
                size="sm"
                onClick={handleRequestOtp}
                disabled={isLoading}
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              >
                Resend Code
              </Button>

              <div className="flex gap-2">
                <Button variant="secondary" type="button" onClick={handleModalClose}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  isLoading={isLoading}
                  leftIcon={<ShieldCheck className="w-4 h-4" />}
                >
                  Verify & Restore
                </Button>
              </div>
            </div>
          </form>
        )}

        {/* STEP 3: Multi-Member Candidate Selection */}
        {step === 'select_member' && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Multiple active campus passes are registered under mobile number <span className="font-bold text-slate-900">{phone}</span>. Please select your specific pass:
            </p>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {candidateVisits.map((item) => (
                <div
                  key={item.visitor.visitorId}
                  onClick={() => handleSelectCandidate(item)}
                  className="p-3.5 rounded-xl border border-purple-100 hover:border-purple-400 bg-slate-50 hover:bg-purple-50/50 cursor-pointer transition-all flex items-center justify-between group shadow-sm"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center text-xs font-bold">
                        <User className="w-4 h-4" />
                      </div>
                      <span className="text-sm font-bold text-slate-900 group-hover:text-purple-900">
                        {item.visitor.fullName}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-slate-500 pl-9">
                      <span className="font-mono text-[11px] text-purple-800 font-semibold">
                        ID: {item.visitor.visitorId}
                      </span>
                      {item.visitor.companyName && (
                        <span>• {item.visitor.companyName}</span>
                      )}
                      <span>• Host: {item.visitor.hostName}</span>
                    </div>
                  </div>

                  <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all" />
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <Button variant="secondary" onClick={() => setOtpStep('verify')}>
                Back
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
