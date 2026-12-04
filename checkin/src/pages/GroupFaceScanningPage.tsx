import React, { useState, useEffect } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  UserCheck,
  Smartphone,
  Users,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  FileCheck
} from 'lucide-react';
import { FaceScanner } from '../components/FaceScanner';
import { Button, Card, Badge, Alert } from '../components/ui';
import { StorageService } from '../services/storage';
import { Visitor, VisitorGroup } from '../types';

interface GroupFaceScanningPageProps {
  groupId: string;
  onBack: () => void;
  onProceedToOtpVerification: (groupId: string) => void;
}

export const GroupFaceScanningPage: React.FC<GroupFaceScanningPageProps> = ({
  groupId,
  onBack,
  onProceedToOtpVerification,
}) => {
  const [group, setGroup] = useState<VisitorGroup | null>(null);
  const [members, setMembers] = useState<Visitor[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [faceHashes, setFaceHashes] = useState<Record<string, string>>({}); // visitorId -> hash

  // Load group and member records
  useEffect(() => {
    const loadedGroup = StorageService.getGroupById(groupId);
    if (loadedGroup) {
      setGroup(loadedGroup);
      const allVisitors = StorageService.getVisitors();
      const groupVisitors = allVisitors.filter((v) => loadedGroup.memberIds.includes(v.visitorId));
      setMembers(groupVisitors);

      // Find first unscanned member if any
      const unscannedIdx = groupVisitors.findIndex((m) => m.faceVerificationStatus !== 'verified');
      if (unscannedIdx !== -1) {
        setCurrentIndex(unscannedIdx);
      }
    }
  }, [groupId]);

  if (!group || members.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center text-slate-600">
        <p>Loading group records...</p>
      </div>
    );
  }

  const currentMember = members[currentIndex];
  const allMembersScanned = members.every(
    (m) => m.faceVerificationStatus === 'verified' || m.faceVerificationStatus === 'manual_override'
  );

  const scannedCount = members.filter(
    (m) => m.faceVerificationStatus === 'verified' || m.faceVerificationStatus === 'manual_override'
  ).length;

  const handleScanSuccess = (dataUrl: string, hash: string, confidence: number) => {
    if (!currentMember) return;

    // Update in local state & storage
    const updated = StorageService.updateVisitor(currentMember.visitorId, {
      faceImagePath: dataUrl,
      faceVerificationStatus: 'verified',
      faceConfidence: confidence,
      faceScanTimestamp: new Date().toISOString(),
    });

    if (updated) {
      setMembers((prev) =>
        prev.map((m) => (m.visitorId === currentMember.visitorId ? updated : m))
      );
      setFaceHashes((prev) => ({
        ...prev,
        [currentMember.visitorId]: hash,
      }));
    }
  };

  const handleManualOverride = () => {
    if (!currentMember) return;
    const updated = StorageService.updateVisitor(currentMember.visitorId, {
      faceVerificationStatus: 'manual_override',
      faceConfidence: 1.0,
      faceScanTimestamp: new Date().toISOString(),
    });

    if (updated) {
      setMembers((prev) =>
        prev.map((m) => (m.visitorId === currentMember.visitorId ? updated : m))
      );
    }
  };

  const handleNextMember = () => {
    if (currentIndex < members.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    }
  };

  const handleSelectMemberToScan = (idx: number) => {
    setCurrentIndex(idx);
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6">
      {/* Top Breadcrumb & Status */}
      <div className="flex items-center justify-between mb-6">
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          onClick={onBack}
        >
          Back to Group Setup
        </Button>

        <div className="flex items-center space-x-2">
          <Badge variant="primary" size="sm" className="font-mono">
            {group.groupId}
          </Badge>
          <Badge variant="info" size="sm">
            Step 2 &bull; Leader Face Scanning
          </Badge>
        </div>
      </div>

      {/* Header Info */}
      <Card variant="raised" padding="md" className="mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-[#1769D2] text-white flex items-center justify-center shadow-[0_6px_16px_rgba(23,105,210,0.22)]">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-xl font-bold text-[#17243A]">Leader Camera Face Scanning</h1>
                <Badge variant="primary" size="sm">
                  Single-Device Flow
                </Badge>
              </div>
              <p className="text-xs text-[#667085] mt-0.5">
                Team Leader (<span className="font-semibold text-[#17243A]">{group.leaderName}</span>) operates this camera for all {members.length} group members.
              </p>
            </div>
          </div>

          {/* Scanned Count Progress */}
          <div className="bg-[#F5F8FC] px-4 py-2.5 rounded-2xl border border-[#E5EAF2] flex items-center space-x-3 text-xs">
            <div className="text-right">
              <span className="font-bold text-[#17243A]">
                {scannedCount} of {members.length}
              </span>
              <p className="text-[10px] text-[#667085]">Members Scanned</p>
            </div>
            <div className="w-10 h-10 rounded-full border-2 border-[#1769D2] flex items-center justify-center font-bold text-[#1769D2] text-xs">
              {Math.round((scannedCount / members.length) * 100)}%
            </div>
          </div>
        </div>

        {/* Instructions banner */}
        <div className="mt-4 pt-4 border-t border-[#E5EAF2] text-xs text-[#667085] flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-[#1769D2] shrink-0" />
          <span>
            <strong className="text-[#17243A]">Instructions:</strong> Have Member #{currentIndex + 1} ({currentMember?.fullName}) stand in front of your smartphone camera. Ensure only one person is framed.
          </span>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Camera Scanning Area (col 2) */}
        <div className="lg:col-span-2 space-y-4">
          {currentMember && (
            <FaceScanner
              key={currentMember.visitorId}
              memberName={currentMember.fullName}
              visitorId={currentMember.visitorId}
              isLeader={currentMember.isLeader}
              existingFacesHashes={faceHashes}
              onScanSuccess={handleScanSuccess}
              onManualOverride={handleManualOverride}
            />
          )}

          {/* Stepper controls */}
          <Card variant="default" padding="sm">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                {currentMember?.faceVerificationStatus === 'verified' ? (
                  <span className="inline-flex items-center text-emerald-600 font-semibold">
                    <CheckCircle2 className="w-4 h-4 mr-1.5" />
                    {currentMember.fullName} photo registered successfully.
                  </span>
                ) : (
                  <span className="text-amber-600 font-medium">
                    Awaiting photo capture for Member #{currentIndex + 1}
                  </span>
                )}
              </div>

              <div className="flex items-center space-x-2 w-full sm:w-auto">
                {currentIndex < members.length - 1 ? (
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full sm:w-auto"
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                    onClick={handleNextMember}
                  >
                    Next Member (#{currentIndex + 2})
                  </Button>
                ) : (
                  <Button
                    variant={allMembersScanned ? 'success' : 'secondary'}
                    size="md"
                    className="w-full sm:w-auto"
                    disabled={!allMembersScanned}
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                    onClick={() => onProceedToOtpVerification(groupId)}
                  >
                    All Captured &bull; Proceed to Verification
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>

        {/* Scanned Member Queue & Status List (col 1) */}
        <div className="lg:col-span-1 space-y-4">
          <Card variant="raised" padding="md">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-sm text-slate-900">
                Group Roster ({members.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-400">Click to switch</span>
            </div>

            <div className="space-y-2.5">
              {members.map((member, idx) => {
                const isSelected = idx === currentIndex;
                const isScanned =
                  member.faceVerificationStatus === 'verified' ||
                  member.faceVerificationStatus === 'manual_override';

                return (
                  <div
                    key={member.visitorId}
                    onClick={() => handleSelectMemberToScan(idx)}
                    className={`p-3 rounded-2xl border cursor-pointer transition-all duration-200 flex items-center justify-between ${
                      isSelected
                        ? 'border-[#1769D2] bg-[#EAF3FF]/80 shadow-xs'
                        : 'glass-surface-inner hover:border-[#60A5FA]/70'
                    }`}
                  >
                    <div className="flex items-center space-x-3">
                      {member.faceImagePath ? (
                        <img
                          src={member.faceImagePath}
                          alt={member.fullName}
                          className="w-10 h-10 rounded-xl object-cover border border-slate-300"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-slate-200 flex items-center justify-center font-bold text-slate-600 text-xs">
                          {idx + 1}
                        </div>
                      )}

                      <div>
                        <div className="flex items-center space-x-1.5">
                          <h4 className="font-bold text-xs text-slate-900">{member.fullName}</h4>
                          {member.isLeader && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800">
                              Leader
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 font-mono">{member.phone}</p>
                      </div>
                    </div>

                    <div>
                      {isScanned ? (
                        <Badge variant="success" size="sm" dot>
                          Captured
                        </Badge>
                      ) : (
                        <Badge variant="warning" size="sm">
                          Pending
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
