import React, { useState, useEffect } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { CampusQrModal } from './components/CampusQrModal';
import { WelcomePage } from './pages/WelcomePage';
import { VisitorPortalPage } from './pages/VisitorPortalPage';
import { IndividualRegistrationPage } from './pages/IndividualRegistrationPage';
import { GroupRegistrationLeaderPage } from './pages/GroupRegistrationLeaderPage';
import { GroupFaceScanningPage } from './pages/GroupFaceScanningPage';
import { GroupOtpVerificationPage } from './pages/GroupOtpVerificationPage';
import { MemberGpsPermissionPage } from './pages/MemberGpsPermissionPage';
import { GroupReviewSubmissionPage } from './pages/GroupReviewSubmissionPage';
import { SecurityDashboardPage } from './pages/SecurityDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { StaffLoginPage } from './pages/StaffLoginPage';
import { AboutPage } from './pages/AboutPage';
import { QrCheckoutPage } from './pages/QrCheckoutPage';
import { CheckoutScannerPage } from './modules/checkout/pages/CheckoutScannerPage';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AmbientBackground } from './components/AmbientBackground';
import { AuthProvider } from './context/AuthContext';
import { StorageService } from './services/storage';

export const App: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [activeVisitorId, setActiveVisitorId] = useState<string | undefined>(undefined);
  const [isQrModalOpen, setIsQrModalOpen] = useState<boolean>(false);

  // Compute active navigation section for Navbar highlighting
  const getActiveNavId = (pathname: string): string => {
    if (pathname === '/' || pathname === '/welcome') return 'welcome';
    if (pathname.includes('individual')) return 'individual';
    if (pathname.includes('group')) return 'group-leader';
    if (pathname.includes('security')) return 'security';
    if (pathname.includes('admin')) return 'admin';
    if (pathname.includes('login')) return 'login';
    if (pathname.includes('about')) return 'about';
    return 'welcome';
  };

  // Check URL parameters for direct link navigation (e.g. member opening SMS link)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const token = params.get('token');
    const visitorId = params.get('visitorId');

    if (token && visitorId) {
      const visitor = StorageService.getVisitorByToken(token) || StorageService.getVisitorById(visitorId);
      if (visitor && visitor.groupId) {
        setActiveGroupId(visitor.groupId);
        setActiveVisitorId(visitor.visitorId);
        navigate('/group-gps');
      }
    }
  }, [location.search, navigate]);

  const handleNavigate = (page: string, params?: Record<string, string>) => {
    if (params?.groupId) {
      setActiveGroupId(params.groupId);
    }
    if (params?.visitorId) {
      setActiveVisitorId(params.visitorId);
    }

    if (page === 'welcome') navigate('/');
    else if (page === 'individual') navigate('/individual');
    else if (page === 'group-leader') navigate('/group-leader');
    else if (page === 'security') navigate('/security');
    else if (page === 'admin') navigate('/admin');
    else if (page === 'login') navigate('/login');
    else if (page === 'about') navigate('/about');
    else navigate(`/${page}`);

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadDemoScenario = () => {
    const demo = StorageService.seedSampleThreeMemberGroup();
    setActiveGroupId(demo.groupId);
    navigate('/security');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isVisitorPortal =
    location.pathname === '/' ||
    location.pathname === '/visitor' ||
    location.pathname === '/portal' ||
    location.pathname === '/welcome' ||
    location.pathname === '/checkout' ||
    location.pathname.startsWith('/checkout');

  return (
    <AuthProvider>
      <div className="min-h-screen flex flex-col bg-[#F5F8FC] text-[#17243A] font-['Inter',-apple-system,BlinkMacSystemFont,'SF_Pro_Text',sans-serif] selection:bg-[#1769D2] selection:text-white relative">
        {!isVisitorPortal && <AmbientBackground />}
        {!isVisitorPortal && (
          <div className="relative z-10">
            <Navbar
              currentPage={getActiveNavId(location.pathname)}
              onNavigate={handleNavigate}
              onOpenQrModal={() => setIsQrModalOpen(true)}
            />
          </div>
        )}

        <main className="flex-1 relative z-10">
          <Routes>
            {/* Stage 12: Modern Visitor Portal (Approved Mockup Experience) */}
            <Route path="/" element={<VisitorPortalPage />} />
            <Route path="/visitor" element={<VisitorPortalPage />} />
            <Route path="/portal" element={<VisitorPortalPage />} />
            <Route path="/welcome" element={<VisitorPortalPage />} />

            {/* Legacy Welcome / Kiosk Landing */}
            <Route
              path="/kiosk"
              element={
                <WelcomePage
                  onSelectFlow={(flow) => {
                    if (flow === 'individual') navigate('/individual');
                    if (flow === 'group') navigate('/group-leader');
                  }}
                  onOpenQrModal={() => setIsQrModalOpen(true)}
                  onLoadDemoScenario={handleLoadDemoScenario}
                />
              }
            />

            {/* Individual Visitor Registration */}
            <Route
              path="/individual"
              element={
                <IndividualRegistrationPage
                  onBack={() => navigate('/')}
                  onNavigateToSecurity={() => navigate('/security')}
                />
              }
            />
            <Route
              path="/register/individual"
              element={
                <IndividualRegistrationPage
                  onBack={() => navigate('/')}
                  onNavigateToSecurity={() => navigate('/security')}
                />
              }
            />

            {/* Group Registration - Team Leader */}
            <Route
              path="/group-leader"
              element={
                <GroupRegistrationLeaderPage
                  onBack={() => navigate('/')}
                  onProceedToFaceScan={(groupId) => {
                    setActiveGroupId(groupId);
                    navigate('/group-face');
                  }}
                />
              }
            />
            <Route
              path="/register/group"
              element={
                <GroupRegistrationLeaderPage
                  onBack={() => navigate('/')}
                  onProceedToFaceScan={(groupId) => {
                    setActiveGroupId(groupId);
                    navigate('/group-face');
                  }}
                />
              }
            />

            {/* Group Member Face Scanning */}
            <Route
              path="/group-face"
              element={
                <GroupFaceScanningPage
                  groupId={activeGroupId}
                  onBack={() => navigate('/group-leader')}
                  onProceedToOtpVerification={(groupId) => {
                    setActiveGroupId(groupId);
                    navigate('/group-otp');
                  }}
                />
              }
            />

            {/* Group Member OTP Verification */}
            <Route
              path="/group-otp"
              element={
                <GroupOtpVerificationPage
                  groupId={activeGroupId}
                  onBack={() => navigate('/group-face')}
                  onProceedToGpsPermissions={(groupId) => {
                    setActiveGroupId(groupId);
                    navigate('/group-gps');
                  }}
                />
              }
            />

            {/* Member GPS Permission */}
            <Route
              path="/group-gps"
              element={
                <MemberGpsPermissionPage
                  groupId={activeGroupId}
                  targetVisitorId={activeVisitorId}
                  onBack={() => navigate('/group-otp')}
                  onProceedToReview={(groupId) => {
                    setActiveGroupId(groupId);
                    navigate('/group-review');
                  }}
                />
              }
            />

            {/* Group Review and Submission */}
            <Route
              path="/group-review"
              element={
                <GroupReviewSubmissionPage
                  groupId={activeGroupId}
                  onBack={() => navigate('/group-gps')}
                  onRescanMemberFace={(groupId, _visitorId) => {
                    setActiveGroupId(groupId);
                    navigate('/group-face');
                  }}
                  onSubmitSuccess={() => navigate('/security')}
                />
              }
            />

            {/* Staff Authentication Gate */}
            <Route path="/login" element={<StaffLoginPage />} />
            <Route path="/staff/login" element={<StaffLoginPage />} />

            {/* Security Guard Console (Protected: SECURITY or ADMIN) */}
            <Route
              path="/security"
              element={
                <ProtectedRoute requiredRole={['SECURITY', 'GUARD', 'HEAD_SECURITY', 'ADMIN']}>
                  <SecurityDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/security/dashboard"
              element={
                <ProtectedRoute requiredRole={['SECURITY', 'GUARD', 'HEAD_SECURITY', 'ADMIN']}>
                  <SecurityDashboardPage />
                </ProtectedRoute>
              }
            />

            {/* Admin Dashboard & Reporting (Protected: ADMIN only) */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute requiredRole="ADMIN">
                  <AdminDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/dashboard"
              element={
                <ProtectedRoute requiredRole="ADMIN">
                  <AdminDashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/reports"
              element={
                <ProtectedRoute requiredRole="ADMIN">
                  <AdminDashboardPage />
                </ProtectedRoute>
              }
            />

            {/* Integrated Checkout Scanner Module */}
            <Route path="/checkout" element={<CheckoutScannerPage />} />
            <Route path="/checkout/scan" element={<CheckoutScannerPage />} />

            {/* Legacy Visitor Self-Checkout Route (Preserved) */}
            <Route path="/self-checkout" element={<QrCheckoutPage onBack={() => navigate('/')} />} />

            {/* About & Architecture Page */}
            <Route path="/about" element={<AboutPage onBack={() => navigate('/')} />} />
          </Routes>
        </main>

        {!isVisitorPortal && <Footer />}

        {/* Campus Gate QR Modal */}
        <CampusQrModal
          isOpen={isQrModalOpen}
          onClose={() => setIsQrModalOpen(false)}
        />
      </div>
    </AuthProvider>
  );
};
