import React from 'react';
import { LogOut, ArrowRight, ShieldCheck } from 'lucide-react';
import { Modal } from './ui/Modal';
import { Visitor, VisitRecord } from '../types';

interface ExitConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmExit: () => void;
  isProcessing: boolean;
  visitor: Visitor | null;
  visitRecord: VisitRecord | null;
  title?: string;
  cancelLabel?: string;
  confirmLabel?: string;
}

export const ExitConfirmationModal: React.FC<ExitConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirmExit,
  isProcessing,
  visitor,
  visitRecord,
  title = "Are you sure you want to complete your campus departure?",
  cancelLabel = "Cancel",
  confirmLabel = "Confirm Exit",
}) => {
  if (!visitor || !visitRecord) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="sm"
      showCloseButton={!isProcessing}
    >
      <div className="space-y-4 text-center py-2">
        {/* Exit Icon */}
        <div className="w-14 h-14 rounded-2xl glass-surface-inner flex items-center justify-center text-[#1769D2] mx-auto shadow-sm">
          <ArrowRight className="w-7 h-7 stroke-[2.5]" />
        </div>

        {/* Heading & Subtitle */}
        <div className="space-y-1.5 px-2">
          <h3 className="font-extrabold text-lg text-[#17243A] tracking-tight">
            {title}
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
            This will update your visit status and record the exit time.
          </p>
        </div>

        {/* Visitor Mini Badge */}
        <div className="glass-surface-inner p-3 rounded-2xl text-xs text-slate-600 flex items-center justify-between mx-2">
          <span className="font-semibold text-[#17243A]">{visitor.fullName}</span>
          <span className="font-mono text-[#1769D2] font-bold">{visitRecord.visitId}</span>
        </div>

        {/* Two Buttons: Go Back & Confirm Exit */}
        <div className="grid grid-cols-2 gap-3 pt-2 px-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            aria-label="Cancel and return to visitor details"
            className="liquid-btn-secondary py-3 px-4 rounded-2xl font-bold text-sm transition-all cursor-pointer active:scale-[0.98]"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            onClick={onConfirmExit}
            disabled={isProcessing}
            className="liquid-btn-primary py-3 px-4 rounded-2xl font-extrabold text-sm transition-all cursor-pointer active:scale-[0.98] flex items-center justify-center space-x-1.5"
          >
            <span>{isProcessing ? 'Exiting...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
