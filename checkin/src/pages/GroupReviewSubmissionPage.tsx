import React, { useState, useEffect } from 'react';
import {
  Users,
  Shield,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Edit2,
  Trash2,
  Send,
  Building,
  User,
  ExternalLink,
  QrCode
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { QRCodeSVG } from 'qrcode.react';
import { Button, Card, Badge, Alert, Modal, Input } from '../components/ui';
import { StorageService } from '../services/storage';
import { SupabaseDataService } from '../services/supabaseDataService';
import { SmsService } from '../services/smsService';
import { generateOpaqueCheckoutToken } from '../utils/qrUrlService';
import { Visitor, VisitorGroup, VisitRecord } from '../types';

interface GroupReviewSubmissionPageProps {
  groupId: string;
  onBack: () => void;
  onRescanMemberFace: (groupId: string, memberVisitorId: string) => void;
  onSubmitSuccess: () => void;
}

export const GroupReviewSubmissionPage: React.FC<GroupReviewSubmissionPageProps> = ({
  groupId,
  onBack,
  onRescanMemberFace,
  onSubmitSuccess,
}) => {
  const [group, setGroup] = useState<VisitorGroup | null>(null);
  const [members, setMembers] = useState<Visitor[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>('');

  // Edit modal state
  const [editingMember, setEditingMember] = useState<Visitor | null>(null);
  const [editName, setEditName] = useState<string>('');
  const [editPhone, setEditPhone] = useState<string>('');
  const [editError, setEditError] = useState<string>('');

  useEffect(() => {
    const loadedGroup = StorageService.getGroupById(groupId);
    if (loadedGroup) {
      setGroup(loadedGroup);
      const allVisitors = StorageService.getVisitors();
      const groupVisitors = allVisitors.filter((v) => loadedGroup.memberIds.includes(v.visitorId));
      setMembers(groupVisitors);
      if (loadedGroup.groupStatus === 'submitted' || loadedGroup.groupStatus === 'active_on_campus') {
        setIsSubmitted(true);
      }
    }
  }, [groupId]);

  if (!group) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center text-slate-600">
        <p>Loading group review...</p>
      </div>
    );
  }

  const handleOpenEdit = (m: Visitor) => {
    setEditingMember(m);
    setEditName(m.fullName);
    setEditPhone(m.phone);
    setEditError('');
  };

  const handleSaveEdit = () => {
    if (!editingMember) return;

    if (!editName.trim() || editName.trim().length < 3) {
      setEditError('Member full name is required (min 3 characters).');
      return;
    }

    const cleanPhone = editPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 10) {
      setEditError('Valid 10-digit phone number is required.');
      return;
    }

    // Check for duplicate phone against other members
    const isDuplicate = members.some(
      (m) => m.visitorId !== editingMember.visitorId && m.phone.replace(/\D/g, '') === cleanPhone
    );
    if (isDuplicate) {
      setEditError('This phone number is already registered for another member.');
      return;
    }

    const updated = StorageService.updateVisitor(editingMember.visitorId, {
      fullName: editName.trim(),
      phone: editPhone.trim(),
    });

    if (updated) {
      setMembers((prev) =>
        prev.map((m) => (m.visitorId === editingMember.visitorId ? updated : m))
      );
      setEditingMember(null);
    }
  };

  const handleRemoveMember = (visitorId: string) => {
    if (members.length <= 1) {
      alert('A group must have at least one team leader.');
      return;
    }
    if (confirm('Are you sure you want to remove this member from the group?')) {
      StorageService.deleteVisitor(visitorId);
      const updatedMemberIds = group.memberIds.filter((id) => id !== visitorId);
      StorageService.updateGroup(group.groupId, {
        memberIds: updatedMemberIds,
        expectedCount: updatedMemberIds.length,
      });

      setMembers((prev) => prev.filter((m) => m.visitorId !== visitorId));
    }
  };

  const handleSubmitGroup = async () => {
    if (isSubmitting || !group) return;
    setIsSubmitting(true);
    setSubmitError('');

    try {
      const existingRecords = StorageService.getVisitRecords();
      const preparedMembers: Visitor[] = members.map((m) => ({
        ...m,
        checkoutQrToken: m.checkoutQrToken || generateOpaqueCheckoutToken(),
      }));

      const preparedVisits: VisitRecord[] = preparedMembers.map((m) => {
        const existing = existingRecords.find((r) => r.visitorId === m.visitorId && r.groupId === group.groupId);
        return (
          existing || {
            visitId: `VISIT-${m.visitorId.replace('CPV-', '')}-${Date.now().toString(36).slice(-3).toUpperCase()}`,
            visitorId: m.visitorId,
            groupId: group.groupId,
            gateId: 'gate-01',
            gateName: 'North Main Gate',
            entryStatus: 'registered',
            exitStatus: 'not_entered',
            status: 'PENDING',
            purpose: group.purpose,
            hostName: group.hostName,
            hostDepartment: group.hostDepartment,
            createdAt: new Date().toISOString(),
          }
        );
      });

      const submittedGroup: VisitorGroup = {
        ...group,
        groupStatus: 'submitted',
      };

      const registered = await SupabaseDataService.registerGroupWithBackend({
        group: submittedGroup,
        members: preparedMembers,
        visitRecords: preparedVisits,
      });

      setGroup(registered.group);
      setMembers(registered.members);

      // Fire celebratory confetti
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
        });
      } catch {
        // ignore in non-browser envs
      }

      setIsSubmitted(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setSubmitError(err?.message || 'Failed to submit group registration.');
    } finally {
      setIsSubmitting(false);
    }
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
          Back to Verification
        </Button>

        <Badge variant="primary" size="sm">
          Step 5 &bull; Group Review & Submission
        </Badge>
      </div>

      {/* Main Review Card */}
      <Card variant="raised" padding="lg" className="mb-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
          <div>
            <div className="flex items-center space-x-2">
              <Badge variant="primary" size="sm" className="font-mono">
                {group.groupId}
              </Badge>
              <span className="text-xs font-bold text-slate-400">&bull;</span>
              <span className="text-xs font-bold text-slate-600">{group.companyName}</span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-1">Group Registration Review</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Team Leader: <strong className="text-slate-800">{group.leaderName}</strong> ({group.leaderPhone}) &bull; Total Members: <strong>{members.length}</strong>
            </p>
          </div>

          <div className="text-right">
            <span className="text-xs text-slate-500 block">Host & Purpose:</span>
            <span className="text-xs font-bold text-slate-900">{group.hostName}</span>
            <p className="text-[11px] text-slate-400">{group.purpose}</p>
          </div>
        </div>

        {/* Members Table / List */}
        <div className="py-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              Group Roster ({members.length} Members)
            </h2>
            <span className="text-xs text-slate-400">Review photos & details</span>
          </div>

          <div className="space-y-3">
            {members.map((member, idx) => {
              const faceOk =
                member.faceVerificationStatus === 'verified' ||
                member.faceVerificationStatus === 'manual_override';

              return (
                <div
                  key={member.visitorId}
                  className="p-4 rounded-2xl glass-surface-inner flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-center space-x-3.5">
                    {member.faceImagePath ? (
                      <img
                        src={member.faceImagePath}
                        alt={member.fullName}
                        className="w-12 h-12 rounded-xl object-cover border border-slate-300 shadow-xs"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-slate-200 flex items-center justify-center font-bold text-slate-600 text-xs">
                        {idx + 1}
                      </div>
                    )}

                    <div>
                      <div className="flex items-center space-x-2">
                        <h4 className="font-bold text-sm text-slate-900">{member.fullName}</h4>
                        {member.isLeader && (
                          <Badge variant="primary" size="sm">
                            Team Leader
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        ID: <span className="font-semibold text-slate-700">{member.visitorId}</span> &bull; {member.phone}
                      </p>
                    </div>
                  </div>

                  {/* Status Pills */}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant={faceOk ? 'success' : 'warning'} size="sm" dot={faceOk}>
                      {faceOk ? 'Photo Captured' : 'Photo Pending'}
                    </Badge>
                  </div>

                  {/* Action buttons */}
                  {!isSubmitted && (
                    <div className="flex items-center space-x-1 self-end md:self-center">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(member)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition-colors"
                        title="Edit Details"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRescanMemberFace(group.groupId, member.visitorId)}
                        className="p-1.5 rounded-lg text-blue-600 hover:text-blue-800 hover:bg-blue-50 transition-colors"
                        title="Rescan Photo"
                      >
                        <Camera className="w-4 h-4" />
                      </button>
                      {!member.isLeader && (
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.visitorId)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          title="Remove Member"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Security Physical Check Notice */}
        <Alert variant="warning" className="mb-6">
          Submitting registration <strong>does not mark members as inside the campus</strong>. Upon arrival at the physical security gate, each member will be visually verified and authorized individually by security officers on the <strong>Security Dashboard</strong>.
        </Alert>

        {submitError && (
          <Alert variant="danger" className="mb-6">
            {submitError}
          </Alert>
        )}

        {/* Submission Action */}
        {!isSubmitted ? (
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            isLoading={isSubmitting}
            rightIcon={<Send className="w-4 h-4" />}
            onClick={handleSubmitGroup}
          >
            Submit Group Registration ({members.length} Members)
          </Button>
        ) : (
          <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-emerald-950">Group Registration Submitted!</h3>
              <p className="text-xs text-emerald-800 max-w-md mx-auto mt-1">
                Group ID <strong className="font-mono">{group.groupId}</strong> and all {members.length} member visitor records have been queued for the North Main Gate Security checkpoint.
              </p>
            </div>

            <div className="flex items-center justify-center pt-2">
              <Button
                variant="primary"
                size="md"
                rightIcon={<ExternalLink className="w-4 h-4" />}
                onClick={onSubmitSuccess}
              >
                Go to Security Dashboard
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Edit Member Modal */}
      {editingMember && (
        <Modal
          isOpen={Boolean(editingMember)}
          onClose={() => setEditingMember(null)}
          title={`Edit Member: ${editingMember.fullName}`}
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setEditingMember(null)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={handleSaveEdit}>
                Save Changes
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Input
              label="Full Legal Name"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <Input
              label="Mobile Number"
              required
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              helperText="Must be unique within this group."
            />
            {editError && <Alert variant="danger">{editError}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
};
