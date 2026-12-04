import React, { useState } from 'react';
import {
  Shield,
  Users,
  UserCheck,
  QrCode,
  Sparkles,
  AlertCircle,
  Building2,
  Menu,
  X,
  Info,
  BarChart3,
  Lock,
  LogOut,
  User
} from 'lucide-react';
import { StorageService } from '../services/storage';
import { useAuth } from '../context/AuthContext';

interface NavbarProps {
  currentPage: string;
  onNavigate: (page: string, params?: Record<string, string>) => void;
  onOpenQrModal: () => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export const Navbar: React.FC<NavbarProps> = ({ currentPage, onNavigate, onOpenQrModal }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { isAuthenticated, user, isAdmin, isSecurity, logout } = useAuth();
  const stats = StorageService.getSecurityStats();

  const handleQuickSeed = () => {
    StorageService.seedSampleThreeMemberGroup();
    alert('Test 3-Member Group Scenario loaded successfully! Navigating to Security Dashboard.');
    onNavigate('security');
  };

  // Build navigation items conditionally based on authentication state
  const navItems: NavItem[] = [
    { id: 'welcome', label: 'Welcome / Home', icon: Building2 },
    { id: 'individual', label: 'Individual Visitor', icon: UserCheck },
    { id: 'group-leader', label: 'Group Registration', icon: Users },
  ];

  if (isAuthenticated) {
    if (isSecurity || isAdmin) {
      navItems.push({
        id: 'security',
        label: 'Guard Console',
        icon: Shield,
        badge: stats.currentlyInside,
      });
    }
    if (isAdmin) {
      navItems.push({
        id: 'admin',
        label: 'Admin Portal',
        icon: BarChart3,
      });
    }
  }

  navItems.push({ id: 'about', label: 'About & Policy', icon: Info });

  return (
    <header className="sticky top-0 z-40 glass-nav border-x-0 border-t-0 text-[#17243A]">
      {/* Top Demo Banner */}
      <div className="bg-[#EAF3FF]/65 px-4 py-1.5 text-xs text-[#667085] border-b border-white/75 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EFF6FF] text-[#1769D2] border border-[#DBEAFE]">
            <AlertCircle className="w-3 h-3 mr-1" />
            Demo Environment
          </span>
          <span className="hidden sm:inline text-[#667085]">
            Session Storage &bull; SMS Simulation &bull; Live Camera Scanning
          </span>
        </div>
        <div className="flex items-center space-x-2">
          <button
            onClick={handleQuickSeed}
            className="inline-flex items-center px-3 py-1 rounded-full bg-[#1769D2] hover:bg-[#1358B5] text-white font-medium text-xs transition-colors"
            title="Load sample test group with 1 leader and 2 members"
          >
            <Sparkles className="w-3.5 h-3.5 mr-1" />
            Load 3-Member Test Scenario
          </button>
        </div>
      </div>

      {/* Main Navigation Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <div
            onClick={() => onNavigate('welcome')}
            className="flex items-center space-x-3 cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#1769D2] group-hover:scale-[1.03] transition-transform">
              <Shield className="w-5 h-5 text-[#1769D2] stroke-[2]" />
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <span className="font-bold text-xl tracking-tight text-[#17243A]">Campus<span className="text-[#1769D2]">Pass</span></span>
                <span className="text-[10px] uppercase font-semibold tracking-wider px-1.5 py-0.5 rounded-full bg-[#EFF6FF] text-[#1769D2] border border-[#DBEAFE]">VMS</span>
              </div>
              <p className="text-[11px] text-[#667085] -mt-0.5">College &amp; Institution Access Control</p>
            </div>
          </div>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center space-x-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentPage === item.id || (item.id === 'group-leader' && currentPage.startsWith('group-'));
              return (
                <button
                  key={item.id}
                  onClick={() => onNavigate(item.id)}
                  className={`flex items-center space-x-2 px-3.5 py-2 rounded-full text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-[#1769D2] text-white shadow-xs font-semibold'
                      : 'text-[#667085] hover:text-[#17243A] hover:bg-[#F5F8FC]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className={`ml-1 px-2 py-0.5 text-[11px] font-semibold rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-[#EFF6FF] text-[#1769D2]'}`}>
                      {item.badge} inside
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Action Buttons: Staff Auth & Campus Gate QR */}
          <div className="hidden md:flex items-center space-x-2.5">
            <button
              onClick={onOpenQrModal}
              className="inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full liquid-btn-secondary text-xs font-medium"
            >
              <QrCode className="w-3.5 h-3.5 text-[#1769D2]" />
              <span>Campus QR</span>
            </button>

            {isAuthenticated && user ? (
              <div className="flex items-center space-x-1.5 glass-pill rounded-full px-3 py-1 text-xs">
                <div className="flex items-center space-x-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
                  <span className="text-[#17243A] font-semibold max-w-[110px] truncate">{user.fullName}</span>
                  <span className="text-[10px] uppercase font-semibold text-[#1769D2] font-mono">({user.role})</span>
                </div>
                <button
                  onClick={async () => {
                    await logout();
                    onNavigate('welcome');
                  }}
                  className="ml-1 text-[#667085] hover:text-[#DC4545] p-0.5 rounded transition-colors"
                  title="Sign Out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => onNavigate('login')}
                className="inline-flex items-center space-x-1.5 px-4 py-1.5 rounded-full bg-[#1769D2] hover:bg-[#1358B5] text-white text-xs font-semibold transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Staff Sign In</span>
              </button>
            )}
          </div>

          {/* Mobile Menu Button */}
          <div className="flex md:hidden items-center space-x-2">
            <button
              onClick={onOpenQrModal}
              className="p-2 rounded-xl bg-white text-[#1769D2] border border-[#E5EAF2]"
              title="Show Campus QR"
            >
              <QrCode className="w-5 h-5" />
            </button>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-xl bg-white text-[#17243A] hover:bg-[#F5F8FC] border border-[#E5EAF2]"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-white border-b border-[#E5EAF2] px-4 pt-2 pb-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.id || (item.id === 'group-leader' && currentPage.startsWith('group-'));
            return (
              <button
                key={item.id}
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate(item.id);
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                  isActive
                    ? 'bg-[#1769D2] text-white'
                    : 'text-[#17243A] hover:bg-[#F5F8FC]'
                }`}
              >
                <div className="flex items-center space-x-3">
                  <Icon className="w-5 h-5" />
                  <span>{item.label}</span>
                </div>
                {item.badge !== undefined && (
                  <span className={`px-2 py-0.5 text-xs rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-[#EFF6FF] text-[#1769D2]'}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-2 border-t border-[#E5EAF2]">
            {isAuthenticated && user ? (
              <button
                onClick={async () => {
                  setMobileMenuOpen(false);
                  await logout();
                  onNavigate('welcome');
                }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium text-[#DC4545] hover:bg-[#FEF2F2]"
              >
                <span>Sign Out ({user.fullName})</span>
                <LogOut className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigate('login');
                }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold bg-[#1769D2] text-white"
              >
                <span>Staff Sign In</span>
                <Lock className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

