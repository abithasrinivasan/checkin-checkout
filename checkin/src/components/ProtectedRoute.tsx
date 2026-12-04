import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert, Shield, ArrowRight, LogOut, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Card, Badge } from './ui';
import { SecurityRole } from '../types';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: SecurityRole | SecurityRole[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, requiredRole }) => {
  const { isAuthenticated, user, role, isLoading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // 1. Loading State
  if (isLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center space-y-4 px-4">
        <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center text-white animate-pulse shadow-lg shadow-blue-600/30">
          <Shield className="w-6 h-6 animate-spin" />
        </div>
        <p className="text-sm font-semibold text-slate-700">Verifying Staff Authorization...</p>
        <span className="text-xs text-slate-400">CampusPass Security Subsystem</span>
      </div>
    );
  }

  // 2. Unauthenticated State -> Redirect to Login
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 3. Role Authorization Check
  if (requiredRole) {
    const requiredRoles = Array.isArray(requiredRole) ? requiredRole : [requiredRole];
    
    // Normalize role comparison:
    // ADMIN has superset privileges and can access both ADMIN and SECURITY routes.
    const isAuthorized =
      role === 'ADMIN' ||
      requiredRoles.includes(role as SecurityRole) ||
      (requiredRoles.includes('SECURITY') && (role === 'GUARD' || role === 'HEAD_SECURITY'));

    if (!isAuthorized) {
      return (
        <div className="max-w-2xl mx-auto py-16 px-4">
          <Card variant="raised" padding="lg" className="border-[#DC4545]/25 space-y-6 text-center">
            <div className="w-16 h-16 rounded-2xl bg-[#DC4545]/10 border border-[#DC4545]/25 flex items-center justify-center text-[#DC4545] mx-auto shadow-xs">
              <ShieldAlert className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <Badge variant="danger" size="md">
                HTTP 403 &bull; Access Denied
              </Badge>
              <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">
                Insufficient Staff Privileges
              </h2>
              <p className="text-sm text-[#667085] max-w-md mx-auto">
                Your authenticated account (<strong>{user.fullName}</strong>, Role: <span className="font-mono font-bold text-[#DC4545]">{role}</span>) does not possess the institutional authority required for this section.
              </p>
            </div>

            <div className="p-4 rounded-xl glass-surface-inner text-left text-xs text-[#667085] space-y-1.5">
              <div className="flex justify-between">
                <span>Account Identity:</span>
                <strong className="text-[#17243A]">{user.fullName} ({user.badgeNumber})</strong>
              </div>
              <div className="flex justify-between">
                <span>Current Role Authority:</span>
                <Badge variant="default" size="sm">{role}</Badge>
              </div>
              <div className="flex justify-between">
                <span>Required Authority:</span>
                <Badge variant="primary" size="sm">{requiredRoles.join(' or ')}</Badge>
              </div>
              <div className="flex justify-between">
                <span>Assigned Gate Checkpoint:</span>
                <span className="text-[#17243A] font-semibold">{user.assignedGateName}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <Button
                variant="primary"
                size="md"
                leftIcon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => navigate('/security')}
              >
                Go to Guard Console
              </Button>

              <Button
                variant="outline"
                size="md"
                leftIcon={<LogOut className="w-4 h-4" />}
                onClick={async () => {
                  await logout();
                  navigate('/login');
                }}
              >
                Switch Account
              </Button>
            </div>
          </Card>
        </div>
      );
    }
  }

  // 4. Authorized -> Render children
  return <>{children}</>;
};

