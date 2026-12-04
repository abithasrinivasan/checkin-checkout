import React, { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { CampusQrModal } from '../components/CampusQrModal';

export const MainLayout: React.FC = () => {
  const [isQrModalOpen, setIsQrModalOpen] = useState<boolean>(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Map route to active page ID for Navbar highlighting
  const getActiveNavId = (path: string): string => {
    if (path === '/' || path === '/welcome') return 'welcome';
    if (path.startsWith('/individual') || path.startsWith('/register/individual')) return 'individual';
    if (path.startsWith('/group')) return 'group-leader';
    if (path.startsWith('/security')) return 'security';
    if (path.startsWith('/about')) return 'about';
    return 'welcome';
  };

  const handleNavigate = (page: string) => {
    if (page === 'welcome') navigate('/');
    else if (page === 'individual') navigate('/individual');
    else if (page === 'group-leader') navigate('/group-leader');
    else if (page === 'security') navigate('/security');
    else if (page === 'about') navigate('/about');
    else navigate(`/${page}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 font-['Plus_Jakarta_Sans',sans-serif] selection:bg-blue-100 selection:text-blue-900">
      <Navbar
        currentPage={getActiveNavId(location.pathname)}
        onNavigate={handleNavigate}
        onOpenQrModal={() => setIsQrModalOpen(true)}
      />

      <main className="flex-1">
        <Outlet context={{ openQrModal: () => setIsQrModalOpen(true) }} />
      </main>

      <Footer />

      <CampusQrModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
      />
    </div>
  );
};

