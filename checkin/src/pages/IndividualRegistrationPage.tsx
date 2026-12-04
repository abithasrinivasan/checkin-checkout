import React, { useState } from 'react';
import {
  UserCheck,
  Shield,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Building2,
  User,
  Calendar,
  Phone,
  FileCheck,
  ExternalLink,
  Edit3,
  Clock,
  QrCode,
  AlertCircle,
  Download,
  Printer
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Input, Card, Badge, Alert } from '../components/ui';
import { CameraCapture } from '../components/CameraCapture';
import { StorageService } from '../services/storage';
import { SupabaseDataService } from '../services/supabaseDataService';
import { buildCheckoutPassQrPayload, generateOpaqueCheckoutToken } from '../utils/qrUrlService';
import { Visitor, VisitRecord } from '../types';
import { useRegistration } from '../context/RegistrationContext';

interface IndividualRegistrationPageProps {
  onBack: () => void;
  onNavigateToSecurity: () => void;
}

type Step = 'details' | 'photo' | 'review' | 'confirmation';

export const IndividualRegistrationPage: React.FC<IndividualRegistrationPageProps> = ({
  onBack,
  onNavigateToSecurity,
}) => {
  const { updateIndividual } = useRegistration();

  // Current registration step
  const [currentStep, setCurrentStep] = useState<Step>('details');

  // Form Fields
  const [fullName, setFullName] = useState<string>('');
  const [countryCode, setCountryCode] = useState<string>('+91');
  const [mobileNumber, setMobileNumber] = useState<string>('');
  const [companyName, setCompanyName] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('Campus Tour / Admissions');
  const [customPurpose, setCustomPurpose] = useState<string>('');
  const [hostName, setHostName] = useState<string>('Admissions Office');
  const [hostDepartment, setHostDepartment] = useState<string>('Admissions');
  const [expectedDate, setExpectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [consentGiven, setConsentGiven] = useState<boolean>(false);

  // Form Errors
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Photo state
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [isPhotoBypassed, setIsPhotoBypassed] = useState<boolean>(false);

  // Submission & Confirmation state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');
  const [submittedVisitor, setSubmittedVisitor] = useState<Visitor | null>(null);
  const [submittedVisitRecord, setSubmittedVisitRecord] = useState<VisitRecord | null>(null);

  // Validation
  const validateDetails = (): boolean => {
    const errs: Record<string, string> = {};

    const cleanName = fullName.trim();
    if (!cleanName) {
      errs.fullName = 'Full legal name is required.';
    } else if (cleanName.length < 3) {
      errs.fullName = 'Name must be at least 3 characters.';
    } else if (!/^[a-zA-Z\s.'-]+$/.test(cleanName)) {
      errs.fullName = 'Name should only contain letters and standard characters.';
    }

    const cleanPhone = mobileNumber.replace(/\D/g, '');
    if (!cleanPhone) {
      errs.mobileNumber = 'Mobile number is required.';
    } else if (cleanPhone.length < 10) {
      errs.mobileNumber = 'Please enter a valid 10-digit mobile number.';
    }

    const effectivePurpose = purpose === 'Other' ? customPurpose.trim() : purpose;
    if (!effectivePurpose) {
      errs.purpose = 'Please specify the purpose of your visit.';
    }

    if (!hostName.trim()) {
      errs.hostName = 'Host person or department to meet is required.';
    }

    if (!expectedDate) {
      errs.expectedDate = 'Expected visit date is required.';
    }

    if (!consentGiven) {
      errs.consentGiven = 'Consent to campus visitor screening and temporary record keeping is mandatory.';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Step 1 -> Step 2
  const handleProceedToPhoto = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateDetails()) return;

    // Update central context
    const fullPhone = `${countryCode} ${mobileNumber.trim()}`;
    const effectivePurpose = purpose === 'Other' ? customPurpose.trim() : purpose;

    updateIndividual({
      fullName: fullName.trim(),
      phone: fullPhone,
      companyName: companyName.trim() || 'Independent Visitor',
      purpose: effectivePurpose,
      hostName: hostName.trim(),
      hostDepartment,
      consentGiven: true,
    });

    setCurrentStep('photo');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 2: Photo captured
  const handlePhotoCaptured = (dataUrl: string) => {
    setPhotoDataUrl(dataUrl);
    setIsPhotoBypassed(false);
  };

  // Step 2: Photo bypassed
  const handlePhotoBypassed = () => {
    setPhotoDataUrl(null);
    setIsPhotoBypassed(true);
    setCurrentStep('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 2 -> Step 3
  const handleProceedToReview = () => {
    setCurrentStep('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Step 3 -> Step 4 (Registration Submission)
  const handleFinalSubmit = async () => {
    if (isSubmitting) return; // Prevent duplicate submissions

    setIsSubmitting(true);
    setSubmitError('');

    try {
      const fullPhone = `${countryCode} ${mobileNumber.trim()}`;
      const effectivePurpose = purpose === 'Other' ? customPurpose.trim() : purpose;
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      const generatedVisitorId = `CPV-2026-IND-${randomSuffix}`;
      const generatedVisitId = `REC-2026-IND-${Date.now().toString(36).toUpperCase()}`;

      // 1. Create Visitor Profile with separate session & Checkout QR credentials
      const visitor: Visitor = {
        visitorId: generatedVisitorId,
        fullName: fullName.trim(),
        phone: fullPhone,
        companyName: companyName.trim() || 'Independent Visitor',
        purpose: effectivePurpose,
        hostName: hostName.trim(),
        hostDepartment,
        isLeader: false,
        faceImagePath: photoDataUrl || undefined,
        faceVerificationStatus: photoDataUrl ? 'verified' : 'manual_override',
        otpVerificationStatus: 'pending',
        gpsPermissionStatus: 'pending',
        consentGiven: true,
        createdAt: new Date().toISOString(),
        individualAccessToken: `token-${Date.now().toString(36)}`,
        checkoutQrToken: generateOpaqueCheckoutToken(),
      };

      // 2. Create Visit Record (Status = PENDING - awaiting guard turnstile approval)
      const visitRecord: VisitRecord = {
        visitId: generatedVisitId,
        visitorId: generatedVisitorId,
        gateId: 'gate-01',
        gateName: 'North Main Gate',
        entryStatus: 'registered',
        exitStatus: 'not_entered',
        status: 'PENDING',
        purpose: effectivePurpose,
        hostName: hostName.trim(),
        hostDepartment,
        createdAt: new Date().toISOString(),
      };

      // 3. Register with Supabase backend when configured (falls back cleanly to Demo Mode)
      const result = await SupabaseDataService.registerVisitorWithBackend({ visitor, visitRecord });

      setSubmittedVisitor(result.visitor);
      setSubmittedVisitRecord(result.visitRecord);
      setCurrentStep('confirmation');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setSubmitError(err?.message || 'Registration failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Reset form to register another visitor
  const handleReset = () => {
    setFullName('');
    setMobileNumber('');
    setCompanyName('');
    setPurpose('Campus Tour / Admissions');
    setCustomPurpose('');
    setHostName('Admissions Office');
    setHostDepartment('Admissions');
    setConsentGiven(false);
    setPhotoDataUrl(null);
    setIsPhotoBypassed(false);
    setErrors({});
    setSubmittedVisitor(null);
    setSubmittedVisitRecord(null);
    setCurrentStep('details');
  };

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 sm:px-6">
      {/* Top Header & Breadcrumb */}
      <div className="flex items-center justify-between mb-6">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          onClick={currentStep === 'details' ? onBack : () => setCurrentStep('details')}
        >
          {currentStep === 'details' ? 'Back to Home' : 'Back to Form'}
        </Button>
        <Badge variant="primary" size="sm">
          Option 01 &bull; Individual Pass
        </Badge>
      </div>

      {/* 4-Step Stepper Header */}
      <div className="glass-panel p-4 rounded-[28px] mb-8">
        <div className="flex items-center justify-between text-xs font-semibold overflow-x-auto pb-1">
          {/* Step 1: Details */}
          <div
            className={`flex items-center space-x-2 shrink-0 ${
              currentStep === 'details' ? 'text-[#1769D2] font-bold' : 'text-[#526277]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                currentStep === 'details'
                  ? 'glass-step-circle-active'
                  : 'glass-step-circle'
              }`}
            >
              1
            </span>
            <span>Details</span>
          </div>
          <div className="h-0.5 w-8 bg-[#CBD8EA]/75 shrink-0" />

          {/* Step 2: Photo */}
          <div
            className={`flex items-center space-x-2 shrink-0 ${
              currentStep === 'photo' ? 'text-[#1769D2] font-bold' : 'text-[#526277]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                currentStep === 'photo'
                  ? 'glass-step-circle-active'
                  : 'glass-step-circle'
              }`}
            >
              2
            </span>
            <span>Photo</span>
          </div>
          <div className="h-0.5 w-8 bg-[#CBD8EA]/75 shrink-0" />

          {/* Step 3: Review */}
          <div
            className={`flex items-center space-x-2 shrink-0 ${
              currentStep === 'review' ? 'text-[#1769D2] font-bold' : 'text-[#526277]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                currentStep === 'review'
                  ? 'glass-step-circle-active'
                  : 'glass-step-circle'
              }`}
            >
              3
            </span>
            <span>Review</span>
          </div>
          <div className="h-0.5 w-8 bg-[#CBD8EA]/75 shrink-0" />

          {/* Step 4: Confirmation */}
          <div
            className={`flex items-center space-x-2 shrink-0 ${
              currentStep === 'confirmation' ? 'text-emerald-600 font-bold' : 'text-[#526277]'
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${
                currentStep === 'confirmation'
                  ? 'bg-emerald-600 text-white shadow-[0_6px_16px_rgba(22,163,106,0.28)]'
                  : 'glass-step-circle'
              }`}
            >
              4
            </span>
            <span>Digital Pass</span>
          </div>
        </div>
      </div>

      {/* STEP 1: VISITOR FORM */}
      {currentStep === 'details' && (
        <Card variant="raised" padding="lg">
          <div className="flex items-center space-x-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <UserCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">Individual Visitor Registration</h2>
              <p className="text-xs text-slate-500">
                Provide your details to generate your electronic campus entry pass.
              </p>
            </div>
          </div>

          <form onSubmit={handleProceedToPhoto} className="space-y-5">
            {/* Full Name & Mobile Number */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Input
                  label="Full Legal Name"
                  required
                  placeholder="e.g. Ramesh Kumar"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  error={errors.fullName}
                  leftIcon={<User className="w-4 h-4" />}
                />
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center justify-between mb-1.5">
                  <span>
                    Mobile Number <span className="text-rose-500">*</span>
                  </span>
                </label>
                <div className="flex items-center space-x-2">
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="min-h-[44px] px-2.5 rounded-lg border border-slate-300 text-sm font-semibold bg-slate-50 text-slate-800 outline-none focus:border-blue-600"
                  >
                    <option value="+91">+91 (IN)</option>
                    <option value="+1">+1 (US)</option>
                    <option value="+44">+44 (UK)</option>
                    <option value="+971">+971 (AE)</option>
                  </select>
                  <div className="flex-1">
                    <input
                      type="tel"
                      required
                      placeholder="98765 43210"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      className={`w-full rounded-lg text-sm bg-white border transition-colors outline-none min-h-[44px] px-3.5 text-slate-900 placeholder:text-slate-400 focus:ring-2 ${
                        errors.mobileNumber
                          ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100 bg-rose-50/20'
                          : 'border-slate-300 focus:border-blue-600 focus:ring-blue-100'
                      }`}
                    />
                  </div>
                </div>
                {errors.mobileNumber && (
                  <p className="text-xs text-rose-600 font-medium mt-1">{errors.mobileNumber}</p>
                )}
              </div>
            </div>

            {/* Organization / Company (Optional) */}
            <div>
              <Input
                label="Organization / Affiliation (Optional)"
                placeholder="e.g. Parent / Independent / TCS / IIT Madras"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                leftIcon={<Building2 className="w-4 h-4" />}
                helperText="Leave empty if visiting independently or as a parent."
              />
            </div>

            {/* Purpose of Visit & Expected Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center justify-between mb-1.5">
                  <span>
                    Purpose of Visit <span className="text-rose-500">*</span>
                  </span>
                </label>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-sm bg-white text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                >
                  <option value="Campus Tour / Admissions">Campus Tour / Admissions</option>
                  <option value="Faculty / Professor Meeting">Faculty / Professor Meeting</option>
                  <option value="Parent-Teacher Interaction">Parent-Teacher Interaction</option>
                  <option value="Guest Lecture / Workshop">Guest Lecture / Workshop</option>
                  <option value="Vendor / Maintenance / Delivery">Vendor / Maintenance / Delivery</option>
                  <option value="Official Administrative Work">Official Administrative Work</option>
                  <option value="Other">Other (Specify below)</option>
                </select>
                {purpose === 'Other' && (
                  <div className="mt-2">
                    <Input
                      placeholder="Please describe visit purpose..."
                      value={customPurpose}
                      onChange={(e) => setCustomPurpose(e.target.value)}
                      error={errors.purpose}
                    />
                  </div>
                )}
              </div>

              <div>
                <Input
                  label="Expected Visit Date"
                  type="date"
                  required
                  min={new Date().toISOString().split('T')[0]}
                  value={expectedDate}
                  onChange={(e) => setExpectedDate(e.target.value)}
                  error={errors.expectedDate}
                  leftIcon={<Calendar className="w-4 h-4" />}
                />
              </div>
            </div>

            {/* Host Person & Department */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Input
                  label="Host / Person to Meet"
                  required
                  placeholder="e.g. Dr. Sunita Rao / Admissions Officer"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  error={errors.hostName}
                />
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center justify-between mb-1.5">
                  <span>Department</span>
                </label>
                <select
                  value={hostDepartment}
                  onChange={(e) => setHostDepartment(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 glass-input text-sm text-[#17243A]"
                >
                  <option value="Admissions">Admissions & Outreach</option>
                  <option value="Computer Science">Computer Science & Engg</option>
                  <option value="Mechanical">Mechanical Engineering</option>
                  <option value="Sciences">Basic Sciences & Humanities</option>
                  <option value="Administration">Main Administration</option>
                  <option value="Library">Central Library</option>
                  <option value="Principal Office">Principal Office</option>
                </select>
              </div>
            </div>

            {/* Mandatory DPDP 2023 Consent Checkbox */}
            <div className="pt-2">
              <label className="flex items-start space-x-3 cursor-pointer p-3.5 rounded-xl glass-surface-inner hover:border-[#60A5FA]/70 transition-colors">
                <input
                  type="checkbox"
                  checked={consentGiven}
                  onChange={(e) => setConsentGiven(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded text-blue-600 border-slate-300 focus:ring-blue-500"
                />
                <span className="text-xs text-slate-600 leading-relaxed">
                  I consent to the collection and processing of my visit credentials and photo in compliance with campus security regulations and the <strong>Digital Personal Data Protection (DPDP) Act 2023</strong>. My data will be kept strictly for visitor log keeping and emergency safety records.
                </span>
              </label>
              {errors.consentGiven && (
                <p className="text-xs text-rose-600 font-medium mt-1.5">{errors.consentGiven}</p>
              )}
            </div>

            {/* Actions */}
            <div className="pt-4 flex items-center justify-end space-x-3">
              <Button variant="outline" size="md" onClick={onBack}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Proceed to Photo Capture
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* STEP 2: PHOTO CAPTURE */}
      {currentStep === 'photo' && (
        <Card variant="raised" padding="lg">
          <div className="mb-6 text-center">
            <h2 className="text-xl font-bold text-slate-900">Step 2: Visitor Face Photo</h2>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Please capture a clear photo of your face. This will be embedded in your digital badge for security guard verification at the entrance.
            </p>
          </div>

          <CameraCapture
            onCapture={handlePhotoCaptured}
            onContinue={handleProceedToReview}
            existingPhoto={photoDataUrl}
            visitorName={fullName}
            allowSkip={false}
          />

          {photoDataUrl && (
            <div className="mt-8 pt-4 border-t border-slate-100 flex items-center justify-between">
              <Button
                variant="outline"
                size="md"
                leftIcon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => setCurrentStep('details')}
              >
                Edit Information
              </Button>
              <Button
                variant="primary"
                size="md"
                rightIcon={<ArrowRight className="w-4 h-4" />}
                onClick={handleProceedToReview}
              >
                Continue to Review
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* STEP 3: REVIEW DETAILS */}
      {currentStep === 'review' && (
        <Card variant="raised" padding="lg">
          <div className="flex items-center space-x-3 mb-6">
            <div className="w-12 h-12 rounded-2xl bg-[#EAF3FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
              <FileCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#17243A]">Review Your Registration</h2>
              <p className="text-xs text-[#667085]">
                Please verify your details before submitting to Gate Security.
              </p>
            </div>
          </div>

          <div className="glass-surface-inner rounded-2xl p-6 mb-6 space-y-4">
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 pb-4 border-b border-slate-200/60">
              <div className="w-24 h-24 rounded-2xl overflow-hidden bg-slate-200 border-2 border-white shadow-md shrink-0 flex items-center justify-center">
                {photoDataUrl ? (
                  <img src={photoDataUrl} alt="Visitor snapshot" className="w-full h-full object-cover" />
                ) : (
                  <User className="w-10 h-10 text-slate-400" />
                )}
              </div>
              <div className="flex-1 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-1">
                  <h3 className="text-lg font-bold text-slate-900">{fullName}</h3>
                  <Badge variant={photoDataUrl ? 'success' : 'warning'} size="sm">
                    {photoDataUrl ? 'Photo Verified' : 'Manual ID Check Required'}
                  </Badge>
                </div>
                <p className="text-xs text-slate-600 font-mono">{countryCode} {mobileNumber}</p>
                <p className="text-xs text-slate-500 mt-0.5">{companyName || 'Independent Visitor'}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px]">
                  Purpose of Visit
                </span>
                <p className="text-slate-800 font-medium text-sm mt-0.5">
                  {purpose === 'Other' ? customPurpose : purpose}
                </p>
              </div>

              <div>
                <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px]">
                  Expected Visit Date
                </span>
                <p className="text-slate-800 font-medium text-sm mt-0.5">
                  {expectedDate}
                </p>
              </div>

              <div>
                <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px]">
                  Person to Meet (Host)
                </span>
                <p className="text-slate-800 font-medium text-sm mt-0.5">
                  {hostName}
                </p>
              </div>

              <div>
                <span className="font-semibold text-slate-400 uppercase tracking-wider text-[10px]">
                  Department
                </span>
                <p className="text-slate-800 font-medium text-sm mt-0.5">
                  {hostDepartment}
                </p>
              </div>
            </div>
          </div>

          <Alert variant="info" className="mb-6">
            After submission, your entry pass will be queued for inspection. Please present your pass to the Security Guard at the entrance turnstile.
          </Alert>

          {submitError && (
            <Alert variant="danger" className="mb-6">
              {submitError}
            </Alert>
          )}

          <div className="flex items-center justify-between pt-2">
            <Button
              variant="outline"
              size="md"
              leftIcon={<Edit3 className="w-4 h-4" />}
              onClick={() => setCurrentStep('details')}
              disabled={isSubmitting}
            >
              Edit Details
            </Button>

            <Button
              variant="primary"
              size="lg"
              isLoading={isSubmitting}
              rightIcon={<CheckCircle2 className="w-4 h-4" />}
              onClick={handleFinalSubmit}
            >
              Confirm & Submit Registration
            </Button>
          </div>
        </Card>
      )}

      {/* STEP 4: REGISTRATION CONFIRMATION & DIGITAL PASS */}
      {currentStep === 'confirmation' && submittedVisitor && submittedVisitRecord && (
        <div className="space-y-6 animate-fadeIn">
          {/* Prototype Notice Banner */}
          <Alert variant="warning" title="Prototype Registration Active">
            This visitor pass has been saved to the client prototype database. Security approval is a separate guard-controlled process.
          </Alert>

          {/* Status Ribbon */}
          <div className="flex items-center justify-between p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
            <div className="flex items-center space-x-3">
              <Clock className="w-5 h-5 text-amber-600 animate-pulse" />
              <div>
                <h4 className="font-bold text-sm">Status: PENDING SECURITY APPROVAL</h4>
                <p className="text-xs text-amber-700">
                  Please proceed to North Main Gate and present this pass to Gate Security.
                </p>
              </div>
            </div>
            <Badge variant="warning" size="md">
              Pending Guard
            </Badge>
          </div>

          {/* Official Digital Visitor Pass Card */}
          <Card variant="raised" padding="none" className="overflow-hidden border border-[#E5EAF2]">
            {/* Pass Header */}
            <div className="bg-[#EFF6FF] text-[#17243A] p-5 flex items-center justify-between border-b border-[#DBEAFE]">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-[#1769D2] flex items-center justify-center text-white">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-base text-[#17243A]">CampusPass Official Entry Pass</h3>
                  <p className="text-[11px] text-[#667085]">Alpha College of Engineering &bull; Gate 01</p>
                </div>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-semibold text-[#667085] block">Pass ID</span>
                <span className="font-mono text-xs font-bold text-[#1769D2]">
                  {submittedVisitRecord.visitId}
                </span>
              </div>
            </div>

            {/* Pass Body */}
            <div className="p-6 bg-white/55 backdrop-blur-md flex flex-col sm:flex-row items-center sm:items-start gap-6">
              {/* Photo & QR Column */}
              <div className="flex flex-col items-center shrink-0">
                <div className="w-28 h-28 rounded-2xl overflow-hidden border-2 border-white/90 shadow-sm mb-3 glass-surface-inner flex items-center justify-center">
                  {submittedVisitor.faceImagePath ? (
                    <img
                      src={submittedVisitor.faceImagePath}
                      alt="Pass holder"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-12 h-12 text-[#98A2B3]" />
                  )}
                </div>
                {submittedVisitRecord.status === 'INSIDE' && submittedVisitor.checkoutQrToken ? (
                  <>
                    <div className="p-2 bg-white border border-white/90 rounded-xl shadow-xs">
                      <QRCodeSVG
                        id="individual-checkout-pass-qr"
                        value={buildCheckoutPassQrPayload(submittedVisitor.checkoutQrToken)}
                        size={112}
                        level="M"
                        fgColor="#17243A"
                      />
                    </div>
                    <span className="text-[10px] font-mono text-emerald-700 font-semibold mt-1">
                      Exit Checkout Pass QR
                    </span>
                    <div className="flex items-center gap-1.5 mt-2">
                      <button
                        type="button"
                        onClick={() => {
                          const svg = document.getElementById('individual-checkout-pass-qr');
                          if (!svg) return;
                          const serializer = new XMLSerializer();
                          const blob = new Blob([serializer.serializeToString(svg)], { type: 'image/svg+xml' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `CampusPass-${submittedVisitor.visitorId}-CheckoutQR.svg`;
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="px-2 py-1 rounded-lg bg-purple-50 text-[#5B0F9E] text-[10px] font-bold hover:bg-purple-100 inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        Download QR
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold hover:bg-slate-200 inline-flex items-center gap-1"
                      >
                        <Printer className="w-3 h-3" />
                        Print Pass
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="p-3 bg-purple-50/80 border border-purple-200 rounded-xl text-center max-w-[136px]">
                    <QrCode className="w-7 h-7 text-purple-600 mx-auto mb-1" />
                    <p className="text-[10px] font-bold text-[#3D087B] leading-tight">
                      Checkout QR Locked
                    </p>
                    <p className="text-[9px] text-slate-600 mt-1 leading-tight">
                      Activates after Security Gate Check-In (Status: INSIDE).
                    </p>
                  </div>
                )}
              </div>

              {/* Data Column */}
              <div className="flex-1 w-full space-y-3 text-center sm:text-left">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Visitor Full Name
                  </span>
                  <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">
                    {submittedVisitor.fullName}
                  </h2>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase">
                      Visitor ID
                    </span>
                    <p className="font-mono font-bold text-slate-800">{submittedVisitor.visitorId}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase">
                      Contact Phone
                    </span>
                    <p className="font-mono text-slate-700">{submittedVisitor.phone}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase">
                      Person to Meet
                    </span>
                    <p className="font-medium text-slate-800">{submittedVisitor.hostName}</p>
                  </div>

                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase">
                      Department
                    </span>
                    <p className="font-medium text-slate-800">{submittedVisitor.hostDepartment}</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span>Entry Status: <strong className="text-amber-600 uppercase font-semibold">Registered (Awaiting Guard)</strong></span>
                  <span>Registered: {new Date(submittedVisitor.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              </div>
            </div>
          </Card>

          {/* Action Toolbar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <Button
              variant="outline"
              size="md"
              className="w-full sm:w-auto"
              onClick={handleReset}
            >
              Register Another Visitor
            </Button>

            <div className="flex items-center space-x-3 w-full sm:w-auto">
              <Button
                variant="secondary"
                size="md"
                className="w-full sm:w-auto"
                onClick={onBack}
              >
                Back to Home
              </Button>

              <Button
                variant="primary"
                size="md"
                rightIcon={<ExternalLink className="w-4 h-4" />}
                className="w-full sm:w-auto"
                onClick={onNavigateToSecurity}
              >
                View in Security Dashboard
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
