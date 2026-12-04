import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Shield,
  Lock,
  User,
  ArrowRight,
  AlertCircle,
  Building2,
  Sparkles,
  CheckCircle2,
  KeyRound,
  Info
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Input, Card, Badge, Alert } from '../components/ui';
import { StorageService } from '../services/storage';

export const StaffLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isAuthenticated, user, isDemoMode, logout } = useAuth();

  const [identifier, setIdentifier] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Retrieve origin route from location state
  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || (user?.role === 'ADMIN' ? '/admin' : '/security');

  const isDev = import.meta.env.DEV;
  const isProduction = import.meta.env.PROD;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (isProduction && isDemoMode) {
      setErrorMessage('Critical: Offline Demo Mode is disabled in production builds. Firebase credentials required.');
      return;
    }

    if (!identifier.trim()) {
      setErrorMessage('Please enter your Staff Email, Badge Number, or User ID.');
      return;
    }

    setIsSubmitting(true);
    const result = await login(identifier, password);
    setIsSubmitting(false);

    if (result.success) {
      navigate(from, { replace: true });
    } else {
      setErrorMessage(result.message);
    }
  };

  const handleQuickDemoLogin = async (roleType: 'ADMIN' | 'GUARD') => {
    if (isProduction) {
      setErrorMessage('Demo login is permanently disabled in production builds.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    const staffUsers = StorageService.getSecurityUsers();
    const target = staffUsers.find((u) => (roleType === 'ADMIN' ? u.role === 'ADMIN' : u.role !== 'ADMIN'));

    if (target) {
      setIdentifier(target.badgeNumber);
      setPassword('123456');
      const result = await login(target.badgeNumber, '123456');
      setIsSubmitting(false);
      if (result.success) {
        navigate(roleType === 'ADMIN' ? '/admin' : '/security', { replace: true });
      } else {
        setErrorMessage(result.message);
      }
    } else {
      setIsSubmitting(false);
      setErrorMessage('No demo staff user found in storage.');
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-6">
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="inline-flex w-14 h-14 rounded-2xl bg-[#1769D2] items-center justify-center text-white shadow-[0_8px_24px_rgba(23,105,210,0.22)] mb-2">
            <Shield className="w-7 h-7 text-white stroke-[1.9]" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">
            CampusPass Staff Portal
          </h1>
          <p className="text-xs text-[#667085] max-w-sm mx-auto">
            Alpha College of Engineering &bull; Authorized Security &amp; Administrative Terminal
          </p>
        </div>

        {/* Already Logged In Banner */}
        {isAuthenticated && user && (
          <Card variant="raised" padding="md" className="border-[#DBEAFE] bg-[#EAF3FF]/65 space-y-3">
            <div className="flex items-center space-x-3 text-xs">
              <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
              <div>
                <p className="font-bold text-slate-900">Currently Authenticated</p>
                <p className="text-slate-600">
                  {user.fullName} &bull; Role: <strong className="font-mono text-blue-700">{user.role}</strong>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="primary"
                size="sm"
                className="w-full text-xs"
                onClick={() => navigate(user.role === 'ADMIN' ? '/admin' : '/security')}
              >
                Continue to {user.role === 'ADMIN' ? 'Admin Portal' : 'Guard Console'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="w-full text-xs"
                onClick={logout}
              >
                Sign Out
              </Button>
            </div>
          </Card>
        )}

        {/* Main Login Form */}
        <Card variant="raised" padding="lg" className="space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-white/75">
            <span className="text-xs uppercase font-bold tracking-wider text-slate-600">
              Staff Authentication
            </span>
            <Badge variant={isProduction ? 'primary' : isDemoMode ? 'warning' : 'success'} size="sm">
              {isProduction ? 'Production Auth' : isDemoMode ? 'Demo Auth Active' : 'Cloud Auth Active'}
            </Badge>
          </div>

          {errorMessage && (
            <Alert variant="danger" onDismiss={() => setErrorMessage(null)}>
              {errorMessage}
            </Alert>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <Input
              label="Staff Email or Badge Number"
              required
              placeholder="e.g. admin@campuspass.edu or BDG-901"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              leftIcon={<User className="w-4 h-4 text-[#1769D2]" />}
              autoComplete="username"
            />

            <Input
              label="Password or Security PIN"
              required
              type="password"
              placeholder="e.g. ••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              leftIcon={<Lock className="w-4 h-4 text-[#1769D2]" />}
              helperText={isDev && isDemoMode ? 'Demo default PIN: 123456' : undefined}
              autoComplete="current-password"
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full justify-center shadow-md shadow-blue-600/20"
              isLoading={isSubmitting}
              rightIcon={<ArrowRight className="w-4 h-4" />}
            >
              Sign In to Terminal
            </Button>
          </form>

          {/* Quick Demo Switcher (Strictly rendered ONLY in DEV environment when Demo Mode is active) */}
          {isDev && isDemoMode && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center space-x-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>One-Click Demo Credentials (DEV ONLY)</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleQuickDemoLogin('ADMIN')}
                  className="p-3 rounded-xl glass-surface-inner border-[#DBEAFE] hover:bg-[#EAF3FF]/80 text-left transition-all duration-200 group"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#17243A] text-xs">Admin Login</span>
                    <Badge variant="primary" size="sm">ADMIN</Badge>
                  </div>
                  <p className="text-[11px] text-[#667085] mt-1">Dr. Aris Thorne (BDG-001)</p>
                </button>

                <button
                  type="button"
                  onClick={() => handleQuickDemoLogin('GUARD')}
                  className="p-3 rounded-xl glass-surface-inner hover:bg-white/90 text-left transition-all duration-200 group"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#17243A] text-xs">Guard Login</span>
                    <Badge variant="default" size="sm">GUARD</Badge>
                  </div>
                  <p className="text-[11px] text-[#667085] mt-1">Rajesh Kumar (Gate 01)</p>
                </button>
              </div>
            </div>
          )}
        </Card>

        {/* Public Visitor Return Link */}
        <div className="text-center">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
          >
            &larr; Return to Public Visitor Registration
          </button>
        </div>
      </div>
    </div>
  );
};

