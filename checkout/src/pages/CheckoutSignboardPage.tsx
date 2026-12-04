import React from 'react';
import { CheckoutSignboard } from '../components/CheckoutSignboard';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';

export const CheckoutSignboardPage: React.FC = () => {
  return (
    <div className="py-6 px-4 sm:px-6 space-y-4">
      <div className="max-w-xl mx-auto flex items-center justify-between print:hidden">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-700 hover:text-purple-900 bg-white px-3 py-1.5 rounded-lg border border-purple-200/80 shadow-sm"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Checkout</span>
        </Link>
        <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
          Gate Turnstile Kiosk Display
        </span>
      </div>

      <CheckoutSignboard />
    </div>
  );
};

