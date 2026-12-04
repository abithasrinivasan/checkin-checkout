import React from 'react';
import { Home, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center p-6">
      <div className="apple-glass-card rounded-[24px] p-8 max-w-md w-full text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl glass-surface-inner text-[#1769D2] flex items-center justify-center mx-auto shadow-sm">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Page Not Found</h2>
        <p className="text-sm text-slate-600 max-w-sm mx-auto">
          The requested checkout screen could not be located.
        </p>
        <div className="pt-2">
          <Link to="/" className="inline-block">
            <Button
              variant="primary"
              leftIcon={<Home className="w-4 h-4" />}
              className="liquid-btn-primary rounded-2xl px-6 py-3"
            >
              Return to Checkout
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
};

