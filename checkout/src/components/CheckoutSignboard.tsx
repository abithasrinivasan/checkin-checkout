import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Printer,
  Copy,
  Check,
  ShieldCheck,
  Smartphone,
  ExternalLink,
  Info,
  AlertCircle,
  QrCode
} from 'lucide-react';
import { generateCommonCheckoutQrUrl, getReachableCheckoutBaseUrl } from '../utils/qrUrlService';
import { Button } from './ui/Button';
import { Card } from './ui/Card';

export const CheckoutSignboard: React.FC = () => {
  const [copied, setCopied] = useState<boolean>(false);
  const checkoutUrl = generateCommonCheckoutQrUrl();

  const handleCopy = () => {
    navigator.clipboard.writeText(checkoutUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="w-full max-w-xl mx-auto space-y-5">
      {/* 1. Official Turnstile Gate Placard (Printable) */}
      <Card className="border-2 border-purple-900/30 shadow-2xl p-6 sm:p-8 text-center bg-white relative overflow-hidden">
        {/* Top Header Badge */}
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-100 text-purple-900 font-extrabold text-[11px] uppercase tracking-wider mb-4">
          <ShieldCheck className="w-4 h-4 text-purple-700" />
          Campus Security Turnstile Gate 01
        </div>

        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-1">
          CAMPUS CHECKOUT
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 font-medium mb-6">
          Scan this common QR with the same mobile phone used at check-in
        </p>

        {/* QR Code Container */}
        <div className="bg-slate-50 p-6 rounded-3xl border-2 border-dashed border-purple-300/80 inline-block shadow-inner mx-auto mb-6">
          <div className="bg-white p-4 rounded-2xl shadow-md">
            <QRCodeSVG
              value={checkoutUrl}
              size={240}
              level="H"
              includeMargin={false}
              className="mx-auto"
            />
          </div>
          <div className="mt-3 font-mono text-[11px] text-purple-900 font-semibold break-all max-w-[260px] mx-auto">
            {checkoutUrl}
          </div>
        </div>

        {/* Zero PII Notice */}
        <div className="bg-purple-50/80 border border-purple-200/80 rounded-xl p-3 text-left flex items-start gap-2.5 text-xs text-purple-950">
          <Info className="w-4 h-4 text-purple-700 flex-shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong className="font-bold">Zero-PII Privacy Invariant:</strong> This static QR code contains only the checkout application address. It contains zero visitor IDs, zero names, zero phone numbers, and zero private access tokens.
          </div>
        </div>

        {/* Instructions */}
        <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-3 gap-3 text-left">
          <div className="space-y-1">
            <span className="w-5 h-5 rounded-full bg-purple-700 text-white font-bold text-[11px] flex items-center justify-center">
              1
            </span>
            <p className="text-[11px] text-slate-700 font-medium leading-tight">
              Scan with Phone Camera
            </p>
          </div>
          <div className="space-y-1">
            <span className="w-5 h-5 rounded-full bg-purple-700 text-white font-bold text-[11px] flex items-center justify-center">
              2
            </span>
            <p className="text-[11px] text-slate-700 font-medium leading-tight">
              Verify On-Campus Visit
            </p>
          </div>
          <div className="space-y-1">
            <span className="w-5 h-5 rounded-full bg-purple-700 text-white font-bold text-[11px] flex items-center justify-center">
              3
            </span>
            <p className="text-[11px] text-slate-700 font-medium leading-tight">
              Confirm Exit & Departure
            </p>
          </div>
        </div>
      </Card>

      {/* 2. Controls / Actions (Hidden on Print) */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-white rounded-2xl border border-purple-100 shadow-sm print:hidden">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Smartphone className="w-4 h-4 text-purple-600" />
          <span>Mobile Reachable URL:</span>
          <span className="font-mono font-semibold text-purple-900 bg-purple-50 px-2 py-1 rounded-md">
            {checkoutUrl}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={handleCopy}
            leftIcon={copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          >
            {copied ? 'Copied' : 'Copy URL'}
          </Button>

          <Button
            variant="primary"
            size="sm"
            onClick={handlePrint}
            leftIcon={<Printer className="w-3.5 h-3.5" />}
          >
            Print Placard
          </Button>
        </div>
      </div>
    </div>
  );
};

