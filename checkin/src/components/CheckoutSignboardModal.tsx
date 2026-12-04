import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, ExternalLink, Printer, ShieldCheck, LogOut, Info } from 'lucide-react';
import { Modal, Button, Badge } from './ui';
import { generateCheckoutQrUrl } from '../utils/qrUrlService';

interface CheckoutSignboardModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CheckoutSignboardModal: React.FC<CheckoutSignboardModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState<boolean>(false);

  // Dynamic reachable Checkout URL (zero tokens, zero PII)
  const { url: checkoutUrl, validation } = generateCheckoutQrUrl();

  const handleCopy = () => {
    navigator.clipboard.writeText(checkoutUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center space-x-2">
          <div className="w-7 h-7 rounded-lg bg-[#EFF6FF] text-[#1769D2] flex items-center justify-center border border-[#DBEAFE]">
            <LogOut className="w-4 h-4 text-[#1769D2]" />
          </div>
          <span>Exit Gate Signboard — Checkout QR</span>
        </div>
      }
      description="Station #01 • Departure Turnstiles & Reception Checkpoint"
      footer={
        <div className="w-full grid grid-cols-3 gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Printer className="w-3.5 h-3.5" />}
            onClick={handlePrint}
          >
            Print Sign
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
            onClick={() => window.open(checkoutUrl, '_blank')}
          >
            Open /checkout
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center text-center">
        {/* Signboard Visual Frame */}
        <div className="w-full glass-surface-inner p-6 rounded-2xl mb-4 flex flex-col items-center">
          <div className="flex items-center space-x-2 mb-2">
            <span className="font-bold text-sm tracking-tight text-[#17243A]">CampusPass</span>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#EAF3FF] text-[#1769D2] border border-[#DBEAFE]">
              Exit Gate 01
            </span>
          </div>

          <h3 className="text-base font-bold text-[#17243A] mb-3">
            CampusPass Checkout QR — Scan here to check out
          </h3>

          <div className="p-3 bg-white rounded-2xl border border-white/90 shadow-[0_6px_18px_rgba(31,70,120,0.06)] mb-3">
            <QRCodeSVG
              value={checkoutUrl}
              size={190}
              level="H"
              fgColor="#17243A"
              includeMargin={true}
              imageSettings={{
                src: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%231769D2'><path d='M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4'/><polyline points='16 17 21 12 16 7'/><line x1='21' y1='12' x2='9' y2='12'/></svg>",
                x: undefined,
                y: undefined,
                height: 34,
                width: 34,
                excavate: true,
              }}
            />
          </div>

          <p className="text-xs font-medium text-[#17243A]">
            Point your mobile camera here when departing campus
          </p>
          <p className="text-[11px] text-[#667085] mt-0.5">
            Opens the secure departure checkpoint to close your digital visit pass.
          </p>
        </div>

        {/* Security Disclosure */}
        <div className="w-full bg-[#EFF6FF] rounded-xl p-3 border border-[#DBEAFE] text-left text-xs text-[#17243A] mb-3 space-y-1">
          <div className="flex items-center space-x-1.5 font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 text-[#1769D2]" />
            <span>Zero-PII Checkout Architecture</span>
          </div>
          <p className="text-[11px] text-[#667085] leading-relaxed">
            This QR encodes strictly the checkout page URL. It contains no visitor IDs, no personal data,
            and no private tokens. Your private checkout token is verified securely from your mobile device.
          </p>
        </div>

        {/* URL Box with Copy */}
        <div className="w-full glass-surface-inner rounded-xl p-2.5 flex items-center justify-between text-xs text-[#17243A] font-mono truncate">
          <span className="truncate pr-2 font-medium">{checkoutUrl}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg bg-white/85 hover:bg-white border border-white/90 text-[#17243A] flex items-center space-x-1 shrink-0 transition-colors"
            title="Copy URL"
          >
            {copied ? <Check className="w-4 h-4 text-[#16A36A]" /> : <Copy className="w-4 h-4 text-[#667085]" />}
          </button>
        </div>
      </div>
    </Modal>
  );
};

