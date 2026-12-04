import React, { useState } from 'react';
import { ShieldCheck, Lock, AlertCircle, LogIn } from 'lucide-react';
import { Modal } from './ui/Modal';
import {
  AuthorizedStaffContext,
  signInStaffWithPassword
} from '../services/supabase';

interface StaffAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (staff: AuthorizedStaffContext) => void;
}

export const StaffAuthModal: React.FC<StaffAuthModalProps> = ({
  isOpen,
  onClose,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMsg(null);

    const res = await signInStaffWithPassword(email, password);
    setIsSubmitting(false);

    if (!res.authorized) {
      setErrorMsg(res.reason || 'Authorized staff sign-in failed.');
      return;
    }

    setPassword('');
    onAuthenticated(res);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Authorized Staff Sign In" maxWidth="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="glass-surface-inner rounded-2xl p-3 flex items-start gap-2.5 text-xs text-[#475569]">
          <ShieldCheck className="w-4 h-4 text-[#1769D2] shrink-0 mt-0.5" />
          <span>
            Sign in with your Supabase Auth account holding an active{' '}
            <strong className="text-[#17243A]">ADMIN</strong> or{' '}
            <strong className="text-[#17243A]">SECURITY / STAFF</strong> role.
            Your session JWT is sent to <code className="font-mono text-[#1769D2]">verify-visitor-token</code>.
          </span>
        </div>

        {errorMsg && (
          <div className="rounded-2xl bg-rose-50/90 border border-rose-200 p-3 flex items-start gap-2 text-xs text-rose-800 font-medium">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            Staff Email
          </label>
          <input
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="staff@campus.edu"
            className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm text-[#17243A] placeholder:text-slate-400"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#17243A] mb-1">
            Password
          </label>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="glass-input w-full px-3.5 py-2.5 rounded-xl text-sm text-[#17243A] placeholder:text-slate-400"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="liquid-btn-secondary px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="liquid-btn-primary px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSubmitting ? <Lock className="w-3.5 h-3.5 animate-pulse" /> : <LogIn className="w-3.5 h-3.5" />}
            <span>{isSubmitting ? 'Signing In...' : 'Sign In'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
