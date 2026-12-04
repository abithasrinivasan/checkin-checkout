import React, { useState } from 'react';
import {
  Users,
  Shield,
  Plus,
  Trash2,
  ArrowLeft,
  ArrowRight,
  Smartphone,
  AlertCircle,
  Building2,
  User,
  Calendar,
  Phone,
  CheckCircle2,
  UserCheck
} from 'lucide-react';
import { Button, Input, Card, Badge, Alert } from '../components/ui';
import { StorageService } from '../services/storage';
import { generateOpaqueCheckoutToken } from '../utils/qrUrlService';
import { Visitor, VisitorGroup } from '../types';
import { useRegistration } from '../context/RegistrationContext';

export interface GroupMemberDraft {
  tempId: string;
  fullName: string;
  phone: string;
  isLeader?: boolean;
}

interface GroupRegistrationLeaderPageProps {
  onBack: () => void;
  onProceedToFaceScan: (groupId: string) => void;
}

export const GroupRegistrationLeaderPage: React.FC<GroupRegistrationLeaderPageProps> = ({
  onBack,
  onProceedToFaceScan,
}) => {
  const { updateGroup } = useRegistration();

  // Group Details
  const [companyName, setCompanyName] = useState<string>('Apex Robotics Research Lab');
  const [leaderName, setLeaderName] = useState<string>('Dr. Sarah Jenkins');
  const [leaderPhone, setLeaderPhone] = useState<string>('+91 98451 22340');
  const [purpose, setPurpose] = useState<string>('Technical Seminar & Lab Accreditation');
  const [hostName, setHostName] = useState<string>('Prof. K. Ramanathan');
  const [hostDepartment, setHostDepartment] = useState<string>('Computer Science');
  const [expectedDate, setExpectedDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );

  // Group Members (Member #1 is Team Leader)
  const [members, setMembers] = useState<GroupMemberDraft[]>([
    {
      tempId: 'mem-1',
      fullName: 'Dr. Sarah Jenkins',
      phone: '+91 98451 22340',
      isLeader: true,
    },
    {
      tempId: 'mem-2',
      fullName: 'Marcus Vance',
      phone: '+91 97120 55431',
      isLeader: false,
    },
    {
      tempId: 'mem-3',
      fullName: 'Ananya Sharma',
      phone: '+91 99882 10452',
      isLeader: false,
    },
  ]);

  const [errors, setErrors] = useState<Record<string, string>>({});

  // Synchronize leader field changes to Member #1
  const handleLeaderNameChange = (val: string) => {
    setLeaderName(val);
    setMembers((prev) =>
      prev.map((m) => (m.isLeader ? { ...m, fullName: val } : m))
    );
  };

  const handleLeaderPhoneChange = (val: string) => {
    setLeaderPhone(val);
    setMembers((prev) =>
      prev.map((m) => (m.isLeader ? { ...m, phone: val } : m))
    );
  };

  // Add Member
  const handleAddMember = () => {
    const newMemberId = `mem-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    setMembers((prev) => [
      ...prev,
      {
        tempId: newMemberId,
        fullName: '',
        phone: '',
        isLeader: false,
      },
    ]);
  };

  // Remove Member
  const handleRemoveMember = (tempId: string) => {
    if (members.length <= 1) {
      alert('A group must have at least one team leader.');
      return;
    }
    setMembers((prev) => prev.filter((m) => m.tempId !== tempId));
  };

  // Update Member Field
  const handleMemberChange = (tempId: string, field: 'fullName' | 'phone', value: string) => {
    setMembers((prev) =>
      prev.map((m) => {
        if (m.tempId === tempId) {
          const updated = { ...m, [field]: value };
          // If leader is edited in table, sync to top input
          if (m.isLeader && field === 'fullName') setLeaderName(value);
          if (m.isLeader && field === 'phone') setLeaderPhone(value);
          return updated;
        }
        return m;
      })
    );
  };

  // Validation
  const validateForm = (): boolean => {
    const errs: Record<string, string> = {};

    if (!companyName.trim()) {
      errs.companyName = 'Organization / Company name is required.';
    }

    if (!leaderName.trim() || leaderName.trim().length < 3) {
      errs.leaderName = 'Valid team leader name is required (min 3 characters).';
    }

    const cleanLeaderPhone = leaderPhone.replace(/\D/g, '');
    if (!cleanLeaderPhone || cleanLeaderPhone.length < 10) {
      errs.leaderPhone = 'Valid 10-digit team leader phone number is required.';
    }

    if (!purpose.trim()) {
      errs.purpose = 'Purpose of visit is required.';
    }

    if (!hostName.trim()) {
      errs.hostName = 'Host person or department to meet is required.';
    }

    if (!expectedDate) {
      errs.expectedDate = 'Expected visit date is required.';
    }

    // Member Roster & Duplicate Phone Validation
    const seenPhones = new Set<string>();

    members.forEach((m, idx) => {
      const nameKey = `member_name_${m.tempId}`;
      const phoneKey = `member_phone_${m.tempId}`;

      if (!m.fullName.trim()) {
        errs[nameKey] = `Member #${idx + 1} full name is required.`;
      }

      const cleanPhone = m.phone.replace(/\D/g, '');
      if (!cleanPhone || cleanPhone.length < 10) {
        errs[phoneKey] = `Member #${idx + 1} requires a valid 10-digit mobile number.`;
      } else {
        // Check for duplicate phone number within the group
        if (seenPhones.has(cleanPhone)) {
          errs[phoneKey] = `Duplicate phone number: Each member must register an individual mobile number.`;
        } else {
          seenPhones.add(cleanPhone);
        }
      }
    });

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // Create Group and advance to Face Scanning
  const handleProceedToScanning = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    // Generate unique Group ID
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const groupId = `CPG-2026-GRP-${randomSuffix}`;
    const memberIds: string[] = [];

    // Create separate Visitor records for each member
    members.forEach((m, idx) => {
      const visitorSuffix = Math.floor(100 + Math.random() * 900);
      const visitorId = m.isLeader
        ? `CPV-2026-LDR-${visitorSuffix}`
        : `CPV-2026-MBR-${visitorSuffix}`;

      memberIds.push(visitorId);

      const visitor: Visitor = {
        visitorId,
        fullName: m.fullName.trim(),
        phone: m.phone.trim(),
        companyName: companyName.trim(),
        purpose: purpose.trim(),
        hostName: hostName.trim(),
        hostDepartment,
        groupId,
        isLeader: Boolean(m.isLeader),
        faceVerificationStatus: 'pending',
        otpVerificationStatus: 'pending',
        gpsPermissionStatus: 'pending',
        consentGiven: true,
        createdAt: new Date().toISOString(),
        individualAccessToken: `token-${visitorId.toLowerCase()}-${Date.now().toString(36)}`,
        checkoutQrToken: generateOpaqueCheckoutToken(),
      };

      StorageService.saveVisitor(visitor);
    });

    // Create Group record
    const group: VisitorGroup = {
      groupId,
      companyName: companyName.trim(),
      leaderName: leaderName.trim(),
      leaderPhone: leaderPhone.trim(),
      purpose: purpose.trim(),
      hostName: hostName.trim(),
      hostDepartment,
      expectedCount: members.length,
      createdAt: new Date().toISOString(),
      groupStatus: 'scanning',
      memberIds,
    };

    StorageService.saveGroup(group);

    // Update central context
    updateGroup({
      groupId,
      organizationName: companyName.trim(),
      leaderName: leaderName.trim(),
      leaderPhone: leaderPhone.trim(),
      purpose: purpose.trim(),
      hostName: hostName.trim(),
      hostDepartment,
      expectedCount: members.length,
    });

    // Advance to Step 4: Live Face Scanning
    onProceedToFaceScan(groupId);
  };

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6">
      {/* Top Breadcrumb */}
      <div className="flex items-center justify-between mb-6">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          onClick={onBack}
        >
          Back to Welcome
        </Button>
        <Badge variant="primary" size="sm">
          Option 02 &bull; Group Registration
        </Badge>
      </div>

      <Card variant="raised" padding="lg">
        {/* Header */}
        <div className="flex items-center space-x-3 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-[#17243A]">Group Registration — Team Leader</h2>
            <p className="text-xs text-[#667085]">
              The team leader provides group information and captures arrival photos sequentially.
            </p>
          </div>
        </div>

        {/* Feature Notice Banner */}
        <div className="bg-[#EFF6FF]/85 border border-[#DBEAFE] rounded-2xl p-4 mb-6 flex items-start space-x-3 text-xs text-[#17243A]">
          <Smartphone className="w-5 h-5 text-[#1769D2] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-[#17243A]">Single-Phone Team Leader Scanning Flow</p>
            <p className="text-[#667085] leading-relaxed mt-0.5">
              1. Enter group details &amp; member names &bull; 2. Capture each member&apos;s snapshot sequentially &bull; 3. Review and submit for gate verification.
            </p>
          </div>
        </div>

        <form onSubmit={handleProceedToScanning} className="space-y-6">
          {/* Section 1: Group & Leader Details */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider border-b border-slate-100 pb-2">
              1. Group & Team Leader Information
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Input
                  label="Organization / Company Name"
                  required
                  placeholder="e.g. Apex Robotics Research Lab"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  error={errors.companyName}
                  leftIcon={<Building2 className="w-4 h-4" />}
                />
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Input
                  label="Team Leader Full Name"
                  required
                  placeholder="e.g. Dr. Sarah Jenkins"
                  value={leaderName}
                  onChange={(e) => handleLeaderNameChange(e.target.value)}
                  error={errors.leaderName}
                  leftIcon={<User className="w-4 h-4" />}
                />
              </div>

              <div>
                <Input
                  label="Team Leader Mobile Number"
                  required
                  placeholder="+91 98451 22340"
                  value={leaderPhone}
                  onChange={(e) => handleLeaderPhoneChange(e.target.value)}
                  error={errors.leaderPhone}
                  leftIcon={<Phone className="w-4 h-4" />}
                  helperText="Primary contact for security communication."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Input
                  label="Purpose of Visit"
                  required
                  placeholder="e.g. Technical Seminar & Lab Tour"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  error={errors.purpose}
                />
              </div>

              <div>
                <Input
                  label="Host / Department to Meet"
                  required
                  placeholder="e.g. Prof. K. Ramanathan (Dept. of CSE)"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  error={errors.hostName}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Member Roster */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center space-x-2">
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  2. Member Roster
                </h3>
                <Badge variant="primary" size="sm">
                  {members.length} {members.length === 1 ? 'Member' : 'Members'}
                </Badge>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={handleAddMember}
              >
                Add Member
              </Button>
            </div>

            <p className="text-xs text-slate-500">
              List every member in your group. Member #1 is designated as the Team Leader. Each member must have an individual mobile number.
            </p>

            <div className="space-y-3">
              {members.map((member, idx) => {
                const nameError = errors[`member_name_${member.tempId}`];
                const phoneError = errors[`member_phone_${member.tempId}`];

                return (
                  <div
                    key={member.tempId}
                    className={`p-4 rounded-2xl border transition-all ${
                      member.isLeader
                        ? 'bg-[#EAF3FF]/65 border-[#DBEAFE] backdrop-blur-md'
                        : 'glass-surface-inner'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center space-x-2">
                        <span className="w-6 h-6 rounded-full bg-[#1769D2] text-white flex items-center justify-center text-xs font-bold">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-[#17243A]">
                          {member.isLeader ? 'Team Leader (Scanner Operator)' : `Member #${idx + 1}`}
                        </span>
                      </div>

                      {!member.isLeader && members.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.tempId)}
                          aria-label={`Remove Member ${idx + 1}`}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <input
                          type="text"
                          required
                          placeholder="Member Full Legal Name"
                          value={member.fullName}
                          onChange={(e) =>
                            handleMemberChange(member.tempId, 'fullName', e.target.value)
                          }
                          className={`w-full px-3.5 py-2 glass-input text-xs text-[#17243A] ${
                            nameError
                              ? '!border-[#DC4545] focus:ring-[#DC4545]/15'
                              : ''
                          }`}
                        />
                        {nameError && (
                          <p className="text-[11px] text-[#DC4545] font-medium mt-1">
                            {nameError}
                          </p>
                        )}
                      </div>

                      <div>
                        <input
                          type="tel"
                          required
                          placeholder="Mobile Number (e.g. +91 98765 43210)"
                          value={member.phone}
                          onChange={(e) =>
                            handleMemberChange(member.tempId, 'phone', e.target.value)
                          }
                          className={`w-full px-3.5 py-2 glass-input text-xs text-[#17243A] ${
                            phoneError
                              ? '!border-[#DC4545] focus:ring-[#DC4545]/15'
                              : ''
                          }`}
                        />
                        {phoneError && (
                          <p className="text-[11px] text-rose-600 font-medium mt-1">
                            {phoneError}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Form Actions */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <Button variant="outline" size="md" onClick={onBack}>
              Cancel
            </Button>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              rightIcon={<ArrowRight className="w-4 h-4" />}
            >
              Proceed to Member Face Scanning ({members.length})
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};
