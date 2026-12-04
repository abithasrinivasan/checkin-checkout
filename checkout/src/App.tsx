import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AmbientBackground } from './components/AmbientBackground';
import { Header } from './components/Header';
import { CheckoutLandingPage } from './pages/CheckoutLandingPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { DevDemoQrPage } from './pages/DevDemoQrPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <div className="relative min-h-screen bg-[#F4F9FD] text-[#17243A] flex flex-col font-sans selection:bg-sky-200 selection:text-[#0F2C5C] overflow-x-hidden">
        <AmbientBackground />

        <div className="relative z-10 flex flex-col min-h-screen">
          <Header />

          <main className="flex-1 w-full max-w-5xl mx-auto px-2 sm:px-4">
            <Routes>
              {/* Primary Visitor Pass QR Scanner & Checkout Routes */}
              <Route path="/" element={<CheckoutLandingPage />} />
              <Route path="/checkout" element={<CheckoutLandingPage />} />
              <Route path="/scan" element={<CheckoutLandingPage />} />

              {/* DEVELOPMENT DEMO ONLY — excluded from production builds */}
              {import.meta.env.DEV && !import.meta.env.PROD && (
                <Route path="/dev-demo" element={<DevDemoQrPage />} />
              )}

              {/* Fixed signboard QR is disabled as a visitor identification mechanism */}
              <Route path="/signboard" element={<Navigate to="/" replace />} />
              <Route path="/qr" element={<Navigate to="/" replace />} />

              {/* 404 Fallback */}
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </main>

          <footer className="py-4 px-4 text-center text-xs text-[#475569] mt-auto print:hidden">
            <div className="max-w-5xl mx-auto glass-pill rounded-2xl py-2.5 px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
              <span>© {new Date().getFullYear()} CampusPass Systems. Turnstile Security &amp; Visitor Management.</span>
              <div className="flex items-center space-x-3 text-[11px] text-[#1769D2] font-semibold">
                <span>DPDP Act 2023 Compliant</span>
                <span className="text-slate-400">•</span>
                <span>Single-pass SHA-256</span>
                <span className="text-slate-400">•</span>
                <span>Opaque Pass QR • Fresh OTP</span>
              </div>
            </div>
          </footer>
        </div>
      </div>
    </BrowserRouter>
  );
};

export default App;

