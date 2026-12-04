import React from 'react';
import {
  User,
  Phone,
  Building2,
  Clock,
  Calendar,
  ShieldCheck,
  LogOut,
  Check,
  AlertCircle,
  IdCard,
  MapPin,
  Target
} from 'lucide-react';
import { Visitor, VisitRecord } from '../types';
import { formatDateOnly, formatTimeOnly, maskPhoneNumber } from '../utils/formatters';

interface VisitorDetailsCardProps {
  visitor: Visitor;
  visitRecord: VisitRecord;
  onStay: () => void;
  onInitiateExit: () => void;
  isDemo?: boolean;
  onResetDemo?: () => void;
}

export const VisitorDetailsCard: React.FC<VisitorDetailsCardProps> = ({
  visitor,
  visitRecord,
  onStay,
  onInitiateExit,
  isDemo = false,
  onResetDemo,
}) => {
  const checkInTime = visitRecord.checkInTime || visitRecord.entryTime || visitRecord.createdAt;
  const photoSrc = visitor.photoUrl || visitor.faceImagePath;
  const organization = visitor.companyName || visitor.organization || 'Campus Visitor';
  const hostDisplay = visitor.hostDepartment
    ? `${visitor.hostName || visitRecord.hostName || 'Campus Host'} (${visitor.hostDepartment})`
    : (visitor.hostName || visitRecord.hostName || 'Campus Administration');
  const assignedGate = visitRecord.gateName || visitRecord.gateId || 'North Main Gate';
  const visitStatus = visitRecord.status || 'INSIDE';

  return (
    <div className="w-full max-w-lg mx-auto space-y-4 animate-scale-in">
      {/* Demo Warning Banner */}
      {isDemo && (
        <div className="bg-amber-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider py-2 px-4 rounded-2xl flex items-center justify-between shadow-md border-2 border-amber-400">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-slate-950 shrink-0" />
            <span>DEMO DATA — NOT A REAL VISIT</span>
          </div>
          {onResetDemo && (
            <button
              onClick={onResetDemo}
              className="text-[11px] underline font-bold hover:text-white transition-colors"
            >
              Reset Demo
            </button>
          )}
        </div>
      )}

      {/* Main Visitor Card */}
      <div className="apple-glass-card rounded-[24px] overflow-hidden">
        {/* Card Header Bar */}
        <div
          className="text-white py-3.5 px-6 flex items-center justify-between"
          style={{
            background: 'linear-gradient(135deg, #1660C8 0%, #2678EB 55%, #3B8DF6 100%)',
          }}
        >
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center backdrop-blur-xs">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <span className="font-extrabold text-base text-white tracking-tight">CampusPass</span>
          </div>
          <span className="text-xs text-sky-100/95 font-medium">Verified Departure Pass</span>
        </div>

        <div className="p-6 sm:p-7 space-y-6">
          {/* Prominent Status Indicator: INSIDE */}
          <div className="flex items-center justify-center">
            <div className="glass-badge-success inline-flex items-center gap-2 px-4 py-1.5 rounded-full font-extrabold text-xs sm:text-sm tracking-wide">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>VISIT STATUS: {visitStatus}</span>
            </div>
          </div>

          {/* 1. Visitor Photo & 2. Visitor Name */}
          <div className="text-center space-y-2">
            <div className="w-24 h-24 rounded-2xl glass-surface-inner flex items-center justify-center text-[#1769D2] mx-auto overflow-hidden shadow-md">
              {photoSrc ? (
                <img
                  src={photoSrc}
                  alt={visitor.fullName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-11 h-11" />
              )}
            </div>
            <h2 className="text-2xl font-extrabold text-[#17243A] tracking-tight pt-1">
              {visitor.fullName}
            </h2>
            <p className="text-xs font-mono text-[#1769D2] font-bold">{visitor.visitorId}</p>
          </div>

          {/* 10 Required Visitor Details Grid */}
          <div className="glass-surface-inner rounded-2xl p-4 sm:p-5 text-xs sm:text-sm space-y-3">
            {/* 3. Visitor ID */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <IdCard className="w-4 h-4 text-[#1769D2]" />
                <span>Visitor ID</span>
              </div>
              <span className="font-mono font-bold text-[#17243A]">{visitor.visitorId}</span>
            </div>

            {/* 4. Masked Mobile Number */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <Phone className="w-4 h-4 text-[#1769D2]" />
                <span>Mobile Number</span>
              </div>
              <span className="font-mono font-semibold text-[#17243A]">{maskPhoneNumber(visitor.phone)}</span>
            </div>

            {/* 5. College / Organization */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <Building2 className="w-4 h-4 text-[#1769D2]" />
                <span>College / Organization</span>
              </div>
              <span className="font-semibold text-[#17243A] text-right max-w-[220px] truncate">
                {organization}
              </span>
            </div>

            {/* 6. Host Name */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <User className="w-4 h-4 text-[#1769D2]" />
                <span>Host Name</span>
              </div>
              <span className="font-semibold text-[#17243A] text-right max-w-[220px] truncate">
                {hostDisplay}
              </span>
            </div>

            {/* 7. Purpose */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <Target className="w-4 h-4 text-[#6366F1]" />
                <span>Purpose</span>
              </div>
              <span className="font-semibold text-[#17243A] text-right max-w-[220px] truncate">
                {visitor.purpose || visitRecord.purpose || 'Official Campus Visit'}
              </span>
            </div>

            {/* 8. Entry Date & Time */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <Calendar className="w-4 h-4 text-[#1769D2]" />
                <span>Entry Date &amp; Time</span>
              </div>
              <span className="font-semibold text-[#17243A] text-right">
                {formatDateOnly(checkInTime)} • {formatTimeOnly(checkInTime)}
              </span>
            </div>

            {/* 9. Assigned Gate */}
            <div className="flex items-center justify-between py-1 border-b border-slate-200/60">
              <div className="flex items-center gap-2 text-slate-600">
                <MapPin className="w-4 h-4 text-[#1769D2]" />
                <span>Assigned Gate</span>
              </div>
              <span className="font-semibold text-[#17243A]">{assignedGate}</span>
            </div>

            {/* 10. Visit Status */}
            <div className="flex items-center justify-between py-1">
              <div className="flex items-center gap-2 text-slate-600">
                <Clock className="w-4 h-4 text-[#1769D2]" />
                <span>Visit Status</span>
              </div>
              <span className="font-mono font-bold text-emerald-700">{visitStatus}</span>
            </div>
          </div>

          {/* STAY vs CHECK OUT Actions */}
          <div className="grid grid-cols-2 gap-3.5 pt-2">
            <button
              type="button"
              onClick={onStay}
              className="liquid-btn-secondary py-3.5 px-4 rounded-2xl transition-all flex flex-col items-center justify-center cursor-pointer active:scale-[0.98]"
            >
              <span className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 text-[#17243A]">
                <Check className="w-5 h-5 text-[#1769D2]" /> STAY
              </span>
              <span className="text-xs text-slate-600 font-medium pt-0.5">Keep visit active</span>
            </button>

            <button
              type="button"
              onClick={onInitiateExit}
              className="liquid-btn-primary py-3.5 px-4 rounded-2xl transition-all flex flex-col items-center justify-center cursor-pointer active:scale-[0.98]"
            >
              <span className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 text-white">
                <LogOut className="w-5 h-5 text-white" /> CHECK OUT
              </span>
              <span className="text-xs text-sky-100/95 font-medium pt-0.5">Complete departure</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
