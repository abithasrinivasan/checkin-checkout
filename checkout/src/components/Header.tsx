import React, { useState, useEffect, useCallback } from 'react';
import { Shield, QrCode, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  supabase,
  AuthorizedStaffContext,
  getCurrentAuthorizedStaff,
  signOutStaff
} from '../services/supabase';
import { StaffAuthModal } from './StaffAuthModal';

export const Header: React.FC = () => {
  const [staffCtx, setStaffCtx] = useState<AuthorizedStaffContext>({
    authorized: false,
    signedIn: false,
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  const refreshStaffSession = useCallback(async () => {
    const ctx = await getCurrentAuthorizedStaff();
    setStaffCtx(ctx);
  }, []);

  useEffect(() => {
    void refreshStaffSession();
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void refreshStaffSession();
    });
    return () => {
      sub?.subscription?.unsubscribe();
    };
  }, [refreshStaffSession]);

  const handleSignOut = async () => {
    await signOutStaff();
    await refreshStaffSession();
  };

  return (
    <>
      <header className="sticky top-0 z-40 pt-3 sm:pt-4 px-3 sm:px-6 print:hidden">
        <div className="max-w-5xl mx-auto glass-nav rounded-2xl py-2.5 px-4 sm:px-5 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center space-x-3 group">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2D80F2] to-[#1769D2] flex items-center justify-center text-white shadow-md shadow-[#1769D2]/25 border border-white/60 group-hover:scale-105 transition-transform">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-extrabold text-base sm:text-lg tracking-tight text-[#17243A]">
                  CampusPass
                </span>
                <span
                  className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 rounded-full text-white shadow-xs"
                  style={{
                    background: 'linear-gradient(135deg, #2D80F2 0%, #1769D2 100%)',
                  }}
                >
                  Checkout
                </span>
              </div>
              <p className="text-[11px] text-[#475569] font-medium">
                Visitor Pass QR Departure Terminal
              </p>
            </div>
          </Link>

          <div className="flex items-center space-x-2.5">
            {import.meta.env.DEV && !import.meta.env.PROD && (
              <Link
                to="/dev-demo"
                className="inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-full bg-gradient-to-b from-[#FDE68A] to-[#F59E0B]/90 text-[#17243A] border border-white/80 shadow-sm hover:brightness-105 transition-all"
                title="DEVELOPMENT DEMO ONLY"
              >
                <QrCode className="w-3.5 h-3.5 text-[#78350F]" />
                <span>DEV DEMO QR</span>
              </Link>
            )}

            {staffCtx.authorized ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="liquid-btn-secondary inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-full cursor-pointer"
                title={`Signed in as ${staffCtx.role || 'STAFF'}. Click to sign out.`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>{staffCtx.role}</span>
                <LogOut className="w-3 h-3 text-[#475569]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="liquid-btn-secondary inline-flex items-center space-x-1.5 text-xs font-bold px-3.5 py-2 rounded-full cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-[#1769D2]" />
                <span>Staff Sign In</span>
              </button>
            )}

            <Link
              to="/scan"
              className="liquid-btn-primary inline-flex items-center space-x-1.5 text-xs font-bold px-4 py-2 rounded-full"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan Pass</span>
            </Link>
          </div>
        </div>
      </header>

      <StaffAuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthenticated={(ctx) => setStaffCtx(ctx)}
      />
    </>
  );
};
