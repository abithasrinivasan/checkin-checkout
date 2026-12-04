import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, ExternalLink, ShieldCheck } from 'lucide-react';
import { Modal, Button, Badge } from './ui';
import { generateCheckInQrUrl } from '../utils/qrUrlService';

interface CampusQrModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CampusQrModal: React.FC<CampusQrModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState<boolean>(false);

  // Dynamic reachable check-in URL
  const { url: currentUrl } = generateCheckInQrUrl();

  const handleCopy = () => {
    navigator.clipboard.writeText(currentUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center space-x-2">
          <ShieldCheck className="w-5 h-5 text-blue-600" />
          <span>Campus Gate Official QR</span>
        </div>
      }
      description="Station #01 • North Main Entrance Signboard"
      footer={
        <div className="w-full grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
            onClick={() => window.open(currentUrl, '_blank')}
          >
            Simulate Mobile Scan
          </Button>
          <Button variant="primary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col items-center text-center">
        <div className="glass-surface-inner p-6 rounded-2xl mb-4 flex flex-col items-center">
          <div className="p-2.5 bg-white rounded-xl border border-white/90 shadow-[0_4px_16px_rgba(31,70,120,0.06)]">
            <QRCodeSVG
              value={currentUrl}
              size={200}
              level="H"
              fgColor="#17243A"
              includeMargin={true}
              imageSettings={{
                src: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='%231769D2'><path d='M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5'/></svg>",
                x: undefined,
                y: undefined,
                height: 36,
                width: 36,
                excavate: true,
              }}
            />
          </div>
          <Badge variant="info" size="sm" className="mt-3">
            Scan with any mobile camera
          </Badge>
        </div>

        <h4 className="text-base font-bold text-[#17243A] mb-1">Welcome to Our Campus</h4>
        <p className="text-xs text-[#667085] max-w-sm mb-4 leading-relaxed">
          Arriving individual visitors and group team leaders scan this physical QR sign to initiate registration.
          Personal data is never stored in the QR code itself.
        </p>

        <div className="w-full glass-surface-inner rounded-xl p-2.5 flex items-center justify-between text-xs text-[#17243A] mb-2 font-mono truncate">
          <span className="truncate pr-2">{currentUrl}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="p-1.5 rounded-lg bg-white/85 hover:bg-white border border-white/90 shadow-xs text-[#17243A] flex items-center space-x-1 shrink-0 transition-colors"
            title="Copy URL"
          >
            {copied ? <Check className="w-4 h-4 text-[#16A36A]" /> : <Copy className="w-4 h-4 text-[#667085]" />}
          </button>
        </div>
      </div>
    </Modal>
  );
};
