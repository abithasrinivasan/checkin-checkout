import React, { useState } from 'react';
import {
  User,
  Users,
  ArrowRight,
  CheckCircle2,
  QrCode,
  Sparkles,
  Building,
  Smartphone,
  ChevronRight
} from 'lucide-react';
import { Button, Badge, Alert } from '../components/ui';
import { useRegistration } from '../context/RegistrationContext';

interface WelcomePageProps {
  onSelectFlow: (flow: 'individual' | 'group') => void;
  onOpenQrModal: () => void;
  onLoadDemoScenario: () => void;
}

export const WelcomePage: React.FC<WelcomePageProps> = ({
  onSelectFlow,
  onOpenQrModal,
  onLoadDemoScenario,
}) => {
  const [selectedChoice, setSelectedChoice] = useState<'individual' | 'group' | null>(null);
  const { setFlow } = useRegistration();

  const handleStartFlow = (flow: 'individual' | 'group') => {
    setFlow(flow);
    onSelectFlow(flow);
  };

  return (
    <div className="min-h-[calc(100vh-140px)] flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto">
      {/* Hero Header */}
      <div className="text-center mb-10">
        <div className="inline-flex items-center space-x-2 px-3.5 py-1.5 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] text-xs font-semibold mb-4">
          <Building className="w-3.5 h-3.5" />
          <span>Official Gate Kiosk &bull; Campus Security Checkpoint</span>
        </div>

        <h1 className="text-4xl sm:text-5xl font-bold text-[#17243A] tracking-tight mb-3">
          Welcome to Our Campus
        </h1>
        <p className="text-base sm:text-lg text-[#667085] max-w-2xl mx-auto font-normal leading-relaxed">
          Register your visit securely and conveniently. Choose your registration type below to generate your official electronic visitor badge.
        </p>
      </div>

      {/* Two Registration Choices */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-10">
        {/* Choice 1: Individual Visitor */}
        <div
          onClick={() => setSelectedChoice('individual')}
          className={`cursor-pointer rounded-[24px] p-7 transition-all duration-200 relative flex flex-col justify-between border ${
            selectedChoice === 'individual'
              ? 'border-[#1769D2] bg-white shadow-[0_10px_30px_rgba(23,105,210,0.12)]'
              : 'border-[#E5EAF2] bg-white/85 hover:border-[#60A5FA] shadow-[0_8px_24px_rgba(30,60,100,0.06)]'
          }`}
        >
          {selectedChoice === 'individual' && (
            <div className="absolute top-4 right-4 text-[#1769D2]">
              <CheckCircle2 className="w-6 h-6" />
            </div>
          )}

          <div>
            <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#1769D2] mb-5">
              <User className="w-7 h-7" />
            </div>

            <Badge variant="primary" size="sm" className="mb-2">
              Option 01
            </Badge>
            <h2 className="text-2xl font-bold text-[#17243A] mt-1 mb-2">Individual Visitor</h2>
            <p className="text-sm text-[#667085] leading-relaxed mb-6">
              For solo guests, parents, guest lecturers, contractors, or delivery personnel meeting faculty or staff.
            </p>

            <ul className="space-y-2.5 text-xs text-[#667085] mb-6">
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0" />
                <span>Single-person registration &amp; host selection</span>
              </li>
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0" />
                <span>Camera verification photo &amp; consent check</span>
              </li>
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0" />
                <span>Phone SMS OTP verification</span>
              </li>
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0" />
                <span>Campus GPS location permission &amp; digital badge</span>
              </li>
            </ul>
          </div>

          <Button
            variant={selectedChoice === 'individual' ? 'primary' : 'outline'}
            size="lg"
            className="w-full rounded-full"
            rightIcon={<ArrowRight className="w-4 h-4" />}
            onClick={(e) => {
              e.stopPropagation();
              handleStartFlow('individual');
            }}
          >
            Start Individual Registration
          </Button>
        </div>

        {/* Choice 2: Group Visitor */}
        <div
          onClick={() => setSelectedChoice('group')}
          className={`cursor-pointer rounded-[24px] p-7 transition-all duration-200 relative flex flex-col justify-between border ${
            selectedChoice === 'group'
              ? 'border-[#1769D2] bg-white shadow-[0_10px_30px_rgba(23,105,210,0.12)]'
              : 'border-[#E5EAF2] bg-white/85 hover:border-[#60A5FA] shadow-[0_8px_24px_rgba(30,60,100,0.06)]'
          }`}
        >
          <div className="absolute top-4 right-4">
            <Badge variant="info" size="sm">
              Leader-Assisted Flow
            </Badge>
          </div>

          <div>
            <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#1769D2] mb-5">
              <Users className="w-7 h-7" />
            </div>

            <Badge variant="primary" size="sm" className="mb-2">
              Option 02
            </Badge>
            <h2 className="text-2xl font-bold text-[#17243A] mt-1 mb-2">Group Visitor Registration</h2>
            <p className="text-sm text-[#667085] leading-relaxed mb-6">
              For teams, companies, research delegations, and seminar cohorts.
            </p>

            <div className="bg-[#EFF6FF] border border-[#DBEAFE] rounded-2xl p-3.5 mb-6 text-xs text-[#17243A] space-y-1.5">
              <div className="flex items-center space-x-2 font-semibold text-[#17243A]">
                <Smartphone className="w-4 h-4 text-[#1769D2]" />
                <span>Single Phone Leader Scanning</span>
              </div>
              <p className="text-[11px] text-[#667085] leading-relaxed">
                The team leader operates their own smartphone camera to capture member verification snapshots. Each member verifies phone OTP &amp; grants GPS permission on their device.
              </p>
            </div>

            <ul className="space-y-2.5 text-xs text-slate-600 mb-6">
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Team leader controls face scanning sequence</span>
              </li>
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Independent phone OTP per member</span>
              </li>
              <li className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Personal device GPS permission links</span>
              </li>
            </ul>
          </div>

          <Button
            variant={selectedChoice === 'group' ? 'primary' : 'outline'}
            size="lg"
            className="w-full"
            rightIcon={<ArrowRight className="w-4 h-4" />}
            onClick={(e) => {
              e.stopPropagation();
              handleStartFlow('group');
            }}
          >
            Start Group Registration
          </Button>
        </div>
      </div>

      {/* Quick Test Demo Helper Card */}
      <div className="bg-gradient-to-r from-navy-900 to-navy-800 rounded-3xl p-6 text-white shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4 border border-navy-700">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-bold text-base text-white flex items-center space-x-2">
              <span>Ready for Immediate Testing?</span>
              <span className="text-[10px] font-semibold bg-blue-500/30 text-blue-300 px-2 py-0.5 rounded border border-blue-400/30">
                1-Click Demo
              </span>
            </h3>
            <p className="text-xs text-navy-200 mt-0.5">
              Instantly populate a complete 3-member group (1 team leader + 2 members) with face scans, independent OTPs, and GPS permissions.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 w-full sm:w-auto">
          <Button
            variant="secondary"
            size="sm"
            className="w-full sm:w-auto bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold border-none"
            rightIcon={<ChevronRight className="w-4 h-4" />}
            onClick={onLoadDemoScenario}
          >
            Load 3-Member Scenario
          </Button>
          <button
            onClick={onOpenQrModal}
            className="p-2.5 rounded-xl bg-navy-800 hover:bg-navy-700 text-navy-200 border border-navy-700 transition-colors"
            title="Inspect Campus Gate QR Code"
            type="button"
          >
            <QrCode className="w-5 h-5 text-blue-400" />
          </button>
        </div>
      </div>
    </div>
  );
};
