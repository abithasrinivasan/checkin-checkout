import React from 'react';
import { Shield, Smartphone, MapPin, Database, Award, ArrowLeft, CheckCircle2, Lock } from 'lucide-react';
import { Card, Badge, Button } from '../components/ui';

interface AboutPageProps {
  onBack: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onBack }) => {
  return (
    <div className="max-w-4xl mx-auto py-10 px-4 sm:px-6 space-y-8">
      {/* Top Breadcrumb */}
      <div className="flex items-center justify-between">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          onClick={onBack}
        >
          Back to Home
        </Button>
        <Badge variant="primary" size="sm">
          Architecture & Privacy
        </Badge>
      </div>

      {/* Header Card */}
      <Card variant="raised" padding="lg">
        <div className="flex items-center space-x-3 mb-4">
          <div className="w-12 h-12 rounded-2xl bg-[#1769D2] text-white flex items-center justify-center shadow-[0_6px_18px_rgba(23,105,210,0.22)]">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[#17243A]">CampusPass System Architecture</h1>
            <p className="text-xs text-[#667085]">Security standards, privacy compliance &amp; visitor identity protocol</p>
          </div>
        </div>
        <p className="text-sm text-[#667085] leading-relaxed">
          CampusPass is an institutional visitor management application engineered for educational campuses, research centers, and colleges.
          It replaces vulnerable paper visitor books with a structured, verified digital workflow.
        </p>
      </Card>

      {/* 4 Pillars Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Pillar 1 */}
        <Card variant="default" padding="md">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center mb-4">
            <Smartphone className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-[#17243A] mb-2">Leader-Operated Verification</h2>
          <p className="text-xs text-[#667085] leading-relaxed mb-3">
            Group members are not burdened with repetitive onboarding queues. The team leader&apos;s device captures arrival photos sequentially.
          </p>
          <ul className="text-xs text-[#17243A] space-y-1.5">
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Single-face boundary guidance</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Duplicate capture prevention</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Client-side visual snapshot capture</span>
            </li>
          </ul>
        </Card>

        {/* Pillar 2 */}
        <Card variant="default" padding="md">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-[#17243A] mb-2">Individual Phone OTP Verification</h2>
          <p className="text-xs text-[#667085] leading-relaxed mb-3">
            Each visitor verifies possession of their phone via a 6-digit one-time verification code before gate clearance.
          </p>
          <ul className="text-xs text-[#17243A] space-y-1.5">
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Prevents unauthorized registrations</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Direct proof of mobile possession</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Expiring single-use session tokens</span>
            </li>
          </ul>
        </Card>

        {/* Pillar 3 */}
        <Card variant="default" padding="md">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center mb-4">
            <MapPin className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-[#17243A] mb-2">Personal Device Geolocation</h2>
          <p className="text-xs text-[#667085] leading-relaxed mb-3">
            Visitors grant location permission on their own devices to confirm physical arrival at the campus perimeter.
          </p>
          <ul className="text-xs text-[#17243A] space-y-1.5">
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Standard browser geolocation consent</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Point-in-time check-in coordinates</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Manual guard fallback for shielded areas</span>
            </li>
          </ul>
        </Card>

        {/* Pillar 4 */}
        <Card variant="default" padding="md">
          <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center mb-4">
            <Award className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-[#17243A] mb-2">Security Approval &amp; Audit Records</h2>
          <p className="text-xs text-[#667085] leading-relaxed mb-3">
            Security staff review entry decisions visually with transparent pass tracking and QR departure self-checkout.
          </p>
          <ul className="text-xs text-[#17243A] space-y-1.5">
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Individual approval and audit trails</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Live campus occupancy analytics</span>
            </li>
            <li className="flex items-center space-x-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A36A] shrink-0" />
              <span>Instant QR code departure checkout</span>
            </li>
          </ul>
        </Card>
      </div>

      {/* Compliance Card */}
      <Card variant="flat" padding="md">
        <div className="flex items-start space-x-3">
          <Database className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">Indian DPDP Act 2023 Compliance</h3>
            <p className="text-xs text-slate-500 leading-relaxed mt-1">
              CampusPass processes temporary visitor data solely for campus perimeter security and emergency evacuation rosters.
              Biometric embeddings are not stored permanently, and data retention policies enforce automated cleanup.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};
