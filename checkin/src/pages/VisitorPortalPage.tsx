import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Shield,
  ShieldCheck,
  GraduationCap,
  QrCode,
  ScanQrCode,
  Camera,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Clock,
  User,
  UserRound,
  UserPlus,
  UserRoundPlus,
  Phone,
  Briefcase,
  Building2,
  Landmark,
  UserCheck,
  Smartphone,
  Zap,
  AlertCircle,
  Home,
  House,
  Check,
  RefreshCw,
  Info,
  LogOut,
  Navigation,
  FileText,
  Ticket,
  TicketCheck,
  Lock,
  Sparkles,
  ChevronRight,
  Eye,
  XCircle,
  Edit3,
  Headphones,
  Headset,
  X,
  Menu,
  HelpCircle,
  Loader2,
  Copy,
  ExternalLink,
  Globe,
  Settings,
  Settings2,
  Wifi,
  ChevronDown,
  Link2,
  Play,
  BarChart3,
  ChartNoAxesColumnIncreasing,
  Users,
  Download,
  Printer,
  Send,
  Minus,
  Plus
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import confetti from 'canvas-confetti';
import { CameraCapture } from '../components/CameraCapture';
import { AmbientBackground } from '../components/AmbientBackground';
import { QrScannerModal, QrScanRouteResult } from '../components/QrScannerModal';
import { StorageService } from '../services/storage';
import { LocationService, LocationReading } from '../services/locationService';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { SupabaseDataService } from '../services/supabaseDataService';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { APP_CONFIG, CAMPUS_GEOFENCE_CONFIG } from '../config/constants';
import { AdditionalVisitorInfo, Visitor, VisitorGroup, VisitRecord, GeofenceStatus } from '../types';
import {
  generateCheckInQrUrl,
  generateOpaqueCheckoutToken,
  buildCheckoutPassQrPayload,
  getReachableLanIp
} from '../utils/qrUrlService';
import { saveActiveCheckoutSession } from '../utils/checkoutCredentialService';

// Types for the Visitor Portal View States matching the 6 Mockup Screens
export type VisitorPortalScreen =
  | 'welcome'        // Mockup Screen 1: Welcome Page
  | 'register'       // Mockup Screen 2: Registration Form
  | 'otp'            // Mockup Screen 3: OTP Verification
  | 'consent-face'   // Prompt Section 4: Consent & Face Capture
  | 'pass'           // Mockup Screen 4: Visitor Pass
  | 'active-visit'   // Mockup Screen 5: Live Tracking / Active Visit
  | 'checkout';      // Mockup Screen 6: Checkout Confirmation & Success

type TrackingState = 'NOT_STARTED' | 'TRACKING' | 'STALE' | 'LOCATION_UNAVAILABLE' | 'PERMISSION_DENIED';

interface RegistrationFormState {
  fullName: string;
  phone: string;
  visitorCount: number;
  additionalVisitors: AdditionalVisitorInfo[];
  purpose: string;
  customPurpose: string;
  hostName: string;
  organization: string;
}

export const VisitorPortalPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // Screen State
  const initialScreen = (searchParams.get('screen') as VisitorPortalScreen) || 'welcome';
  const [currentScreen, setCurrentScreen] = useState<VisitorPortalScreen>(initialScreen);

  // Active Visitor and Visit Record State
  const [activeVisitor, setActiveVisitor] = useState<Visitor | null>(null);
  const [activeVisit, setActiveVisit] = useState<VisitRecord | null>(null);
  const [groupPassMembers, setGroupPassMembers] = useState<Array<{ visitor: Visitor; visit: VisitRecord }>>([]);

  // Form State
  const [formData, setFormData] = useState<RegistrationFormState>({
    fullName: '',
    phone: '',
    visitorCount: 1,
    additionalVisitors: [],
    purpose: 'Meeting',
    customPurpose: '',
    hostName: '',
    organization: '',
  });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // OTP State
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpTimer, setOtpTimer] = useState<number>(45);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isOtpVerifying, setIsOtpVerifying] = useState<boolean>(false);
  const [isOtpVerified, setIsOtpVerified] = useState<boolean>(false);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Consent & Photo State
  const [consentAgreed, setConsentAgreed] = useState<boolean>(false);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [consentError, setConsentError] = useState<string | null>(null);

  // Top Nav Modal States
  const [isSupportModalOpen, setIsSupportModalOpen] = useState<boolean>(false);
  const [isNoticeModalOpen, setIsNoticeModalOpen] = useState<boolean>(false);
  const [noticeModalContent, setNoticeModalContent] = useState<{
    title: string;
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Support Modal & QR Scanner States
  const [supportName, setSupportName] = useState<string>('');
  const [supportMessage, setSupportMessage] = useState<string>('');
  const [supportSubmitted, setSupportSubmitted] = useState<boolean>(false);
  const [isQrScannerOpen, setIsQrScannerOpen] = useState<boolean>(false);
  const checkoutQrContainerRef = useRef<HTMLDivElement | null>(null);

  // Live Tracking / GPS State (Screen 5)
  const [trackingState, setTrackingState] = useState<TrackingState>('NOT_STARTED');
  const [currentReading, setCurrentReading] = useState<LocationReading | null>(null);
  const [gpsErrorMsg, setGpsErrorMsg] = useState<string | null>(null);
  const [lastLocationUpdateTime, setLastLocationUpdateTime] = useState<string>('');

  // Checkout State (Screen 6)
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false);
  const [checkoutComplete, setCheckoutComplete] = useState<boolean>(false);
  const [checkoutRecord, setCheckoutRecord] = useState<VisitRecord | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Load existing visitor if query params present or check recent inside visitors
  useEffect(() => {
    const screenParam = searchParams.get('screen') as VisitorPortalScreen | null;
    if (screenParam) {
      setCurrentScreen(screenParam);
    }

    const queryVisitorId = searchParams.get('visitorId');
    const queryToken = searchParams.get('token');

    if (queryVisitorId) {
      const visitor = StorageService.getVisitorById(queryVisitorId);
      if (visitor) {
        setActiveVisitor(visitor);
        const record = StorageService.getVisitRecordByVisitorId(queryVisitorId);
        if (record) {
          setActiveVisit(record);
          if (record.status === 'INSIDE' || record.entryStatus === 'approved_inside') {
            if (!searchParams.get('screen')) setCurrentScreen('active-visit');
          } else if (record.status === 'CHECKED_OUT' || record.entryStatus === 'exited') {
            setCheckoutRecord(record);
            setCheckoutComplete(true);
            if (!searchParams.get('screen')) setCurrentScreen('checkout');
          } else {
            if (!searchParams.get('screen')) setCurrentScreen('pass');
          }
        }
      }
    } else {
      // Check if there's a recent active visitor in local storage
      const allVisitors = StorageService.getVisitors();
      const allRecords = StorageService.getVisitRecords();
      const insidePair = allVisitors.find((v) => {
        const r = allRecords.find((rec) => rec.visitorId === v.visitorId);
        return r && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside');
      });
      if (insidePair) {
        const r = allRecords.find((rec) => rec.visitorId === insidePair.visitorId);
        setActiveVisitor(insidePair);
        if (r) setActiveVisit(r);
      }
    }
  }, [searchParams]);

  // Component unmount cleanup: ensure GPS watcher is guaranteed stopped
  useEffect(() => {
    return () => {
      LocationService.stopWatchingPosition();
    };
  }, []);

  // Realtime subscription & fallback polling for active visit status changes
  useEffect(() => {
    if (!activeVisit?.visitId && !activeVisitor?.visitorId) return;

    let isMounted = true;
    let channel: RealtimeChannel | null = null;

    const handleCheckedOutTransition = (checkoutTime?: string) => {
      // 1. Immediately terminate GPS watcher
      LocationService.stopWatchingPosition();
      setTrackingState('NOT_STARTED');

      // 2. Clear active Realtime channel if any
      if (channel && supabase) {
        supabase.removeChannel(channel).catch(() => { });
        channel = null;
      }

      // 3. Mark checkout complete and transition screen
      const now = checkoutTime || new Date().toISOString();
      const rec: VisitRecord = {
        visitId: activeVisit?.visitId || '',
        visitorId: activeVisitor?.visitorId || '',
        entryTime: activeVisit?.entryTime,
        exitTime: now,
        status: 'CHECKED_OUT',
        entryStatus: 'exited',
        exitStatus: 'exited_normal',
        purpose: activeVisit?.purpose,
        hostName: activeVisit?.hostName || activeVisitor?.hostName,
        gateId: activeVisit?.gateId,
        createdAt: activeVisit?.createdAt || now,
      };
      setCheckoutRecord(rec);
      setActiveVisit(rec);
      setCheckoutComplete(true);
      setCurrentScreen('checkout');
    };

    // 1. Set up Supabase Realtime channel if configured
    if (isSupabaseConfigured && supabase && activeVisit?.visitId) {
      const channelName = `visit-status-${activeVisit.visitId}-${Date.now()}`;
      channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'visit_records',
            filter: `visit_id=eq.${activeVisit.visitId}`,
          },
          (payload) => {
            if (!isMounted) return;
            const updated = payload.new as any;
            if (updated && (updated.status === 'CHECKED_OUT' || updated.entry_status === 'exited')) {
              handleCheckedOutTransition(updated.check_out_time);
            } else if (updated && (updated.status === 'INSIDE' || updated.status === 'APPROVED')) {
              setActiveVisit((prev) => (prev ? { ...prev, status: updated.status } : null));
            }
          }
        )
        .subscribe();
    }

    // 2. Fallback periodic poll (handles missed Realtime events, local demo mode, or network reconnection)
    const interval = setInterval(async () => {
      if (!isMounted) return;

      // Check Supabase if configured
      if (isSupabaseConfigured && supabase && activeVisit?.visitId) {
        try {
          const { data, error } = await supabase
            .from('visit_records')
            .select('status, check_out_time, check_in_time')
            .eq('visit_id', activeVisit.visitId)
            .maybeSingle();

          if (!error && data) {
            if (data.status === 'CHECKED_OUT') {
              handleCheckedOutTransition(data.check_out_time);
              return;
            } else if (data.status === 'INSIDE' || data.status === 'APPROVED') {
              setActiveVisit((prev) => (prev ? { ...prev, status: data.status } : null));
            }
          }
        } catch {
          // Non-fatal fallback poll error
        }
      }

      // Check LocalStorage fallback
      if (activeVisitor?.visitorId) {
        const updatedVisitor = StorageService.getVisitorById(activeVisitor.visitorId);
        const updatedRecord = StorageService.getVisitRecordByVisitorId(activeVisitor.visitorId);

        if (updatedVisitor && isMounted) setActiveVisitor(updatedVisitor);
        if (updatedRecord && isMounted) {
          if (updatedRecord.status === 'CHECKED_OUT' || updatedRecord.entryStatus === 'exited') {
            handleCheckedOutTransition(updatedRecord.exitTime);
            return;
          }
          setActiveVisit(updatedRecord);
        }
      }
    }, 3000);

    return () => {
      isMounted = false;
      clearInterval(interval);
      if (channel && supabase) {
        supabase.removeChannel(channel).catch(() => { });
      }
    };
  }, [activeVisit?.visitId, activeVisitor?.visitorId]);

  // OTP Countdown Timer
  useEffect(() => {
    if (currentScreen !== 'otp') return;
    if (otpTimer <= 0) return;

    const timer = setInterval(() => {
      setOtpTimer((prev) => prev - 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [currentScreen, otpTimer]);

  // GPS Tracking disabled on check-in active visit screen
  useEffect(() => {
    LocationService.stopWatchingPosition();
    setTrackingState('NOT_STARTED');
  }, [currentScreen]);

  // Trigger celebratory confetti
  const triggerConfetti = () => {
    try {
      confetti({
        particleCount: 60,
        spread: 60,
        origin: { y: 0.6 },
      });
    } catch {
      // Ignore if canvas-confetti fails
    }
  };

  // --- Handlers: Registration Form ---
  const minVisitors = APP_CONFIG.registration.minVisitorsPerPass;
  const maxVisitors = APP_CONFIG.registration.maxVisitorsPerPass;

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleVisitorCountDelta = (delta: number) => {
    setFormData((prev) => {
      const clamped = Math.max(minVisitors, Math.min(maxVisitors, prev.visitorCount + delta));
      const neededExtra = Math.max(0, clamped - 1);
      const updatedAdditional = [...prev.additionalVisitors];
      while (updatedAdditional.length < neededExtra) {
        updatedAdditional.push({ fullName: '', phone: '' });
      }
      return {
        ...prev,
        visitorCount: clamped,
        additionalVisitors: updatedAdditional,
      };
    });
    if (formErrors.visitorCount) {
      setFormErrors((prev) => ({ ...prev, visitorCount: '' }));
    }
  };

  const handleAdditionalVisitorChange = (
    index: number,
    field: 'fullName' | 'phone',
    value: string
  ) => {
    setFormData((prev) => {
      const next = [...prev.additionalVisitors];
      next[index] = {
        fullName: next[index]?.fullName || '',
        phone: next[index]?.phone || '',
        [field]: value,
      };
      return { ...prev, additionalVisitors: next };
    });

    const errKey = `additionalVisitor_${index}_${field}`;
    if (formErrors[errKey]) {
      setFormErrors((prev) => ({ ...prev, [errKey]: '' }));
    }
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};

    if (!formData.fullName.trim() || formData.fullName.trim().length < 3) {
      errors.fullName = 'Full legal name is required (min 3 characters).';
    }

    const cleanPhone = formData.phone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      errors.phone = 'Please enter a valid 10-digit mobile number.';
    }

    if (
      !Number.isInteger(formData.visitorCount) ||
      formData.visitorCount < minVisitors ||
      formData.visitorCount > maxVisitors
    ) {
      errors.visitorCount = `Number of visitors must be between ${minVisitors} and ${maxVisitors} per pass.`;
    }

    if (formData.visitorCount > 1) {
      const extraCount = formData.visitorCount - 1;
      for (let idx = 0; idx < extraCount; idx++) {
        const companion = formData.additionalVisitors[idx];
        if (!companion?.fullName?.trim() || companion.fullName.trim().length < 2) {
          errors[`additionalVisitor_${idx}_fullName`] = `Visitor ${idx + 2} full name is required.`;
        }
        if (companion?.phone?.trim()) {
          const companionDigits = companion.phone.replace(/\D/g, '');
          if (companionDigits.length < 10) {
            errors[`additionalVisitor_${idx}_phone`] = `Enter a valid 10-digit number or leave blank.`;
          }
        }
      }
    }

    if (!formData.purpose) {
      errors.purpose = 'Please select the purpose of your visit.';
    }

    if (!formData.hostName.trim()) {
      errors.hostName = 'Host or department contact person is required.';
    }

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSendOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setOtpTimer(45);
    setOtpDigits(['', '', '', '', '', '']);
    setOtpError(null);
    setCurrentScreen('otp');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // --- Handlers: OTP Verification ---
  const handleOtpDigitChange = (index: number, value: string) => {
    const char = value.slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = char;
    setOtpDigits(newDigits);
    setOtpError(null);

    // Auto-advance
    if (char && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pastedData) {
      const newDigits = [...otpDigits];
      for (let i = 0; i < pastedData.length; i++) {
        newDigits[i] = pastedData[i];
      }
      setOtpDigits(newDigits);
      const nextFocus = Math.min(pastedData.length, 5);
      otpInputRefs.current[nextFocus]?.focus();
    }
  };

  const handleVerifyOtp = () => {
    const enteredCode = otpDigits.join('');
    if (enteredCode.length !== 6) {
      setOtpError('Please enter all 6 digits of the verification code.');
      return;
    }

    setIsOtpVerifying(true);
    setOtpError(null);

    setTimeout(() => {
      // Mock verification accepts any 6-digit code or standard demo 123456
      setIsOtpVerifying(false);
      setIsOtpVerified(true);
      setCurrentScreen('consent-face');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }, 600);
  };

  const handleResendOtp = () => {
    setOtpTimer(45);
    setOtpDigits(['', '', '', '', '', '']);
    setOtpError(null);
    otpInputRefs.current[0]?.focus();
  };

  // --- Handlers: Consent & Face Photo ---
  const handleCompleteRegistration = () => {
    if (!consentAgreed) {
      setConsentError('Please confirm privacy and location consent to proceed.');
      return;
    }
    if (!capturedPhoto) {
      setConsentError('Gate verification photo is mandatory. Please capture your photo with the camera to complete registration.');
      return;
    }
    setConsentError(null);
    setIsSubmitting(true);

    setTimeout(async () => {
      const timestamp = new Date().toISOString();
      const year = new Date().getFullYear();
      const effectivePurpose = formData.purpose === 'Other' ? formData.customPurpose : formData.purpose;
      const normalizedPhone = `+91 ${formData.phone.replace(/\D/g, '')}`;

      const normalizedCompanions: AdditionalVisitorInfo[] =
        formData.visitorCount > 1
          ? formData.additionalVisitors
            .slice(0, formData.visitorCount - 1)
            .map((companion) => ({
              fullName: companion.fullName.trim(),
              phone: companion.phone?.trim() || undefined,
            }))
          : [];

      try {
        if (formData.visitorCount > 1 && normalizedCompanions.length > 0) {
          // Group visit protection: every member receives an independent visitor record,
          // independent visit record, independent private GPS token, and independent opaque Checkout QR token.
          const groupSuffix = Math.floor(1000 + Math.random() * 9000);
          const groupId = `GRP-${year}-${groupSuffix}`;

          const allDrafts = [
            { fullName: formData.fullName.trim(), phone: normalizedPhone, isLeader: true },
            ...normalizedCompanions.map((c) => ({
              fullName: c.fullName,
              phone: c.phone || normalizedPhone,
              isLeader: false,
            })),
          ];

          const draftMembers: Visitor[] = allDrafts.map((m, idx) => {
            const rawNum = Math.floor(1000 + Math.random() * 9000);
            const vId = `CPV-${year}-${idx === 0 ? 'LDR' : `M${idx + 1}`}-${rawNum}`;
            return {
              visitorId: vId,
              fullName: m.fullName,
              phone: m.phone,
              companyName: formData.organization.trim() || undefined,
              purpose: effectivePurpose,
              hostName: formData.hostName.trim(),
              hostDepartment: 'General Campus',
              groupId,
              isLeader: m.isLeader,
              faceImagePath: m.isLeader ? capturedPhoto : undefined,
              faceVerificationStatus: m.isLeader ? 'verified' : 'pending',
              otpVerificationStatus: m.isLeader ? 'verified' : 'pending',
              otpVerifiedAt: m.isLeader ? timestamp : undefined,
              gpsPermissionStatus: 'not_requested',
              consentGiven: true,
              createdAt: timestamp,
              individualAccessToken: `tok_${Math.random().toString(36).substring(2, 10)}_${idx}`,
              checkoutQrToken: generateOpaqueCheckoutToken(),
            };
          });

          const draftVisits: VisitRecord[] = draftMembers.map((m, idx) => ({
            visitId: `VIS-${year}-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
            visitorId: m.visitorId,
            groupId,
            gateId: 'gate-01',
            gateName: 'North Main Gate',
            entryStatus: 'registered',
            status: 'PENDING',
            exitStatus: 'not_entered',
            purpose: effectivePurpose,
            hostName: formData.hostName.trim(),
            createdAt: timestamp,
          }));

          const draftGroup: VisitorGroup = {
            groupId,
            companyName: formData.organization.trim() || `${formData.fullName.trim()} Group`,
            leaderId: draftMembers[0].visitorId,
            leaderName: draftMembers[0].fullName,
            leaderPhone: draftMembers[0].phone,
            purpose: effectivePurpose,
            hostName: formData.hostName.trim(),
            hostDepartment: 'General Campus',
            expectedCount: draftMembers.length,
            createdAt: timestamp,
            groupStatus: 'PENDING',
            memberIds: draftMembers.map((m) => m.visitorId),
          };

          const regResult = await SupabaseDataService.registerGroupWithBackend({
            group: draftGroup,
            members: draftMembers,
            visitRecords: draftVisits,
          });

          regResult.members.forEach((m) => StorageService.saveVisitor(m));
          regResult.visitRecords.forEach((r) => StorageService.saveVisitRecord(r));
          StorageService.saveGroup(regResult.group);

          const leaderVisitor = regResult.members[0];
          const leaderVisit = regResult.visitRecords[0];

          saveActiveCheckoutSession({
            token: leaderVisitor.individualAccessToken || '',
            visitorId: leaderVisitor.visitorId,
            visitId: leaderVisit.visitId,
            phone: leaderVisitor.phone,
          });

          setGroupPassMembers(
            regResult.members.map((m, i) => ({ visitor: m, visit: regResult.visitRecords[i] }))
          );
          setActiveVisitor(leaderVisitor);
          setActiveVisit(leaderVisit);
        } else {
          // Single individual registration
          const rawNum = Math.floor(1000 + Math.random() * 9000);
          const generatedVisitorId = `CPV-${year}-${rawNum}`;
          const generatedVisitId = `VIS-${year}-${Date.now().toString(36).toUpperCase()}`;
          const token = `tok_${Math.random().toString(36).substring(2, 10)}`;
          const checkoutToken = generateOpaqueCheckoutToken();

          const draftVisitor: Visitor = {
            visitorId: generatedVisitorId,
            fullName: formData.fullName.trim(),
            phone: normalizedPhone,
            companyName: formData.organization.trim() || undefined,
            purpose: effectivePurpose,
            hostName: formData.hostName.trim(),
            hostDepartment: 'General Campus',
            visitorCount: 1,
            isLeader: false,
            faceImagePath: capturedPhoto,
            faceVerificationStatus: 'verified',
            otpVerificationStatus: 'verified',
            otpVerifiedAt: timestamp,
            gpsPermissionStatus: 'not_requested',
            consentGiven: true,
            createdAt: timestamp,
            individualAccessToken: token,
            checkoutQrToken: checkoutToken,
          };

          const draftVisit: VisitRecord = {
            visitId: generatedVisitId,
            visitorId: generatedVisitorId,
            gateId: 'gate-01',
            gateName: 'North Main Gate',
            entryStatus: 'registered',
            status: 'PENDING',
            exitStatus: 'not_entered',
            purpose: draftVisitor.purpose,
            hostName: draftVisitor.hostName,
            visitorCount: 1,
            createdAt: timestamp,
          };

          const regResult = await SupabaseDataService.registerVisitorWithBackend({
            visitor: draftVisitor,
            visitRecord: draftVisit,
          });

          StorageService.saveVisitor(regResult.visitor);
          StorageService.saveVisitRecord(regResult.visitRecord);

          saveActiveCheckoutSession({
            token: regResult.token,
            visitorId: regResult.visitor.visitorId,
            visitId: regResult.visitRecord.visitId,
            phone: regResult.visitor.phone,
          });

          setGroupPassMembers([]);
          setActiveVisitor(regResult.visitor);
          setActiveVisit(regResult.visitRecord);
        }

        setIsSubmitting(false);
        setCurrentScreen('pass');
        triggerConfetti();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        console.error('[VisitorRegistration] Registration error:', err);
        setIsSubmitting(false);
        setConsentError((err as Error).message || 'Failed to save registration in database.');
      }
    }, 700);
  };

  // --- Handlers: Checkout ---
  const handleExecuteCheckout = async () => {
    if (!activeVisitor || !activeVisit) return;
    setIsCheckingOut(true);
    setCheckoutError(null);

    // Stop location tracking immediately to prevent post-checkout GPS broadcasts
    LocationService.stopWatchingPosition();
    setTrackingState('NOT_STARTED');

    try {
      if (isSupabaseConfigured && supabase) {
        const res = await SupabaseDataService.recordVisitorExit(
          activeVisitor.visitorId,
          activeVisitor.individualAccessToken
        );
        if (res.success) {
          const now = new Date().toISOString();
          const rec: VisitRecord = {
            ...activeVisit,
            status: 'CHECKED_OUT',
            exitStatus: 'exited_normal',
            exitTime: now,
          };
          setCheckoutRecord(rec);
          setActiveVisit(rec);
          setCheckoutComplete(true);
          triggerConfetti();
        } else {
          setCheckoutError(res.message || 'Unable to complete checkout.');
        }
      } else {
        const res = StorageService.selfCheckoutVisitor(
          activeVisitor.visitorId,
          activeVisitor.individualAccessToken
        );
        if (res.success && res.visitRecord) {
          setCheckoutRecord(res.visitRecord);
          setActiveVisit(res.visitRecord);
          setCheckoutComplete(true);
          triggerConfetti();
        } else {
          setCheckoutError(res.message || 'Unable to complete checkout.');
        }
      }
    } catch (err: unknown) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout operation failed.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  // --- Handler: Live QR Scanner Validation & Routing ---
  const handleValidQrScan = useCallback(
    (rawPayload: string): QrScanRouteResult => {
      const trimmed = rawPayload.trim();

      // 1. Check URL payloads (e.g. Campus Check-in QR or Departure Checkout QR)
      let parsed: URL | null = null;
      try {
        if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
          parsed = new URL(trimmed);
        } else if (trimmed.startsWith('/')) {
          parsed = new URL(trimmed, window.location.origin);
        }
      } catch {
        parsed = null;
      }

      if (parsed) {
        const pathname = parsed.pathname.toLowerCase();
        const screenParam = parsed.searchParams.get('screen');
        const scannedVisitorId = parsed.searchParams.get('visitorId');

        if (pathname === '/checkout' || pathname.startsWith('/checkout/')) {
          window.setTimeout(() => {
            setIsQrScannerOpen(false);
            navigate(`${parsed!.pathname}${parsed!.search}`);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }, 350);
          return { valid: true, message: 'Checkout QR recognized. Opening departure terminal...' };
        }

        if (pathname === '/individual' || pathname === '/register/individual') {
          window.setTimeout(() => {
            setIsQrScannerOpen(false);
            navigate('/individual');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }, 350);
          return { valid: true, message: 'Individual registration QR verified.' };
        }

        if (pathname === '/group-leader') {
          window.setTimeout(() => {
            setIsQrScannerOpen(false);
            navigate('/group-leader');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }, 350);
          return { valid: true, message: 'Group registration QR verified.' };
        }

        const isCampusPassVisitorRoute =
          pathname === '/visitor' ||
          pathname === '/portal' ||
          pathname === '/welcome' ||
          pathname === '/register' ||
          pathname === '/';

        if (!isCampusPassVisitorRoute) {
          return {
            valid: false,
            message: 'Unrecognized QR code URL. Please scan an official CampusPass QR code.',
          };
        }

        if (scannedVisitorId) {
          const visitor = StorageService.getVisitorById(scannedVisitorId);
          if (visitor) {
            const record = StorageService.getVisitRecordByVisitorId(scannedVisitorId);
            const targetScreen: VisitorPortalScreen =
              screenParam === 'checkout' || screenParam === 'pass' || screenParam === 'active-visit'
                ? screenParam
                : record?.status === 'INSIDE'
                  ? 'active-visit'
                  : 'pass';

            window.setTimeout(() => {
              setActiveVisitor(visitor);
              if (record) setActiveVisit(record);
              setIsQrScannerOpen(false);
              setCurrentScreen(targetScreen);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }, 350);
            return { valid: true, message: `Pass verified for ${visitor.fullName}.` };
          }
        }

        const nextScreen: VisitorPortalScreen =
          screenParam === 'checkout' ||
            screenParam === 'pass' ||
            screenParam === 'active-visit' ||
            screenParam === 'register'
            ? screenParam
            : 'register';

        window.setTimeout(() => {
          setIsQrScannerOpen(false);
          setCurrentScreen(nextScreen);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }, 350);
        return { valid: true, message: 'Check-in QR verified. Opening Visitor Registration...' };
      }

      // 2. Check opaque Visitor Pass Checkout QR payloads (CPQR.v1.*)
      if (trimmed.startsWith('CPQR.v1.')) {
        window.setTimeout(() => {
          setIsQrScannerOpen(false);
          navigate('/checkout');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }, 350);
        return { valid: true, message: 'Checkout Pass QR detected. Opening Checkout scanner...' };
      }

      // 3. Check raw Visitor Pass ID payloads (e.g. CPV-2026-1234)
      const matchedVisitor = StorageService.getVisitorById(trimmed);
      if (matchedVisitor) {
        const record = StorageService.getVisitRecordByVisitorId(matchedVisitor.visitorId);
        const targetScreen: VisitorPortalScreen =
          record?.status === 'INSIDE' ? 'active-visit' : 'pass';
        window.setTimeout(() => {
          setActiveVisitor(matchedVisitor);
          if (record) setActiveVisit(record);
          setIsQrScannerOpen(false);
          setCurrentScreen(targetScreen);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }, 350);
        return { valid: true, message: `Visitor pass found for ${matchedVisitor.fullName}.` };
      }

      return {
        valid: false,
        message: 'Invalid QR code. Please scan an official CampusPass Check-in or Visitor Pass QR code.',
      };
    },
    [navigate]
  );

  // --- Helper: Format Duration ---
  const calculateDuration = (startTime?: string, endTime?: string) => {
    if (!startTime) return 'Active';
    const start = new Date(startTime).getTime();
    const end = endTime ? new Date(endTime).getTime() : Date.now();
    const mins = Math.max(1, Math.floor((end - start) / (1000 * 60)));
    if (mins < 60) return `${mins} mins`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs} hr ${remMins} mins`;
  };

  // Dynamic Check-In QR URL Resolution & State
  const [customQrHost, setCustomQrHost] = useState<string>('');
  const [tempCustomHostInput, setTempCustomHostInput] = useState<string>('');
  const [isCopiedQrUrl, setIsCopiedQrUrl] = useState<boolean>(false);
  const [isQrHostModalOpen, setIsQrHostModalOpen] = useState<boolean>(false);

  const checkInQr = useMemo(() => {
    return generateCheckInQrUrl(customQrHost || undefined);
  }, [customQrHost]);

  const checkInUrl = checkInQr.url;

  const checkoutQrPayload = useMemo(() => {
    if (!activeVisitor || !activeVisit) return '';
    if (activeVisit.status !== 'INSIDE' && activeVisit.entryStatus !== 'approved_inside') {
      return '';
    }
    if (!activeVisitor.checkoutQrToken) {
      return '';
    }
    return buildCheckoutPassQrPayload(activeVisitor.checkoutQrToken);
  }, [activeVisitor, activeVisit]);

  const hasValidActivePass = Boolean(
    activeVisitor &&
    activeVisit &&
    (activeVisit.status === 'INSIDE' || activeVisit.status === 'APPROVED' || activeVisit.entryStatus === 'approved_inside') &&
    activeVisit.status !== 'CHECKED_OUT'
  );

  // Download generated QR SVG cleanly as SVG file
  const handleDownloadQrSvg = (containerRef: React.RefObject<HTMLDivElement>, filename: string) => {
    const svg = containerRef.current?.querySelector('svg');
    if (!svg) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Shared Minimal Apple Glass Card Header (Back button + vertical divider + centered CampusPass logo)
  const renderCardHeader = (onBack: () => void, rightSlot?: React.ReactNode) => (
    <div className="flex items-center justify-between pb-2">
      <div className="flex items-center space-x-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back"
          className="w-10 h-10 rounded-full glass-step-circle hover:bg-white/85 flex items-center justify-center text-[#1769D2] transition-all"
        >
          <ArrowLeft className="w-4 h-4 stroke-[2]" />
        </button>
        <div className="w-[1px] h-6 bg-[#CBD8EA]/70" />
      </div>

      <div className="flex items-center space-x-2">
        <div className="w-8 h-8 rounded-xl flex items-center justify-center relative">
          <Shield className="w-7 h-7 text-[#1769D2] stroke-[2] fill-white" />
          <span className="absolute text-[10px] font-bold text-[#0F1E36]">C</span>
        </div>
        <span className="font-bold text-lg tracking-tight text-[#0F1E36]">
          Campus<span className="text-[#1769D2]">Pass</span>
        </span>
      </div>

      <div className="min-w-[52px] flex justify-end">{rightSlot}</div>
    </div>
  );

  // Shared 4-Step Progress Indicator (Details -> Verify -> Consent -> Complete)
  const renderStepProgress = (activeStep: 1 | 2 | 3 | 4) => {
    const steps = [
      { id: 1, label: 'Details' },
      { id: 2, label: 'Verify' },
      { id: 3, label: 'Consent' },
      { id: 4, label: 'Complete' },
    ] as const;

    return (
      <div className="flex items-center justify-between px-1 sm:px-2 py-1">
        {steps.map((step, index) => {
          const isDone = step.id < activeStep || (activeStep === 1 && step.id === 1) || (activeStep === 4 && step.id === 4);
          const isCurrent = step.id === activeStep;
          const isCompletedConnector = step.id < activeStep;

          return (
            <React.Fragment key={step.id}>
              <div className="flex flex-col items-center space-y-1.5">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold transition-all ${isCurrent || isDone
                      ? 'glass-step-circle-active'
                      : 'glass-step-circle'
                    }`}
                >
                  {step.id < activeStep || (activeStep === 1 && step.id === 1) || (activeStep === 4 && step.id === 4) ? (
                    <Check className="w-4 h-4 stroke-[2.2]" />
                  ) : (
                    step.id
                  )}
                </div>
                <span
                  className={`text-[11px] font-medium ${isCurrent || step.id < activeStep ? 'text-[#1769D2] font-semibold' : 'text-[#526277]'
                    }`}
                >
                  {step.label}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div
                  className={`flex-1 h-[1.5px] mx-2 -mt-5 transition-colors ${isCompletedConnector ? 'bg-[#1769D2]' : 'bg-[#CBD8EA]/75'
                    }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F5F8FC] text-[#17243A] flex flex-col font-['Inter',-apple-system,BlinkMacSystemFont,'SF_Pro_Text',sans-serif] relative overflow-x-hidden selection:bg-[#1769D2] selection:text-white">
      {/* 1. Ambient Background with Subtle Daylight Campus & Glass Atmosphere */}
      <AmbientBackground />

      {/* 2. Floating Glass Navigation Bar (Consistent Minimal Apple Light Glass) */}
      <header className="relative z-30 pt-6 pb-2 px-4 sm:px-5 lg:px-8 max-w-[1400px] mx-auto w-full">
        <div className="flex items-center justify-between gap-2 lg:gap-4">
          {/* Left: Shield Logo & Branding */}
          <div
            className="flex items-center space-x-2 lg:space-x-3.5 cursor-pointer group shrink-0"
            onClick={() => {
              setCurrentScreen('welcome');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <div className="w-8 h-8 lg:w-10 lg:h-10 rounded-xl flex items-center justify-center relative group-hover:scale-[1.03] transition-transform shrink-0">
              <Shield className="w-7 h-7 lg:w-8 lg:h-8 text-[#1769D2] stroke-[2] fill-white/80" />
              <span className="absolute text-[11px] lg:text-[12px] font-bold text-[#0F1E36] tracking-tight">C</span>
            </div>
            <div className="hidden lg:block w-[1px] h-7 bg-[#E5EAF2]" />
            <div className="whitespace-nowrap">
              <div className="flex items-center">
                <span className="font-bold text-lg sm:text-[19px] lg:text-2xl tracking-tight text-[#0F1E36]">
                  Campus<span className="text-[#1769D2]">Pass</span>
                </span>
              </div>
              <p className="hidden sm:block text-[10px] lg:text-[11px] font-medium text-[#3B4B61] lg:tracking-wide leading-tight">
                College &amp; Institution Access Control
              </p>
            </div>
          </div>

          {/* Middle: Floating Frosted Glass Navigation Container */}
          <nav className="hidden md:flex items-center space-x-0.5 lg:space-x-1 p-1 lg:p-1.5 rounded-full glass-nav shrink-0">
            <button
              onClick={() => {
                setCurrentScreen('welcome');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`px-2 lg:px-3.5 py-1.5 lg:py-2 rounded-full text-xs font-medium flex items-center space-x-1.5 whitespace-nowrap shrink-0 transition-all ${currentScreen === 'welcome'
                ? 'liquid-btn-primary text-white font-semibold'
                : 'text-[#475569] hover:text-[#0F1E36] hover:bg-white/60'
                }`}
            >
              <House className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8] shrink-0" />
              <span>Home</span>
            </button>

            <button
              onClick={() => {
                setCurrentScreen('register');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`px-2 lg:px-3.5 py-1.5 lg:py-2 rounded-full text-xs font-medium flex items-center space-x-1.5 whitespace-nowrap shrink-0 transition-all ${currentScreen === 'register' || currentScreen === 'otp' || currentScreen === 'consent-face'
                ? 'liquid-btn-primary text-white font-semibold'
                : 'text-[#475569] hover:text-[#0F1E36] hover:bg-white/60'
                }`}
            >
              <UserRoundPlus className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8] shrink-0" />
              <span>Register</span>
            </button>

            <button
              onClick={() => {
                if (hasValidActivePass) {
                  if (activeVisit?.status === 'INSIDE') setCurrentScreen('active-visit');
                  else setCurrentScreen('pass');
                } else {
                  setCurrentScreen('register');
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`px-2 lg:px-3.5 py-1.5 lg:py-2 rounded-full text-xs font-medium flex items-center space-x-1.5 whitespace-nowrap shrink-0 transition-all ${currentScreen === 'active-visit'
                ? 'liquid-btn-primary text-white font-semibold'
                : 'text-[#475569] hover:text-[#0F1E36] hover:bg-white/60'
                }`}
            >
              <ScanQrCode className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8] shrink-0" />
              <span>Check-in</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigate('/checkout');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="px-2 lg:px-3.5 py-1.5 lg:py-2 rounded-full text-xs font-medium text-[#475569] hover:text-[#0F1E36] hover:bg-white/60 flex items-center space-x-1.5 whitespace-nowrap shrink-0 transition-all"
            >
              <LogOut className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8] shrink-0" />
              <span>Checkout</span>
            </button>

            <button
              onClick={() => {
                if (hasValidActivePass) {
                  if (activeVisit?.status === 'INSIDE') setCurrentScreen('active-visit');
                  else setCurrentScreen('pass');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                } else {
                  setNoticeModalContent({
                    title: 'Visitor Pass Information',
                    message: 'No active visitor pass was found for this session. Please register first at the gate to generate your digital visitor pass.',
                    actionLabel: 'Register Visitor',
                    onAction: () => {
                      setIsNoticeModalOpen(false);
                      setCurrentScreen('register');
                    }
                  });
                  setIsNoticeModalOpen(true);
                }
              }}
              className={`px-2 lg:px-3.5 py-1.5 lg:py-2 rounded-full text-xs font-medium flex items-center space-x-1.5 whitespace-nowrap shrink-0 transition-all ${currentScreen === 'pass'
                ? 'liquid-btn-primary text-white font-semibold'
                : 'text-[#475569] hover:text-[#0F1E36] hover:bg-white/60'
                }`}
            >
              <TicketCheck className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8] shrink-0" />
              <span>Pass</span>
            </button>

            <button
              onClick={() => {
                setSupportSubmitted(false);
                setIsSupportModalOpen(true);
              }}
              className="px-2 lg:px-3.5 py-1.5 lg:py-2 rounded-full text-xs font-medium text-[#475569] hover:text-[#0F1E36] hover:bg-white/60 flex items-center space-x-1.5 whitespace-nowrap shrink-0 transition-all"
            >
              <Headset className="w-3.5 h-3.5 lg:w-4 lg:h-4 stroke-[1.8] shrink-0" />
              <span>Support</span>
            </button>
          </nav>

          {/* Right: Alpha College of Engineering Glass Capsule with Divider */}
          <div className="flex items-center space-x-2 lg:space-x-3 shrink-0">
            <div className="hidden lg:block w-[1px] h-7 bg-[#E5EAF2] mx-1" />
            <div
              onClick={() => {
                setTempCustomHostInput(customQrHost || getReachableLanIp());
                setIsQrHostModalOpen(true);
              }}
              className="px-2.5 lg:px-4 py-1.5 rounded-full flex items-center space-x-2 glass-nav cursor-pointer hover:bg-white/80 transition-all duration-200 whitespace-nowrap shrink-0"
            >
              <div className="w-7 h-7 rounded-full bg-[#1769D2] flex items-center justify-center shadow-xs shrink-0">
                <Landmark className="w-3.5 h-3.5 text-white stroke-[1.9]" />
              </div>
              <div className="text-left hidden sm:block">
                <p className="text-xs font-semibold text-[#17243A] leading-tight">Alpha College</p>
                <p className="text-[10px] text-[#667085] font-medium leading-tight">Of Engineering</p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[#667085] shrink-0" />
            </div>

            {/* Mobile Menu Button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-xl bg-white/80 text-[#17243A] hover:bg-white border border-[#E5EAF2] backdrop-blur-md shadow-xs"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden mt-3 glass-panel-elevated rounded-2xl p-3 space-y-1.5 animate-fadeIn">
            <button
              onClick={() => {
                setCurrentScreen('welcome');
                setMobileMenuOpen(false);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium flex items-center space-x-2.5 ${currentScreen === 'welcome' ? 'liquid-btn-primary text-white font-semibold' : 'text-[#17243A] hover:bg-[#F5F8FC]'}`}
            >
              <House className="w-4 h-4 stroke-[1.8]" />
              <span>Home</span>
            </button>
            <button
              onClick={() => {
                setCurrentScreen('register');
                setMobileMenuOpen(false);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium flex items-center space-x-2.5 ${currentScreen === 'register' || currentScreen === 'otp' || currentScreen === 'consent-face' ? 'liquid-btn-primary text-white font-semibold' : 'text-[#17243A] hover:bg-[#F5F8FC]'}`}
            >
              <UserRoundPlus className="w-4 h-4 stroke-[1.8]" />
              <span>Register</span>
            </button>
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                if (hasValidActivePass) {
                  if (activeVisit?.status === 'INSIDE') setCurrentScreen('active-visit');
                  else setCurrentScreen('pass');
                } else {
                  setCurrentScreen('register');
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium text-[#17243A] hover:bg-[#F5F8FC] flex items-center space-x-2.5"
            >
              <ScanQrCode className="w-4 h-4 text-[#1769D2] stroke-[1.8]" />
              <span>Check-in</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                navigate('/checkout');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium text-[#17243A] hover:bg-[#F5F8FC] flex items-center space-x-2.5"
            >
              <LogOut className="w-4 h-4 text-[#1769D2] stroke-[1.8]" />
              <span>Checkout</span>
            </button>
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                if (hasValidActivePass) {
                  if (activeVisit?.status === 'INSIDE') setCurrentScreen('active-visit');
                  else setCurrentScreen('pass');
                } else {
                  setNoticeModalContent({
                    title: 'Visitor Pass Information',
                    message: 'No active visitor pass was found for this session. Please register first at the gate to generate your digital visitor pass.',
                    actionLabel: 'Register Visitor',
                    onAction: () => {
                      setIsNoticeModalOpen(false);
                      setCurrentScreen('register');
                    }
                  });
                  setIsNoticeModalOpen(true);
                }
              }}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium flex items-center space-x-2.5 ${currentScreen === 'pass' ? 'liquid-btn-primary text-white font-semibold' : 'text-[#17243A] hover:bg-[#F5F8FC]'}`}
            >
              <TicketCheck className="w-4 h-4 stroke-[1.8]" />
              <span>Pass</span>
            </button>
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                setSupportSubmitted(false);
                setIsSupportModalOpen(true);
              }}
              className="w-full text-left px-3 py-2.5 rounded-xl text-xs font-medium text-[#17243A] hover:bg-[#F5F8FC] flex items-center space-x-2.5"
            >
              <Headset className="w-4 h-4 text-[#1769D2] stroke-[1.8]" />
              <span>Support</span>
            </button>
          </div>
        )}
      </header>

      {/* Content Area */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 flex flex-col justify-center relative z-10">
        {/* ========================================================================= */}
        {/* SCREEN 1: HOME (Minimal Apple Light Glassmorphism)                         */}
        {/* ========================================================================= */}
        {currentScreen === 'welcome' && (
          <div className="space-y-6 animate-fadeIn">
            <div className="flex flex-col lg:flex-row items-stretch gap-6 lg:gap-8 w-full">
              {/* Left Column: Welcome Section (~63% desktop width) */}
              <div className="w-full lg:w-[63%] flex flex-col justify-between space-y-6 lg:space-y-7 min-h-[500px] lg:min-h-[530px] pt-2">
                {/* Hero Header & Welcome Text */}
                <div className="space-y-5">
                  <div className="inline-flex items-center space-x-2.5 px-4 py-1.5 rounded-full glass-pill text-[#17243A] text-xs font-medium">
                    <span className="w-5 h-5 rounded-full bg-[#1769D2] flex items-center justify-center">
                      <ShieldCheck className="w-3 h-3 text-white stroke-[2]" />
                    </span>
                    <span className="tracking-wide text-[#17243A]">Secure &bull; Smart &bull; Connected</span>
                  </div>

                  <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-[#17243A] leading-[1.08]">
                    Welcome to<br />
                    <span>Campus<span className="text-[#1769D2]">Pass!</span></span>
                  </h1>

                  <p className="text-sm sm:text-base text-[#667085] font-normal leading-relaxed max-w-md [text-shadow:0_1px_14px_rgba(255,255,255,0.9)]">
                    Scan the Campus Check-in QR code to begin visitor registration and check-in.
                  </p>

                  <div className="pt-1 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentScreen('register');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center space-x-2.5 px-5 py-3 rounded-full liquid-btn-primary font-semibold text-sm group"
                    >
                      <UserRoundPlus className="w-4 h-4 text-white stroke-[1.9]" />
                      <span>Check-in</span>
                      <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        navigate('/checkout');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center space-x-2.5 px-5 py-3 rounded-full liquid-btn-secondary font-semibold text-sm group"
                    >
                      <ScanQrCode className="w-4 h-4 text-[#1769D2] stroke-[1.9]" />
                      <span>Checkout</span>
                      <ChevronRight className="w-4 h-4 text-[#1769D2] group-hover:translate-x-0.5 transition-transform" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setNoticeModalContent({
                          title: 'How CampusPass Works',
                          message: 'CampusPass enables frictionless, smart visitor access. Check-in: Register your details, verify OTP, and receive your Digital Visitor Pass. Checkout: Open the Checkout scanner to verify and scan your visitor pass QR when exiting.'
                        });
                        setIsNoticeModalOpen(true);
                      }}
                      className="inline-flex items-center space-x-2 px-4 py-3 rounded-full glass-pill font-medium text-xs text-[#17243A] hover:bg-white/80 transition-all"
                    >
                      <Play className="w-3.5 h-3.5 fill-[#1769D2] text-[#1769D2]" />
                      <span>Watch How It Works</span>
                    </button>
                  </div>
                </div>

                {/* 4 Floating Minimal Glass Feature Cards (Informational / Display-Only) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4 w-full">
                  {/* Card 1: Register */}
                  <div className="glass-card-info rounded-[22px] p-4 sm:p-5 relative flex flex-col items-center justify-center text-center min-h-[144px] cursor-default select-none">
                    <div className="w-11 h-11 rounded-full bg-[#EAF4FF]/85 backdrop-blur-sm border border-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_rgba(23,105,210,0.08)] flex items-center justify-center text-[#1769D2] mb-3">
                      <UserRound className="w-5 h-5 text-[#1769D2] stroke-[1.8]" />
                    </div>
                    <p className="font-semibold text-[#17243A] text-sm leading-tight">Register</p>
                    <p className="text-[#667085] text-xs font-normal mt-0.5">Your Details</p>
                  </div>

                  {/* Card 2: Verify */}
                  <div className="glass-card-info rounded-[22px] p-4 sm:p-5 relative flex flex-col items-center justify-center text-center min-h-[144px] cursor-default select-none">
                    <div className="w-11 h-11 rounded-full bg-[#EAF4FF]/85 backdrop-blur-sm border border-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_rgba(23,105,210,0.08)] flex items-center justify-center text-[#1769D2] mb-3">
                      <ShieldCheck className="w-5 h-5 text-[#1769D2] stroke-[1.8]" />
                    </div>
                    <p className="font-semibold text-[#17243A] text-sm leading-tight">Verify</p>
                    <p className="text-[#667085] text-xs font-normal mt-0.5">Your Phone</p>
                  </div>

                  {/* Card 3: Get Your Pass */}
                  <div className="glass-card-info rounded-[22px] p-4 sm:p-5 relative flex flex-col items-center justify-center text-center min-h-[144px] cursor-default select-none">
                    <div className="w-11 h-11 rounded-full bg-[#EAF4FF]/85 backdrop-blur-sm border border-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_rgba(23,105,210,0.08)] flex items-center justify-center text-[#1769D2] mb-3">
                      <TicketCheck className="w-5 h-5 text-[#1769D2] stroke-[1.8]" />
                    </div>
                    <p className="font-semibold text-[#17243A] text-sm leading-tight">Get Your</p>
                    <p className="text-[#667085] text-xs font-normal mt-0.5">Visitor Pass</p>
                  </div>

                  {/* Card 4: Campus Access Analytics */}
                  <div className="glass-card-info rounded-[22px] p-4 sm:p-5 relative flex flex-col items-center justify-center text-center min-h-[144px] cursor-default select-none">
                    <div className="w-11 h-11 rounded-full bg-[#EAF4FF]/85 backdrop-blur-sm border border-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_8px_rgba(23,105,210,0.08)] flex items-center justify-center text-[#1769D2] mb-3">
                      <ChartNoAxesColumnIncreasing className="w-5 h-5 text-[#1769D2] stroke-[1.8]" />
                    </div>
                    <p className="font-semibold text-[#17243A] text-sm leading-tight">Campus Access</p>
                    <p className="text-[#667085] text-xs font-normal mt-0.5">Analytics</p>
                  </div>
                </div>

                {/* Bottom Trust Banner Pill */}
                <div className="glass-pill rounded-full px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-[#17243A]">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4 text-[#1769D2] stroke-[1.8]" />
                    <span>Your Safety, Our Priority</span>
                  </div>
                  <div className="hidden sm:block w-px h-4 bg-[#E5EAF2]" />
                  <div className="flex items-center space-x-2">
                    <Users className="w-4 h-4 text-[#1769D2] stroke-[1.8]" />
                    <span>Trusted by Students &amp; Visitors</span>
                  </div>
                  <div className="hidden sm:block w-px h-4 bg-[#E5EAF2]" />
                  <div className="flex items-center space-x-2">
                    <Zap className="w-4 h-4 text-[#1769D2] stroke-[1.8]" />
                    <span>Smart Campus Experience</span>
                  </div>
                </div>
              </div>

              {/* Right Column: Scan Check-in QR Card (~37% desktop width) */}
              <div className="w-full lg:w-[37%] glass-panel-elevated rounded-[24px] p-6 sm:p-7 flex flex-col items-center justify-between text-center relative space-y-3.5 min-h-[500px] lg:min-h-[530px]">
                <div className="space-y-1 relative z-10 pt-1">
                  <div className="inline-flex items-center space-x-2 text-[#17243A]">
                    <ScanQrCode className="w-5 h-5 text-[#1769D2] stroke-[1.9]" />
                    <h2 className="text-xl font-semibold tracking-tight text-[#17243A]">Scan Check-in QR</h2>
                  </div>
                  <p className="text-xs text-[#667085] font-normal">
                    Use the QR code to check-in at the campus
                  </p>
                </div>

                {/* Frosted Glass Surrounding Frame + Elevated Solid White QR Container */}
                <div className="relative p-2 flex items-center justify-center my-2">
                  <div className="scanner-corner -top-1 -left-1 border-t-[2.5px] border-l-[2.5px] rounded-tl-xl" />
                  <div className="scanner-corner -top-1 -right-1 border-t-[2.5px] border-r-[2.5px] rounded-tr-xl" />
                  <div className="scanner-corner -bottom-1 -left-1 border-b-[2.5px] border-l-[2.5px] rounded-bl-xl" />
                  <div className="scanner-corner -bottom-1 -right-1 border-b-[2.5px] border-r-[2.5px] rounded-br-xl" />

                  <div className="p-3 glass-qr-frame relative z-10">
                    <div className="p-2.5 bg-white rounded-2xl shadow-[0_6px_20px_rgba(23,60,110,0.08)]">
                      {checkInQr.validation.isValid ? (
                        <QRCodeSVG
                          value={checkInUrl}
                          size={188}
                          level="M"
                          fgColor="#17243A"
                          marginSize={1}
                        />
                      ) : (
                        <div className="w-44 h-40 flex flex-col items-center justify-center text-center p-3 text-xs text-[#DC4545] bg-[#FEF2F2] rounded-xl border border-[#FECACA]">
                          <AlertCircle className="w-6 h-6 mb-1 text-[#DC4545]" />
                          <span className="font-semibold text-[11px]">Configuration Required</span>
                          <span className="text-[10px] text-[#667085] mt-1">{checkInQr.validation.error}</span>
                          <button
                            onClick={() => {
                              setTempCustomHostInput(getReachableLanIp());
                              setIsQrHostModalOpen(true);
                            }}
                            className="mt-2 px-3 py-1 rounded-lg bg-[#1769D2] hover:bg-[#1358B5] text-white text-[10px] font-semibold"
                          >
                            Set Host IP
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Connected Wi-Fi Status Capsule + Compact Check-in URL Glass Capsule */}
                <div className="w-full flex flex-col items-center space-y-2 relative z-10">
                  <div className="w-full max-w-[300px] px-4 py-2 rounded-full glass-capsule flex items-center justify-between text-xs font-medium text-[#17243A]">
                    <div className="flex items-center space-x-2 mx-auto">
                      <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
                      <span>Connected &bull; Wi-Fi Network</span>
                    </div>
                    <Wifi className="w-4 h-4 text-[#667085] shrink-0" />
                  </div>

                  {/* Subtle Check-in URL Glass Capsule */}
                  <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full glass-capsule text-[#667085] max-w-full">
                    <Link2 className="w-3 h-3 text-[#1769D2] shrink-0" />
                    <span className="truncate max-w-[170px] font-mono text-[10px] text-[#17243A] font-medium" title={checkInUrl}>
                      {checkInUrl}
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(checkInUrl);
                        setIsCopiedQrUrl(true);
                        setTimeout(() => setIsCopiedQrUrl(false), 2000);
                      }}
                      className="p-0.5 hover:bg-[#F5F8FC] rounded text-[#667085] hover:text-[#17243A] transition-colors"
                      title="Copy Check-in URL"
                    >
                      {isCopiedQrUrl ? <Check className="w-3 h-3 text-[#16A36A]" /> : <Copy className="w-3 h-3" />}
                    </button>
                    <a
                      href={checkInUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-0.5 hover:bg-[#F5F8FC] rounded text-[#667085] hover:text-[#17243A] transition-colors"
                      title="Open URL in New Tab"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      onClick={() => {
                        setTempCustomHostInput(customQrHost || getReachableLanIp());
                        setIsQrHostModalOpen(true);
                      }}
                      className="p-0.5 hover:bg-[#F5F8FC] rounded text-[#667085] hover:text-[#17243A] transition-colors"
                      title="Configure LAN Host IP"
                    >
                      <Settings className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Primary QR Scanner Actions (Check-in & Checkout) */}
                <div className="w-full space-y-2.5 pt-1 relative z-10">
                  <button
                    type="button"
                    onClick={() => setIsQrScannerOpen(true)}
                    className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2.5 group"
                  >
                    <ScanQrCode className="w-4 h-4 text-white stroke-[1.9]" />
                    <span>Scan QR Code &ndash; Check-in</span>
                    <ArrowRight className="w-4 h-4 ml-1 group-hover:translate-x-0.5 transition-transform" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigate('/checkout?autostart=1');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full py-3.5 px-6 rounded-full liquid-btn-checkout font-semibold text-sm flex items-center justify-center space-x-2.5 group"
                  >
                    <ScanQrCode className="w-4 h-4 text-white stroke-[1.9]" />
                    <span>Scan QR Code &ndash; Checkout</span>
                    <ArrowRight className="w-4 h-4 ml-1 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                </div>

                <div className="flex items-center justify-center space-x-1.5 text-[11px] text-[#667085] font-normal relative z-10">
                  <Info className="w-3.5 h-3.5 text-[#1769D2] shrink-0" />
                  <span>Scan the Check-in QR code with your phone camera to begin.</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SCREEN 2: VISITOR REGISTRATION FORM (Exact 862x1086 Portrait Proportions) */}
        {/* ========================================================================= */}
        {currentScreen === 'register' && (
          <div className="apple-glass-card p-6 sm:p-8 max-w-[540px] mx-auto w-full space-y-5 animate-fadeIn">
            {renderCardHeader(() => setCurrentScreen('welcome'))}
            {renderStepProgress(1)}

            <div className="space-y-1 pt-1">
              <h2 className="text-2xl font-bold text-[#0F1E36] tracking-tight">Visitor Registration</h2>
              <p className="text-[13px] text-[#4E5E73]">Please provide your details for entry verification.</p>
            </div>

            {/* Form Fields */}
            <form onSubmit={handleSendOtp} className="space-y-4">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#0F1E36] flex items-center space-x-1">
                  <span>Full Name</span>
                  <span className="text-[#DC4545]">*</span>
                </label>
                <div className="relative">
                  <UserRound className="w-4 h-4 text-[#1769D2] stroke-[1.8] absolute left-4 top-3.5 z-10 pointer-events-none" />
                  <input
                    type="text"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleFormChange}
                    placeholder="Enter your name"
                    className={`w-full pl-11 pr-4 py-3 rounded-2xl apple-input text-sm ${formErrors.fullName
                      ? 'border-[#DC4545] bg-[#FEF2F2]/40'
                      : ''
                      }`}
                  />
                </div>
                {formErrors.fullName && <p className="text-xs text-[#DC4545] font-medium">{formErrors.fullName}</p>}
              </div>

              {/* Phone Number */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#17243A] flex items-center space-x-1">
                  <span>Phone Number</span>
                  <span className="text-[#DC4545]">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#1769D2] stroke-[1.8] absolute left-4 top-3.5 z-10 pointer-events-none" />
                  <input
                    type="tel"
                    name="phone"
                    value={formData.phone}
                    onChange={handleFormChange}
                    placeholder="Enter your phone number (10 digits)"
                    className={`w-full pl-11 pr-4 py-3 rounded-2xl apple-input text-sm ${formErrors.phone
                      ? 'border-[#DC4545] bg-[#FEF2F2]/40'
                      : ''
                      }`}
                  />
                </div>
                {formErrors.phone && <p className="text-xs text-[#DC4545] font-medium">{formErrors.phone}</p>}
              </div>

              {/* Number of Visitors */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#17243A] flex items-center justify-between">
                  <span className="flex items-center space-x-1">
                    <span>Number of Visitors</span>
                    <span className="text-[#DC4545]">*</span>
                  </span>
                  <span className="text-[11px] font-medium text-[#667085]">
                    Max {maxVisitors}
                  </span>
                </label>

                <div
                  className={`w-full pl-4 pr-2.5 py-2 rounded-2xl glass-input min-h-[48px] flex items-center justify-between ${formErrors.visitorCount ? '!border-[#DC4545] !bg-[#FEF2F2]/40' : ''
                    }`}
                >
                  <div className="flex items-center space-x-3 text-sm text-[#0F1E36] font-medium">
                    <Users className="w-4 h-4 text-[#1769D2] stroke-[1.8] shrink-0" />
                    <span>Number of Visitors</span>
                  </div>

                  <div className="flex items-center space-x-2" role="group" aria-label="Number of visitors selector">
                    <button
                      type="button"
                      onClick={() => handleVisitorCountDelta(-1)}
                      disabled={formData.visitorCount <= minVisitors}
                      aria-label="Decrease number of visitors"
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all duration-200 ${formData.visitorCount <= minVisitors
                          ? 'glass-step-circle text-[#94A3B8] cursor-not-allowed shadow-none'
                          : 'liquid-btn-primary text-white'
                        }`}
                    >
                      <Minus className="w-3.5 h-3.5 stroke-[2.2]" />
                    </button>

                    <span
                      className="min-w-[2rem] text-center text-sm font-bold text-[#0F1E36] tabular-nums"
                      aria-live="polite"
                    >
                      {formData.visitorCount}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleVisitorCountDelta(1)}
                      disabled={formData.visitorCount >= maxVisitors}
                      aria-label="Increase number of visitors"
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all duration-200 ${formData.visitorCount >= maxVisitors
                          ? 'glass-step-circle text-[#94A3B8] cursor-not-allowed shadow-none'
                          : 'liquid-btn-primary text-white'
                        }`}
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.2]" />
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-[#667085]">
                  Total number of visitors, including yourself.
                </p>
                {formErrors.visitorCount && (
                  <p className="text-xs text-[#DC4545] font-medium">{formErrors.visitorCount}</p>
                )}

                {/* Dynamic Additional Visitors Details (Rendered only when count > 1) */}
                {formData.visitorCount > 1 && (
                  <div className="mt-2.5 p-3.5 rounded-2xl glass-surface-inner space-y-3 animate-fadeIn">
                    <div className="flex items-center justify-between border-b border-white/80 pb-2">
                      <div className="flex items-center space-x-2">
                        <UserRoundPlus className="w-3.5 h-3.5 text-[#1769D2] stroke-[1.9]" />
                        <span className="text-xs font-semibold text-[#17243A]">
                          Additional Visitor Details ({formData.visitorCount - 1})
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EAF3FF] text-[#1769D2] border border-[#DBEAFE]">
                        Total: {formData.visitorCount}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {Array.from({ length: formData.visitorCount - 1 }).map((_, idx) => {
                        const companion = formData.additionalVisitors[idx] || { fullName: '', phone: '' };
                        const nameErr = formErrors[`additionalVisitor_${idx}_fullName`];
                        const phoneErr = formErrors[`additionalVisitor_${idx}_phone`];

                        return (
                          <div
                            key={idx}
                            className="p-3 rounded-xl bg-white/65 border border-white/85 space-y-2"
                          >
                            <span className="text-[11px] font-semibold text-[#1769D2] block">
                              Visitor {idx + 2} Details
                            </span>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <div className="relative">
                                  <UserRound className="w-3.5 h-3.5 text-[#1769D2] stroke-[1.8] absolute left-3 top-3 z-10 pointer-events-none" />
                                  <input
                                    type="text"
                                    value={companion.fullName}
                                    onChange={(e) =>
                                      handleAdditionalVisitorChange(idx, 'fullName', e.target.value)
                                    }
                                    placeholder={`Visitor ${idx + 2} full name *`}
                                    className={`w-full pl-9 pr-3 py-2 rounded-xl apple-input text-xs ${nameErr ? '!border-[#DC4545] !bg-[#FEF2F2]/40' : ''
                                      }`}
                                  />
                                </div>
                                {nameErr && (
                                  <p className="text-[11px] text-[#DC4545] font-medium mt-1">{nameErr}</p>
                                )}
                              </div>

                              <div>
                                <div className="relative">
                                  <Phone className="w-3.5 h-3.5 text-[#1769D2] stroke-[1.8] absolute left-3 top-3 z-10 pointer-events-none" />
                                  <input
                                    type="tel"
                                    value={companion.phone || ''}
                                    onChange={(e) =>
                                      handleAdditionalVisitorChange(idx, 'phone', e.target.value)
                                    }
                                    placeholder="Phone (optional)"
                                    className={`w-full pl-9 pr-3 py-2 rounded-xl apple-input text-xs ${phoneErr ? '!border-[#DC4545] !bg-[#FEF2F2]/40' : ''
                                      }`}
                                  />
                                </div>
                                {phoneErr && (
                                  <p className="text-[11px] text-[#DC4545] font-medium mt-1">{phoneErr}</p>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Purpose of Visit */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#17243A] flex items-center space-x-1">
                  <span>Purpose of Visit</span>
                  <span className="text-[#DC4545]">*</span>
                </label>
                <div className="relative">
                  <Briefcase className="w-4 h-4 text-[#1769D2] stroke-[1.8] absolute left-4 top-3.5 z-10 pointer-events-none" />
                  <select
                    name="purpose"
                    value={formData.purpose}
                    onChange={handleFormChange}
                    className="w-full pl-11 pr-9 py-3 rounded-2xl apple-input text-sm appearance-none cursor-pointer"
                  >
                    <option value="Meeting">Meeting / Official Visit</option>
                    <option value="Campus Tour">Campus Tour / Admissions</option>
                    <option value="Guest Lecture">Guest Lecture / Academic</option>
                    <option value="Vendor">Vendor / Contractor Delivery</option>
                    <option value="Interview">Job / Faculty Interview</option>
                    <option value="Other">Other Purpose</option>
                  </select>
                  <ChevronDown className="w-4 h-4 text-[#1769D2] absolute right-4 top-3.5 z-10 pointer-events-none" />
                </div>
                {formData.purpose === 'Other' && (
                  <input
                    type="text"
                    name="customPurpose"
                    value={formData.customPurpose}
                    onChange={handleFormChange}
                    placeholder="Please specify purpose"
                    className="w-full mt-2 px-4 py-2.5 rounded-2xl apple-input text-sm"
                  />
                )}
              </div>

              {/* Host Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#17243A] flex items-center space-x-1">
                  <span>Host Name</span>
                  <span className="text-[#DC4545]">*</span>
                </label>
                <div className="relative">
                  <UserCheck className="w-4 h-4 text-[#1769D2] stroke-[1.8] absolute left-4 top-3.5 z-10 pointer-events-none" />
                  <input
                    type="text"
                    name="hostName"
                    value={formData.hostName}
                    onChange={handleFormChange}
                    placeholder="Enter host name (e.g. Dr. Kumar)"
                    className={`w-full pl-11 pr-4 py-3 rounded-2xl apple-input text-sm ${formErrors.hostName
                      ? 'border-[#DC4545] bg-[#FEF2F2]/40'
                      : ''
                      }`}
                  />
                </div>
                {formErrors.hostName && <p className="text-xs text-[#DC4545] font-medium">{formErrors.hostName}</p>}
              </div>

              {/* Organization (Optional) */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#17243A] flex items-center justify-between">
                  <span>Organization / Company</span>
                  <span className="text-[#1769D2] text-[11px] font-medium">Optional</span>
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-[#1769D2] stroke-[1.8] absolute left-4 top-3.5 z-10 pointer-events-none" />
                  <input
                    type="text"
                    name="organization"
                    value={formData.organization}
                    onChange={handleFormChange}
                    placeholder="Enter company or institution"
                    className="w-full pl-11 pr-4 py-3 rounded-2xl apple-input text-sm"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <div className="pt-2">
                <button
                  type="submit"
                  className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
                >
                  <span>Send OTP</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SCREEN 3: OTP VERIFICATION (Portrait Glassmorphism Card)                  */}
        {/* ========================================================================= */}
        {currentScreen === 'otp' && (
          <div className="apple-glass-card p-6 sm:p-8 max-w-[500px] mx-auto w-full space-y-6 text-center animate-fadeIn">
            {renderCardHeader(() => setCurrentScreen('register'))}
            {renderStepProgress(2)}

            {/* Minimal Verification Icon */}
            <div className="flex justify-center pt-1">
              <div className="w-16 h-16 rounded-2xl bg-[#EFF6FF] border border-[#E5EAF2] flex items-center justify-center text-[#1769D2]">
                <Smartphone className="w-8 h-8 stroke-[1.6]" />
              </div>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Verify Your Mobile</h2>
              <p className="text-[13px] text-[#667085]">
                Enter the 6-digit OTP sent to{' '}
                <strong className="text-[#17243A] font-semibold">+91 {formData.phone || '98765 43210'}</strong>
              </p>
              {formData.visitorCount > 1 && (
                <p className="text-[11px] font-medium text-[#1769D2]">
                  Registering pass for {formData.visitorCount} visitors
                </p>
              )}
              <button
                type="button"
                onClick={() => setCurrentScreen('register')}
                className="text-xs font-medium text-[#1769D2] hover:underline"
              >
                Change phone number
              </button>
            </div>

            {/* 6 Individual Digit Boxes */}
            <div className="flex justify-center gap-2 sm:gap-2.5" onPaste={handleOtpPaste}>
              {otpDigits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => (otpInputRefs.current[idx] = el)}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  className="w-11 sm:w-12 h-13 py-3 text-center text-lg font-bold rounded-xl apple-input shadow-xs"
                />
              ))}
            </div>

            {otpError && (
              <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#DC4545] font-medium">
                {otpError}
              </div>
            )}

            {/* Resend Countdown */}
            <div className="flex items-center justify-center space-x-1.5 text-xs text-[#667085]">
              <Clock className="w-3.5 h-3.5 text-[#1769D2]" />
              {otpTimer > 0 ? (
                <span>
                  Resend OTP in <strong className="text-[#17243A]">00:{otpTimer.toString().padStart(2, '0')}</strong>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleResendOtp}
                  className="font-semibold text-[#1769D2] hover:underline"
                >
                  Resend OTP
                </button>
              )}
            </div>

            {/* Verify Button */}
            <button
              onClick={handleVerifyOtp}
              disabled={isOtpVerifying}
              className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2 disabled:opacity-50"
            >
              {isOtpVerifying ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <span>Verify OTP</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <p className="text-[11px] text-[#98A2B3]">
              Demo Mode: Enter any 6 digits (e.g. 123456) to proceed.
            </p>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SCREEN 4: CONSENT & GATE PHOTO (Portrait Glassmorphism Card)              */}
        {/* ========================================================================= */}
        {currentScreen === 'consent-face' && (
          <div className="apple-glass-card p-6 sm:p-8 max-w-[540px] mx-auto w-full space-y-5 animate-fadeIn">
            {renderCardHeader(() => setCurrentScreen('otp'))}
            {renderStepProgress(3)}

            <div className="space-y-1">
              <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Visual Photo &amp; Privacy Consent</h2>
              <p className="text-[13px] text-[#667085]">
                Confirm your entry details and provide a visual verification photo.
              </p>
            </div>

            {/* Visitor Information Summary */}
            <div className="rounded-2xl glass-surface-inner p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-[#98A2B3] block text-[10px] font-medium">Visitor</span>
                  <span className="font-semibold text-[#17243A] truncate block">{formData.fullName || 'Guest Visitor'}</span>
                </div>
                <div>
                  <span className="text-[#98A2B3] block text-[10px] font-medium">Mobile</span>
                  <span className="font-semibold text-[#17243A]">{formData.phone || 'Not provided'}</span>
                </div>
                <div>
                  <span className="text-[#98A2B3] block text-[10px] font-medium">Host</span>
                  <span className="font-semibold text-[#17243A] truncate block">{formData.hostName || 'Campus Office'}</span>
                </div>
                <div>
                  <span className="text-[#98A2B3] block text-[10px] font-medium">Visitors</span>
                  <span className="font-semibold text-[#1769D2]">{formData.visitorCount} {formData.visitorCount === 1 ? 'Person' : 'People'}</span>
                </div>
              </div>

              {formData.visitorCount > 1 && formData.additionalVisitors.slice(0, formData.visitorCount - 1).some((v) => v.fullName.trim()) && (
                <div className="pt-2 border-t border-white/80 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-medium text-[#667085]">Accompanying:</span>
                  {formData.additionalVisitors.slice(0, formData.visitorCount - 1).map((companion, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-full bg-white/80 border border-white/90 text-[11px] font-medium text-[#17243A]"
                    >
                      {companion.fullName}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Privacy & Entry Consent Box */}
            <div className="p-4 rounded-2xl bg-[#EFF6FF]/75 border border-[#DBEAFE] text-xs text-[#17243A] space-y-2.5">
              <div className="flex items-center space-x-2 font-semibold text-[#17243A]">
                <ShieldCheck className="w-4 h-4 text-[#1769D2]" />
                <span>Privacy, Entry Consent &amp; Terms</span>
              </div>
              <p className="text-[#667085] leading-relaxed text-[11px]">
                Your photo is captured strictly for visual verification by human security officers at gate checkpoints
                in compliance with campus privacy standards. CampusPass does not perform automated biometric recognition.
              </p>
              <label className="flex items-start space-x-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAgreed}
                  onChange={(e) => {
                    setConsentAgreed(e.target.checked);
                    if (e.target.checked) setConsentError(null);
                  }}
                  className="mt-0.5 rounded border-[#E5EAF2] text-[#1769D2] focus:ring-[#60A5FA]"
                />
                <span className="text-xs font-medium text-[#17243A]">
                  I agree to the terms and conditions and consent to providing entry details for campus security records.
                </span>
              </label>
            </div>

            {consentError && (
              <p className="text-xs text-[#DC4545] font-medium">{consentError}</p>
            )}

            {/* Camera Capture Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#17243A]">Gate Verification Photo</label>
                <span className="text-[11px] font-medium text-[#1769D2] bg-[#EFF6FF] px-2.5 py-0.5 rounded-full border border-[#DBEAFE]">
                  Required for Pass
                </span>
              </div>

              <div className="rounded-2xl overflow-hidden glass-surface-inner p-2">
                <CameraCapture
                  onCapture={(url) => {
                    setCapturedPhoto(url || null);
                    if (url) {
                      setConsentError(null);
                    }
                  }}
                  existingPhoto={capturedPhoto}
                  visitorName={formData.fullName || 'Visitor'}
                  allowSkip={false}
                />
              </div>
            </div>

            {/* Continue / Complete Registration Button */}
            <div className="pt-1 space-y-2.5">
              {!capturedPhoto && (
                <div className="p-3 rounded-2xl bg-[#F5F8FC] border border-[#E5EAF2] text-xs text-[#667085] flex items-center space-x-2">
                  <Camera className="w-4 h-4 text-[#1769D2] shrink-0" />
                  <span>Visual camera verification photo is required before pass issuance.</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleCompleteRegistration}
                disabled={isSubmitting || !capturedPhoto || !consentAgreed}
                className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Continue to Visitor Pass</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SCREEN 5: REGISTRATION COMPLETE & DIGITAL VISITOR PASS                    */}
        {/* ========================================================================= */}
        {currentScreen === 'pass' && (
          <div className="max-w-[520px] mx-auto w-full space-y-6 animate-fadeIn">
            <div className="apple-glass-card p-6 sm:p-8 text-center space-y-5">
              {renderCardHeader(() => setCurrentScreen('welcome'))}
              {renderStepProgress(4)}

              {/* Success Indicator */}
              <div className="pt-1">
                <div className="w-14 h-14 rounded-full bg-[#16A36A]/10 text-[#16A36A] border border-[#16A36A]/25 flex items-center justify-center mx-auto">
                  <Check className="w-7 h-7 stroke-[2.5]" />
                </div>
              </div>

              <div className="space-y-1">
                <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">
                  {activeVisit?.status === 'INSIDE' || activeVisit?.entryStatus === 'approved_inside'
                    ? 'Digital Visitor Pass'
                    : 'Registration Complete'}
                </h2>
                <p className="text-xs text-[#667085] max-w-xs mx-auto">
                  {activeVisit?.status === 'INSIDE' || activeVisit?.entryStatus === 'approved_inside'
                    ? 'Your official campus access pass is active and verified.'
                    : 'Show your pass reference at the North Main Gate security checkpoint to enter.'}
                </p>
              </div>

              {/* Status Badge */}
              <div className="flex justify-center">
                {activeVisit?.status === 'INSIDE' || activeVisit?.entryStatus === 'approved_inside' ? (
                  <span className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-full glass-badge-success text-xs font-semibold">
                    <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
                    <span>Active &bull; Inside Campus</span>
                  </span>
                ) : activeVisit?.status === 'APPROVED' ? (
                  <span className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-full glass-badge-success text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Approved &bull; Ready for Gate Entry</span>
                  </span>
                ) : activeVisit?.status === 'REJECTED' ? (
                  <span className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-full bg-[#DC4545]/10 text-[#DC4545] border border-[#DC4545]/25 text-xs font-semibold">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Entry Declined by Security</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center space-x-1.5 px-3.5 py-1 rounded-full bg-[#EFF6FF] text-[#1769D2] border border-[#DBEAFE] text-xs font-semibold">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Pending Gate Verification</span>
                  </span>
                )}
              </div>

              {/* Visitor Pass Card */}
              <div className="rounded-2xl glass-surface-inner p-5 text-left space-y-4">
                <div className="flex items-center justify-between border-b border-[#E5EAF2] pb-3.5">
                  <div className="flex items-center space-x-3">
                    <div className="w-12 h-12 rounded-2xl bg-[#1769D2] text-white flex items-center justify-center font-bold text-lg overflow-hidden">
                      {activeVisitor?.faceImagePath ? (
                        <img
                          src={activeVisitor.faceImagePath}
                          alt="Visitor"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        activeVisitor?.fullName?.charAt(0).toUpperCase() || 'V'
                      )}
                    </div>
                    <div>
                      <h3 className="font-semibold text-[#17243A] text-base">
                        {activeVisitor?.fullName || formData.fullName || 'Visitor'}
                      </h3>
                      <p className="text-xs text-[#667085]">{activeVisitor?.phone || formData.phone || '+91 98765 43210'}</p>
                      <p className="text-[11px] font-medium text-[#1769D2]">Alpha College of Engineering</p>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-[10px] font-medium text-[#98A2B3] uppercase">Reference ID</span>
                    <p className="font-mono font-semibold text-xs text-[#17243A]">
                      {activeVisitor?.visitorId || activeVisit?.visitId || 'CPV20251110'}
                    </p>
                  </div>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Institution</span>
                    <span className="font-medium text-[#17243A]">Alpha College of Engineering</span>
                  </div>
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Host</span>
                    <span className="font-medium text-[#17243A]">
                      {activeVisitor?.hostName || formData.hostName || 'Dr. Kumar'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Validity / Entry Time</span>
                    <span className="font-medium text-[#17243A]">
                      {activeVisit?.entryTime
                        ? `${new Date(activeVisit.entryTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • ${new Date(activeVisit.entryTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : `${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • Today`}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Assigned Gate</span>
                    <span className="font-medium text-[#17243A]">North Main Gate</span>
                  </div>
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Purpose</span>
                    <span className="font-medium text-[#17243A]">
                      {activeVisitor?.purpose || formData.purpose || 'Campus Visit'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Status</span>
                    <span className="inline-flex items-center space-x-1 text-[#16A36A] font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#16A36A]" />
                      <span>{activeVisit?.status === 'INSIDE' ? 'ACTIVE' : (activeVisit?.status || 'REGISTERED')}</span>
                    </span>
                  </div>
                  <div>
                    <span className="text-[#98A2B3] block text-[10px]">Total Visitors</span>
                    <span className="font-semibold text-[#1769D2]">
                      {(() => {
                        const count = activeVisitor?.visitorCount || activeVisit?.visitorCount || formData.visitorCount || 1;
                        return `${count} ${count === 1 ? 'Visitor' : 'Visitors'}`;
                      })()}
                    </span>
                  </div>
                </div>

                {(() => {
                  const companions =
                    activeVisitor?.additionalVisitors ||
                    activeVisit?.additionalVisitors ||
                    (formData.visitorCount > 1 ? formData.additionalVisitors.slice(0, formData.visitorCount - 1) : []);
                  const validCompanions = companions.filter((c) => c.fullName?.trim());
                  if (validCompanions.length === 0) return null;
                  return (
                    <div className="pt-2 border-t border-white/80 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-[10px] text-[#98A2B3] font-medium mr-1">Accompanying:</span>
                      {validCompanions.map((c, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-full bg-[#EAF3FF] border border-[#DBEAFE] text-[11px] font-medium text-[#17243A]"
                        >
                          {c.fullName}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* Group Member Pass Selector (Every group member has their own individual pass and QR) */}
                {groupPassMembers.length > 1 && (
                  <div className="rounded-2xl bg-[#EFF6FF]/75 border border-[#DBEAFE] p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#17243A]">
                        Group Passes ({groupPassMembers.length} Individual Visits)
                      </span>
                      <span className="text-[#1769D2] font-medium">Independent Check-out</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {groupPassMembers.map((item) => {
                        const isSelected = item.visitor.visitorId === activeVisitor?.visitorId;
                        return (
                          <button
                            key={item.visitor.visitorId}
                            type="button"
                            onClick={() => {
                              const latestVisitor = StorageService.getVisitorById(item.visitor.visitorId) || item.visitor;
                              const latestVisit = StorageService.getVisitRecordByVisitorId(item.visitor.visitorId) || item.visit;
                              setActiveVisitor(latestVisitor);
                              setActiveVisit(latestVisit);
                            }}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all ${
                              isSelected
                                ? 'bg-[#1769D2] text-white shadow-xs'
                                : 'bg-white text-[#17243A] border border-[#DBEAFE] hover:bg-[#EAF3FF]'
                            }`}
                          >
                            {item.visitor.fullName} {item.visitor.isLeader ? '(Leader)' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Checkout / Pass QR Section — Rendered ONLY when status === 'INSIDE' */}
                {(activeVisit?.status === 'INSIDE' || activeVisit?.entryStatus === 'approved_inside') && (
                  <div className="glass-qr-frame p-5 text-center space-y-3.5">
                    <div className="flex items-center justify-between border-b border-white/80 pb-3">
                      <div className="flex items-center space-x-2">
                        <div className="w-8 h-8 rounded-xl bg-[#EAF4FF]/90 border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
                          <QrCode className="w-4 h-4" />
                        </div>
                        <h4 className="text-sm font-semibold text-[#17243A]">Checkout Pass QR</h4>
                      </div>
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold glass-badge-success">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#16A36A]" />
                        <span>Departure Ready</span>
                      </span>
                    </div>

                    {checkoutQrPayload ? (
                      <div ref={checkoutQrContainerRef} className="p-3 bg-white border border-white/95 rounded-2xl inline-block mx-auto shadow-[0_6px_20px_rgba(23,60,110,0.08)]">
                        <QRCodeSVG
                          value={checkoutQrPayload}
                          size={168}
                          level="M"
                          fgColor="#17243A"
                          marginSize={1}
                        />
                      </div>
                    ) : (
                      <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-2xl text-xs text-[#DC4545]">
                        Opaque checkout token unavailable for this pass. Please contact Gate Security.
                      </div>
                    )}

                    <p className="text-xs text-[#667085] max-w-xs mx-auto leading-relaxed">
                      Present this individual Checkout Pass QR to the Checkout Kiosk camera when departing campus.
                    </p>

                    <div className="flex items-center justify-center gap-2 pt-1 print:hidden">
                      <button
                        type="button"
                        onClick={() => handleDownloadQrSvg(checkoutQrContainerRef, `campuspass-${activeVisitor?.visitorId || 'pass'}.svg`)}
                        className="px-4 py-1.5 rounded-full liquid-btn-secondary text-xs font-medium inline-flex items-center space-x-1.5"
                      >
                        <Download className="w-3.5 h-3.5 text-[#1769D2]" />
                        <span>Download QR</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="px-4 py-1.5 rounded-full liquid-btn-secondary text-xs font-medium inline-flex items-center space-x-1.5"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#1769D2]" />
                        <span>Print Pass</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Visit Completed */}
                {(activeVisit?.status === 'CHECKED_OUT' || activeVisit?.entryStatus === 'exited') && (
                  <div className="rounded-2xl border border-[#16A36A]/25 bg-[#16A36A]/5 p-5 text-center space-y-2">
                    <div className="w-11 h-11 rounded-full bg-[#16A36A]/15 text-[#16A36A] flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <h4 className="text-sm font-semibold text-[#17243A]">Visit Completed</h4>
                    <p className="text-xs text-[#667085] max-w-xs mx-auto">
                      You have checked out of Alpha College of Engineering.
                    </p>
                  </div>
                )}

                {/* Pending Gate Approval */}
                {(!activeVisit?.status || activeVisit?.status === 'PENDING') && (
                  <div className="rounded-2xl glass-surface-inner p-4 text-center space-y-1.5">
                    <div className="flex items-center justify-center space-x-2 text-[#17243A] text-xs font-semibold">
                      <Clock className="w-4 h-4 text-[#1769D2]" />
                      <span>Next Steps: Proceed to Gate Security</span>
                    </div>
                    <p className="text-[11px] text-[#667085] leading-relaxed">
                      Present this registration pass at North Gate. Departure QR activates once security admits your entry.
                    </p>
                  </div>
                )}

                {activeVisit?.status === 'APPROVED' && (
                  <div className="rounded-2xl glass-badge-success p-4 text-center space-y-1.5">
                    <div className="flex items-center justify-center space-x-2 text-[#16A36A] text-xs font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Approved for Entry</span>
                    </div>
                    <p className="text-[11px] text-[#667085]">
                      Proceed through the North Gate security checkpoint to activate your inside-campus pass.
                    </p>
                  </div>
                )}

                {activeVisit?.status === 'REJECTED' && (
                  <div className="rounded-2xl border border-[#DC4545]/25 bg-[#FEF2F2]/85 backdrop-blur-md p-4 text-center space-y-1.5">
                    <div className="flex items-center justify-center space-x-2 text-[#DC4545] text-xs font-semibold">
                      <XCircle className="w-4 h-4" />
                      <span>Visit Request Declined</span>
                    </div>
                    <p className="text-[11px] text-[#667085]">
                      Gate security declined this entry request. Contact support or the security desk.
                    </p>
                  </div>
                )}

                {!isSupabaseConfigured && (
                  <div className="p-3 rounded-2xl glass-surface-inner text-xs text-[#667085] flex items-start space-x-2 text-left">
                    <Info className="w-4 h-4 text-[#1769D2] mt-0.5 shrink-0" />
                    <div>
                      <span className="font-semibold text-[#17243A] block text-[11px]">Session Storage Notice</span>
                      <span className="text-[10px] leading-tight block">
                        Verification photo is retained in secure session memory for checkpoint clearance.
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-1">
                {activeVisit?.status === 'INSIDE' || activeVisit?.entryStatus === 'approved_inside' ? (
                  <button
                    onClick={() => setCurrentScreen('active-visit')}
                    className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
                  >
                    <span>View Active Campus Visit</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <div className="p-3 rounded-2xl glass-surface-inner text-xs text-[#667085] flex items-center justify-between gap-2">
                    <span className="text-[11px]">Awaiting security gate check-in.</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeVisitor && activeVisit) {
                          StorageService.approveVisitorEntry(activeVisitor.visitorId, 'Demo gate approval');
                          StorageService.checkInVisitor(activeVisitor.visitorId);
                          const updated = StorageService.getVisitRecordByVisitorId(activeVisitor.visitorId);
                          if (updated) setActiveVisit(updated);
                        }
                      }}
                      className="px-3 py-1.5 rounded-full bg-[#1769D2] hover:bg-[#1358B5] text-white font-medium text-[11px] shrink-0"
                    >
                      Simulate Gate Check-In
                    </button>
                  </div>
                )}

                <button
                  onClick={() => setCurrentScreen('welcome')}
                  className="w-full py-3 px-6 rounded-full liquid-btn-secondary font-medium text-sm flex items-center justify-center space-x-2"
                >
                  <House className="w-4 h-4 text-[#1769D2]" />
                  <span>Back to Home</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SCREEN 6: ACTIVE CAMPUS VISIT                                             */}
        {/* ========================================================================= */}
        {currentScreen === 'active-visit' && (
          <div className="apple-glass-card p-6 sm:p-8 max-w-[540px] mx-auto w-full space-y-6 animate-fadeIn">
            {renderCardHeader(
              () => setCurrentScreen('welcome'),
              <div className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-full glass-badge-success text-[11px] font-semibold">
                <span className="w-2 h-2 rounded-full bg-[#16A36A]" />
                <span>Inside Campus</span>
              </div>
            )}

            <div className="space-y-1">
              <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Your Visit is Active</h2>
              <p className="text-[13px] text-[#667085]">
                You are currently checked in inside Alpha College of Engineering.
              </p>
            </div>

            {/* Visit Details Card */}
            <div className="glass-surface-inner rounded-2xl p-5 space-y-5">
              <h3 className="font-semibold text-[#17243A] text-sm border-b border-[#E5EAF2] pb-2.5">Visit Details</h3>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Visitor Name</span>
                  <strong className="text-[#17243A] text-sm font-semibold">{activeVisitor?.fullName || formData.fullName || 'Visitor'}</strong>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Visitor ID</span>
                  <strong className="text-[#1769D2] font-mono text-sm">{activeVisitor?.visitorId || activeVisit?.visitId || 'CPV20251110'}</strong>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Institution</span>
                  <span className="font-medium text-[#17243A]">Alpha College of Engineering</span>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Host</span>
                  <span className="font-medium text-[#17243A]">{activeVisitor?.hostName || formData.hostName || 'Dr. Kumar'}</span>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Entry Date &amp; Time</span>
                  <span className="font-medium text-[#17243A]">
                    {activeVisit?.entryTime
                      ? `${new Date(activeVisit.entryTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • ${new Date(activeVisit.entryTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : `${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • Active`}
                  </span>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Assigned Gate</span>
                  <span className="font-medium text-[#17243A]">North Main Gate</span>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Visit Status</span>
                  <span className="inline-flex items-center space-x-1 text-[#16A36A] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A36A]" />
                    <span>ACTIVE</span>
                  </span>
                </div>

                <div>
                  <span className="text-[#98A2B3] block text-[10px]">Total Visitors</span>
                  <span className="font-semibold text-[#1769D2]">
                    {(() => {
                      const count = activeVisitor?.visitorCount || activeVisit?.visitorCount || formData.visitorCount || 1;
                      return `${count} ${count === 1 ? 'Visitor' : 'Visitors'}`;
                    })()}
                  </span>
                </div>
              </div>

              <div className="pt-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentScreen('pass');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="w-full py-3.5 px-4 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
                >
                  <QrCode className="w-4 h-4" />
                  <span>View Digital Visitor Pass</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SCREEN 7: CHECKOUT CONFIRMATION & SUCCESS                                 */}
        {/* ========================================================================= */}
        {currentScreen === 'checkout' && (
          <div className="apple-glass-card p-6 sm:p-8 max-w-[480px] mx-auto w-full text-center space-y-6 animate-fadeIn">
            {renderCardHeader(() => setCurrentScreen('pass'))}

            {checkoutComplete ? (
              <div className="space-y-6">
                <div className="w-16 h-16 rounded-full bg-[#16A36A]/10 text-[#16A36A] border border-[#16A36A]/25 flex items-center justify-center mx-auto">
                  <Check className="w-8 h-8 stroke-[2.5]" />
                </div>

                <div className="space-y-1">
                  <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Check-Out Successful</h2>
                  <p className="text-xs text-[#667085]">Thank you for visiting our campus.</p>
                </div>

                <div className="p-4 rounded-2xl glass-surface-inner flex items-center space-x-4 text-left">
                  <div className="w-11 h-11 rounded-2xl bg-[#EFF6FF] text-[#1769D2] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="text-[10px] text-[#1769D2] font-semibold uppercase tracking-wider block">Exit Time</span>
                    <span className="font-semibold text-[#17243A] text-sm">
                      {checkoutRecord?.exitTime
                        ? new Date(checkoutRecord.exitTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
                        ', ' +
                        new Date(checkoutRecord.exitTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                        : 'Recorded'}
                    </span>
                    <span className="text-[11px] text-[#667085] block">
                      Duration: {calculateDuration(checkoutRecord?.entryTime || activeVisit?.entryTime, checkoutRecord?.exitTime)}
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => {
                    setCheckoutComplete(false);
                    setCurrentScreen('welcome');
                  }}
                  className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
                >
                  <House className="w-4 h-4" />
                  <span>Back to Home</span>
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] border border-[#E5EAF2] text-[#1769D2] flex items-center justify-center mx-auto">
                  <LogOut className="w-7 h-7 stroke-[1.75]" />
                </div>

                <div className="space-y-1">
                  <h2 className="text-2xl font-bold text-[#17243A] tracking-tight">Campus Self-Checkout</h2>
                  <p className="text-xs text-[#667085]">Confirm your departure details below.</p>
                </div>

                <div className="p-4 rounded-2xl glass-surface-inner text-left space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#667085]">Visitor:</span>
                    <strong className="text-[#17243A] font-semibold">{activeVisitor?.fullName || 'Visitor'}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#667085]">Visit ID:</span>
                    <strong className="font-mono text-[#1769D2]">{activeVisit?.visitId || 'CPV20251110'}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#667085]">Host Visited:</span>
                    <span className="font-medium text-[#17243A]">{activeVisitor?.hostName || 'Dr. Kumar'}</span>
                  </div>
                </div>

                {checkoutError && (
                  <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#DC4545]">
                    {checkoutError}
                  </div>
                )}

                <div className="space-y-2.5">
                  <button
                    onClick={() => {
                      if (activeVisitor && activeVisit) {
                        saveActiveCheckoutSession({
                          token: activeVisitor.individualAccessToken || activeVisit.visitId,
                          visitorId: activeVisitor.visitorId,
                          visitId: activeVisit.visitId,
                          phone: activeVisitor.phone,
                        });
                      }
                      navigate('/checkout');
                    }}
                    className="w-full py-3.5 px-6 rounded-full liquid-btn-primary font-semibold text-sm flex items-center justify-center space-x-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Proceed to Checkout Portal</span>
                  </button>

                  <button
                    onClick={() => setCurrentScreen('pass')}
                    className="w-full py-3 px-6 rounded-full liquid-btn-secondary font-medium text-sm"
                  >
                    Return to Visitor Pass
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Support, FAQs & Help Request Modal (Apple Light Glassmorphism) */}
      {isSupportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17243A]/30 backdrop-blur-md animate-fadeIn">
          <div className="glass-panel-elevated max-w-md w-full p-6 text-[#17243A] relative space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/80 pb-3.5">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EAF3FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
                  <Headset className="w-5 h-5 stroke-[1.8]" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#17243A]">Campus Visitor Support</h3>
                  <p className="text-[11px] text-[#667085]">Alpha College of Engineering Access Control</p>
                </div>
              </div>
              <button
                onClick={() => setIsSupportModalOpen(false)}
                className="w-8 h-8 rounded-full liquid-btn-secondary text-[#667085] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs text-[#667085]">
              {/* Contact Information */}
              <div className="p-3.5 rounded-2xl bg-[#EAF3FF]/80 border border-[#DBEAFE] space-y-1">
                <p className="font-semibold text-[#17243A] flex items-center space-x-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#1769D2]" />
                  <span>Gate Security 24/7 Helpline</span>
                </p>
                <p className="text-sm font-bold text-[#17243A]">+91 98765 43210</p>
                <p className="text-[11px] text-[#1769D2]">North Main Entrance Command Station &bull; Ext. 401</p>
              </div>

              {/* Quick FAQs */}
              <div className="space-y-2">
                <h4 className="font-semibold text-[#17243A]">Frequently Asked Questions</h4>
                <div className="space-y-1.5">
                  <div className="p-2.5 rounded-xl glass-surface-inner">
                    <p className="font-medium text-[#17243A]">How long does pass approval take?</p>
                    <p className="text-[11px] text-[#667085] mt-0.5">Usually under 1 minute after OTP verification and security review at North Gate.</p>
                  </div>
                  <div className="p-2.5 rounded-xl glass-surface-inner">
                    <p className="font-medium text-[#17243A]">How do I check out when leaving?</p>
                    <p className="text-[11px] text-[#667085] mt-0.5">Open your Digital Visitor Pass and scan the Departure QR code at reception.</p>
                  </div>
                </div>
              </div>

              {/* Support Request Form */}
              <div className="space-y-2 pt-1 border-t border-[#E5EAF2]">
                <h4 className="font-semibold text-[#17243A]">Submit a Support Request</h4>
                {supportSubmitted ? (
                  <div className="p-3 rounded-xl glass-badge-success text-xs font-medium flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Request sent to the North Gate Help Desk. Security will assist shortly.</span>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!supportMessage.trim()) return;
                      setSupportSubmitted(true);
                      setSupportMessage('');
                    }}
                    className="space-y-2"
                  >
                    <input
                      type="text"
                      value={supportName}
                      onChange={(e) => setSupportName(e.target.value)}
                      placeholder="Your name or phone (optional)"
                      className="w-full px-3 py-2 rounded-xl apple-input text-xs"
                    />
                    <textarea
                      rows={2}
                      value={supportMessage}
                      onChange={(e) => setSupportMessage(e.target.value)}
                      placeholder="Describe your issue (e.g. OTP delay, host confirmation)"
                      className="w-full px-3 py-2 rounded-xl apple-input text-xs resize-none"
                      required
                    />
                    <button
                      type="submit"
                      className="w-full py-2.5 rounded-full liquid-btn-primary text-xs font-semibold flex items-center justify-center space-x-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Support Request</span>
                    </button>
                  </form>
                )}
              </div>
            </div>

            <button
              onClick={() => setIsSupportModalOpen(false)}
              className="w-full py-2.5 rounded-full liquid-btn-secondary text-xs font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Information / Notice Modal */}
      {isNoticeModalOpen && noticeModalContent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17243A]/30 backdrop-blur-md animate-fadeIn">
          <div className="glass-panel-elevated max-w-sm w-full p-6 text-[#17243A] relative space-y-4">
            <div className="flex items-center space-x-2.5 text-[#1769D2]">
              <Info className="w-5 h-5 stroke-[1.8]" />
              <h3 className="text-base font-semibold text-[#17243A]">{noticeModalContent.title}</h3>
            </div>
            <p className="text-xs text-[#667085] leading-relaxed">{noticeModalContent.message}</p>
            <div className="flex items-center space-x-2 pt-2">
              {noticeModalContent.actionLabel && (
                <button
                  onClick={noticeModalContent.onAction || (() => setIsNoticeModalOpen(false))}
                  className="flex-1 py-2.5 rounded-full liquid-btn-primary font-semibold text-xs"
                >
                  {noticeModalContent.actionLabel}
                </button>
              )}
              <button
                onClick={() => setIsNoticeModalOpen(false)}
                className="flex-1 py-2.5 rounded-full liquid-btn-secondary font-medium text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile QR Target Host Configuration Modal */}
      {isQrHostModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17243A]/30 backdrop-blur-md animate-fadeIn">
          <div className="glass-panel-elevated max-w-md w-full p-6 text-[#17243A] relative space-y-4">
            <div className="flex items-center justify-between border-b border-white/80 pb-3.5">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EAF3FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
                  <Settings className="w-5 h-5 stroke-[1.8]" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#17243A]">Check-in QR Target Host</h3>
                  <p className="text-[11px] text-[#667085]">Configure reachable address for mobile camera scanning</p>
                </div>
              </div>
              <button
                onClick={() => setIsQrHostModalOpen(false)}
                className="w-8 h-8 rounded-full liquid-btn-secondary text-[#667085] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-[#667085] leading-relaxed">
                Mobile phone cameras cannot connect to <code className="bg-[#F5F8FC] border border-[#E5EAF2] px-1.5 py-0.5 rounded text-[#DC4545]">localhost</code> from another device. For same Wi-Fi scanning, enter your computer&apos;s LAN IP (e.g. <code className="text-[#17243A]">192.168.0.3</code>) or deployed HTTPS domain.
              </p>

              <div>
                <label className="block text-xs font-semibold text-[#17243A] mb-1.5">
                  Reachable Base URL or Host IP
                </label>
                <input
                  type="text"
                  value={tempCustomHostInput}
                  onChange={(e) => setTempCustomHostInput(e.target.value)}
                  placeholder="e.g. 192.168.0.3:5173 or https://campuspass.institution.edu"
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs font-mono"
                />
              </div>

              {/* Quick Preset Buttons */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const port = typeof window !== 'undefined' && window.location.port ? `:${window.location.port}` : ':5173';
                    setTempCustomHostInput(`http://${getReachableLanIp()}${port}`);
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1769D2] border border-[#DBEAFE] text-[11px] font-medium flex items-center space-x-1.5"
                >
                  <Wifi className="w-3 h-3" />
                  <span>Wi-Fi LAN ({getReachableLanIp()})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTempCustomHostInput('https://campuspass.alphacollege.edu')}
                  className="px-3 py-1.5 rounded-full liquid-btn-secondary text-[11px] font-medium"
                >
                  Production Example
                </button>
              </div>

              <div className="p-3 rounded-xl glass-surface-inner text-[11px] text-[#17243A] space-y-1">
                <p className="font-semibold">Preview Target URL:</p>
                <p className="font-mono text-[10px] text-[#1769D2] break-all">
                  {tempCustomHostInput
                    ? (tempCustomHostInput.startsWith('http') ? tempCustomHostInput.replace(/\/+$/, '') : `http://${tempCustomHostInput}`) + '/visitor?screen=register'
                    : checkInUrl}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  let cleaned = tempCustomHostInput.trim();
                  if (cleaned && !cleaned.startsWith('http://') && !cleaned.startsWith('https://')) {
                    const port = typeof window !== 'undefined' && window.location.port ? `:${window.location.port}` : ':5173';
                    cleaned = `http://${cleaned}${cleaned.includes(':') ? '' : port}`;
                  }
                  setCustomQrHost(cleaned);
                  setIsQrHostModalOpen(false);
                }}
                className="flex-1 py-2.5 rounded-full liquid-btn-primary font-semibold text-xs"
              >
                Apply Target URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomQrHost('');
                  setIsQrHostModalOpen(false);
                }}
                className="px-4 py-2.5 rounded-full liquid-btn-secondary text-xs font-medium"
              >
                Reset Auto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Check-in QR Code Scanner Modal */}
      <QrScannerModal
        isOpen={isQrScannerOpen}
        onClose={() => setIsQrScannerOpen(false)}
        onValidScan={handleValidQrScan}
      />

      {/* Daylight Minimal Glass Footer */}
      <footer className="relative z-10 border-t border-white/75 py-4 px-6 sm:px-10 mt-auto backdrop-blur-xl bg-white/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
        <div className="max-w-[1400px] mx-auto w-full flex flex-col sm:flex-row items-center justify-between text-xs text-[#667085] space-y-2 sm:space-y-0">
          <div className="flex items-center space-x-2">
            <span className="text-[#17243A] font-semibold">CampusPass</span>
            <span className="text-[#98A2B3]">&bull;</span>
            <span className="text-[#667085] font-medium">Alpha College of Engineering</span>
          </div>
          <div className="flex items-center space-x-3 text-[11px] font-medium text-[#667085]">
            <span className="hidden sm:inline-block w-16 h-[1px] bg-[#E5EAF2]" />
            <span>Building a Smarter Campus</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

