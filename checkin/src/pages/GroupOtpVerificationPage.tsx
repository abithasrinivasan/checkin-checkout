import React, { useState, useEffect } from 'react';
import { Smartphone, CheckCircle2, ShieldAlert, ArrowLeft, ArrowRight, RefreshCw, KeyRound, AlertCircle, Copy, Check, Lock } from 'lucide-react';
import { StorageService } from '../services/storage';
import { SmsService } from '../services/smsService';
import { Visitor, VisitorGroup } from '../types';

interface GroupOtpVerificationPageProps {
  groupId: string;
  onBack: () => void;
  onProceedToGpsPermissions: (groupId: string) => void;
}

export const GroupOtpVerificationPage: React.FC<GroupOtpVerificationPageProps> = ({
  groupId,
  onBack,
  onProceedToGpsPermissions,
}) => {
  const [group, setGroup] = useState<VisitorGroup | null>(null);
  const [members, setMembers] = useState<Visitor[]>([]);

  // Input states per member: visitorId -> entered OTP string
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [otpErrors, setOtpErrors] = useState<Record<string, string>>({});
  const [dispatchedOtps, setDispatchedOtps] = useState<Record<string, string>>({}); // visitorId -> test code
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const loadedGroup = StorageService.getGroupById(groupId);
    if (loadedGroup) {
      setGroup(loadedGroup);
      const allVisitors = StorageService.getVisitors();
      const groupVisitors = allVisitors.filter((v) => loadedGroup.memberIds.includes(v.visitorId));
      setMembers(groupVisitors);

      // Auto-dispatch demo OTPs for any pending members
      const newDispatched: Record<string, string> = {};
      groupVisitors.forEach((m) => {
        if (m.otpVerificationStatus !== 'verified') {
          const res = SmsService.sendOtp(m.phone, m.visitorId);
          newDispatched[m.visitorId] = res.testCode;
        }
      });
      setDispatchedOtps(newDispatched);
    }
  }, [groupId]);

  if (!group || members.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center text-slate-600">
        <p>Loading group records...</p>
      </div>
    );
  }

  const allOtpsVerified = members.every((m) => m.otpVerificationStatus === 'verified');

  const handleVerifyMemberOtp = (visitorId: string) => {
    const code = otpInputs[visitorId] || '';
    if (!code.trim()) {
      setOtpErrors((prev) => ({ ...prev, [visitorId]: 'Please enter 6-digit OTP code.' }));
      return;
    }

    const res = SmsService.verifyOtp(visitorId, code);
    if (res.verified) {
      const updated = StorageService.updateVisitor(visitorId, {
        otpVerificationStatus: 'verified',
        otpVerifiedAt: new Date().toISOString(),
      });

      if (updated) {
        setMembers((prev) =>
          prev.map((m) => (m.visitorId === visitorId ? updated : m))
        );
        setOtpErrors((prev) => ({ ...prev, [visitorId]: '' }));
      }
    } else {
      setOtpErrors((prev) => ({ ...prev, [visitorId]: res.message }));
    }
  };

  const handleResendOtp = (visitorId: string, phone: string) => {
    const res = SmsService.sendOtp(phone, visitorId);
    setDispatchedOtps((prev) => ({ ...prev, [visitorId]: res.testCode }));
    setOtpErrors((prev) => ({ ...prev, [visitorId]: '' }));
    alert(`New demo OTP dispatched to ${SmsService.maskPhone(phone)}: ${res.testCode}`);
  };

  const handleAutoFillDemo = (visitorId: string) => {
    const code = dispatchedOtps[visitorId] || SmsService.getActiveDemoCode(visitorId) || '123456';
    setOtpInputs((prev) => ({ ...prev, [visitorId]: code }));
  };

  const handleCopyCode = (visitorId: string, code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedId(visitorId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6">
      {/* Top Breadcrumb */}
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className="inline-flex items-center space-x-1 text-xs font-medium text-[#667085] hover:text-[#17243A] transition-colors"
        >
          <ArrowLeft className="w-4 h-4 mr-1" />
          <span>Back to Face Scanning</span>
        </button>

        <span className="text-xs font-semibold text-[#1769D2] bg-[#EFF6FF] px-3 py-1 rounded-full border border-[#DBEAFE]">
          Phone OTP Verification
        </span>
      </div>

      {/* Header card */}
      <div className="apple-glass-card p-6 mb-6">
        <div className="flex items-center space-x-3 mb-3">
          <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
            <KeyRound className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#17243A]">Independent Member OTP Verification</h1>
            <p className="text-xs text-[#667085]">
              Each member must verify their phone number independently.
            </p>
          </div>
        </div>

        {/* Security Rule Alert */}
        <div className="bg-[#EFF6FF] border border-[#DBEAFE] rounded-2xl p-4 text-xs text-[#17243A] flex items-start space-x-3">
          <ShieldAlert className="w-5 h-5 text-[#1769D2] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-[#17243A]">Verified Identity Policy</p>
            <p className="text-[#667085] leading-relaxed mt-0.5">
              Each team member receives an individual SMS verification code on their personal device.
            </p>
          </div>
        </div>
      </div>

      {/* Member verification list */}
      <div className="space-y-4 mb-8">
        {members.map((member, idx) => {
          const isVerified = member.otpVerificationStatus === 'verified';
          const testOtp = dispatchedOtps[member.visitorId] || SmsService.getActiveDemoCode(member.visitorId) || '884192';

          return (
            <div
              key={member.visitorId}
              className={`rounded-3xl p-6 transition-all ${
                isVerified
                  ? 'glass-panel border-[#16A36A]/40 bg-[#16A36A]/[0.04]'
                  : 'glass-panel'
              }`}
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-center space-x-3.5">
                  {member.faceImagePath ? (
                    <img
                      src={member.faceImagePath}
                      alt={member.fullName}
                      className="w-12 h-12 rounded-2xl object-cover border-2 border-slate-200 shadow-xs"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center font-bold text-slate-600">
                      {idx + 1}
                    </div>
                  )}

                  <div>
                    <div className="flex items-center space-x-2">
                      <h3 className="font-bold text-sm text-navy-950">{member.fullName}</h3>
                      {member.isLeader && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                          Leader
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      Phone: <span className="font-semibold text-slate-700">{SmsService.maskPhone(member.phone)}</span> &bull; ID: {member.visitorId}
                    </p>
                  </div>
                </div>

                {/* Status Badge */}
                <div>
                  {isVerified ? (
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                      Phone Verified
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      <Lock className="w-3.5 h-3.5 mr-1 text-amber-600" />
                      Awaiting Verification
                    </span>
                  )}
                </div>
              </div>

              {/* Bottom Verification Action Area */}
              <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                {/* Transparent demo code badge */}
                <div className="flex items-center space-x-2 text-xs">
                  <span className="text-slate-400">Demo Code Dispatched:</span>
                  <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-md border border-blue-200">
                    {testOtp}
                  </span>
                  <button
                    onClick={() => handleCopyCode(member.visitorId, testOtp)}
                    className="p-1 text-slate-400 hover:text-slate-600"
                    title="Copy demo code"
                  >
                    {copiedId === member.visitorId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {!isVerified && (
                    <button
                      onClick={() => handleAutoFillDemo(member.visitorId)}
                      className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 underline ml-1"
                    >
                      Auto-fill
                    </button>
                  )}
                </div>

                {/* OTP Input and Verify button */}
                {!isVerified ? (
                  <div className="flex items-center space-x-2 w-full sm:w-auto">
                    <div>
                      <input
                        type="text"
                        maxLength={6}
                        placeholder="6-digit OTP"
                        value={otpInputs[member.visitorId] || ''}
                        onChange={(e) =>
                          setOtpInputs((prev) => ({ ...prev, [member.visitorId]: e.target.value }))
                        }
                        className="w-32 px-3 py-2 text-center font-mono font-bold tracking-widest text-sm glass-input"
                      />
                    </div>
                    <button
                      onClick={() => handleVerifyMemberOtp(member.visitorId)}
                      className="px-4 py-2 rounded-xl liquid-btn-primary font-bold text-xs"
                    >
                      Verify
                    </button>
                    <button
                      onClick={() => handleResendOtp(member.visitorId, member.phone)}
                      className="p-2 rounded-xl liquid-btn-secondary text-[#667085] text-xs"
                      title="Resend OTP SMS"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-emerald-600 font-semibold flex items-center space-x-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Verified independently via SMS OTP at {new Date(member.otpVerifiedAt || '').toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                )}
              </div>

              {otpErrors[member.visitorId] && (
                <p className="text-[11px] text-red-500 mt-2 font-medium">{otpErrors[member.visitorId]}</p>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Next Step Button */}
      <div className="glass-panel rounded-3xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="text-xs text-slate-600">
          {allOtpsVerified ? (
            <span className="text-emerald-700 font-semibold flex items-center space-x-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>All {members.length} members verified their phone numbers. Ready for GPS permission links.</span>
            </span>
          ) : (
            <span className="text-slate-500">
              {members.filter((m) => m.otpVerificationStatus === 'verified').length} of {members.length} members verified. All members must verify.
            </span>
          )}
        </div>

        <button
          onClick={() => onProceedToGpsPermissions(groupId)}
          disabled={!allOtpsVerified}
          className={`w-full sm:w-auto px-6 py-3 rounded-2xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md ${
            allOtpsVerified
              ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/25'
              : 'bg-slate-200 text-slate-400 cursor-not-allowed'
          }`}
        >
          <span>Proceed to Individual GPS Links</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

