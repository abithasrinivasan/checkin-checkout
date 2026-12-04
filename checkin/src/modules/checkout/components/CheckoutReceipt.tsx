import React, { useEffect } from 'react';
import {
  CheckCircle2,
  Printer,
  ShieldCheck,
  Clock,
  RefreshCw,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Visitor, VisitRecord } from '../../../types';
import {
  formatDateOnly,
  formatTimeOnly,
  formatElapsedTime,
  maskPhoneNumber,
} from '../../../utils/formatters';

interface CheckoutReceiptProps {
  visitor: Visitor;
  visitRecord: VisitRecord;
  checkoutTime?: string;
  phonePermitted?: boolean;
  onDone: () => void;
  isDemo?: boolean;
}

export const CheckoutReceipt: React.FC<CheckoutReceiptProps> = ({
  visitor,
  visitRecord,
  checkoutTime,
  phonePermitted = true,
  onDone,
  isDemo = false,
}) => {
  useEffect(() => {
    try {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#1769D2', '#2D80F2', '#10b981', '#38bdf8'],
      });
    } catch {
      // ignore confetti failures in headless/restricted environments
    }
  }, []);

  const entryTime = visitRecord.checkInTime || visitRecord.entryTime || visitRecord.createdAt;
  const exitTime =
    checkoutTime || visitRecord.checkOutTime || visitRecord.exitTime || new Date().toISOString();
  const elapsedDuration = formatElapsedTime(entryTime, exitTime);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-4 animate-scaleUp">
      {isDemo && (
        <div className="bg-amber-500 text-slate-950 font-extrabold text-xs uppercase tracking-wider py-2 px-4 rounded-2xl flex items-center justify-center gap-2 border-2 border-amber-600">
          <span>DEMO DATA — NOT A REAL VISIT</span>
        </div>
      )}

      <div className="apple-glass-card rounded-[28px] overflow-hidden">
        <div
          className="text-white py-3.5 px-5 flex items-center justify-between border-b border-white/35"
          style={{
            background: 'linear-gradient(135deg, #1660C8 0%, #2678EB 55%, #3B8DF6 100%)',
          }}
        >
          <div className="flex items-center space-x-2">
            <div className="w-7 h-7 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center backdrop-blur-xs">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <span className="font-extrabold text-sm text-white tracking-tight">
              Checkout Confirmed
            </span>
          </div>
          <span className="text-[10px] text-emerald-50 font-bold uppercase tracking-wider bg-emerald-500/25 px-2.5 py-0.5 rounded-full border border-emerald-200/45 backdrop-blur-xs">
            {visitRecord.status || 'CHECKED_OUT'}
          </span>
        </div>

        <div className="p-6 sm:p-7 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-emerald-100/90 text-emerald-600 border border-emerald-200/80 flex items-center justify-center mx-auto shadow-md shadow-emerald-500/15">
            <CheckCircle2 className="w-9 h-9 stroke-[2.5]" />
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-extrabold text-[#0F1E36] tracking-tight">
              Exit Confirmed!
            </h2>
            <p className="text-xs sm:text-sm text-[#475569] font-medium">
              Checkout Successful &bull; Campus departure recorded.
            </p>
          </div>

          <div className="glass-pill inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-semibold text-[#0F1E36]">
            <Clock className="w-4 h-4 text-[#1769D2]" />
            <span>
              Exit Time: {formatDateOnly(exitTime)} &bull; {formatTimeOnly(exitTime)}
            </span>
          </div>

          <div className="glass-surface-inner rounded-2xl p-4 text-left text-xs space-y-2">
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Visitor:</span>
              <span className="font-bold text-[#0F1E36]">{visitor.fullName}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Visitor ID:</span>
              <span className="font-mono font-bold text-[#0F1E36]">{visitor.visitorId}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Visit ID:</span>
              <span className="font-mono font-bold text-[#1769D2]">{visitRecord.visitId}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Mobile Number:</span>
              <span className="font-mono font-semibold text-[#0F1E36]">
                {phonePermitted && visitor.phone
                  ? maskPhoneNumber(visitor.phone)
                  : 'Restricted by authorization'}
              </span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Entry Time:</span>
              <span className="font-semibold text-[#0F1E36]">
                {entryTime
                  ? `${formatDateOnly(entryTime)} • ${formatTimeOnly(entryTime)}`
                  : 'Recorded at Gate'}
              </span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Elapsed Duration:</span>
              <span className="font-bold text-[#1769D2]">{elapsedDuration}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-200/60">
              <span className="text-slate-500">Exit Gate:</span>
              <span className="font-semibold text-[#0F1E36]">
                {visitRecord.gateName || visitRecord.gateId || 'North Main Gate'}
              </span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-slate-500">Final Status:</span>
              <span className="font-mono font-bold text-emerald-700">
                {visitRecord.status || 'CHECKED_OUT'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onDone}
            className="w-full liquid-btn-primary font-extrabold py-3.5 px-6 rounded-2xl transition-all transform active:scale-[0.99] cursor-pointer text-sm inline-flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Scan Another Pass</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="text-xs font-semibold text-[#1769D2] hover:text-[#1254AC] inline-flex items-center gap-1.5 transition-colors cursor-pointer py-1 px-3 print:hidden"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Departure Receipt</span>
          </button>
        </div>
      </div>
    </div>
  );
};
