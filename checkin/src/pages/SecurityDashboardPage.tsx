
import React, { useState, useEffect } from 'react';
import {
  Shield,
  Users,
  UserCheck,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  Camera,
  Check,
  X,
  AlertTriangle,
  Building,
  User,
  ArrowRight,
  LogOut,
  XCircle,
  FileText,
  History,
  Smartphone,
  Eye,
  SlidersHorizontal,
  Compass,
  QrCode
} from 'lucide-react';
import { Button, Input, Card, Badge, Alert, Modal } from '../components/ui';
import { StorageService, ComprehensiveSecurityStats } from '../services/storage';
import { SupabaseDataService } from '../services/supabaseDataService';
import { LocationService } from '../services/locationService';
import { CAMPUS_GEOFENCE_CONFIG } from '../config/constants';
import { Visitor, VisitorGroup, VisitRecord, SecurityLog } from '../types';
import { useAuth } from '../context/AuthContext';
import { useNavigate } from 'react-router-dom';

export const SecurityDashboardPage: React.FC = () => {
  const { user: authUser, logout, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState<ComprehensiveSecurityStats>(StorageService.getSecurityStats());
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [groups, setGroups] = useState<VisitorGroup[]>([]);
  const [visitRecords, setVisitRecords] = useState<VisitRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityLog[]>([]);

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'INSIDE' | 'CHECKED_OUT' | 'REJECTED'>('ALL');
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'INDIVIDUAL' | 'GROUP'>('ALL');

  // Inspection Drawer/Modal
  const [selectedVisitor, setSelectedVisitor] = useState<Visitor | null>(null);

  // Rejection Modal
  const [rejectingVisitor, setRejectingVisitor] = useState<Visitor | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('Identity Mismatch');
  const [customRejectionReason, setCustomRejectionReason] = useState<string>('');

  // Tab View (Roster vs Audit Log)
  const [activeTab, setActiveTab] = useState<'roster' | 'audit'>('roster');

  // Feedback Notification Banner
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'danger' | 'info'; text: string } | null>(null);

  const loadData = async () => {
    const [loadedVisitors, loadedGroups, loadedRecords, loadedLogs] = await Promise.all([
      SupabaseDataService.getAllVisitors(),
      SupabaseDataService.getAllGroups(),
      SupabaseDataService.getAllVisitRecords(),
      SupabaseDataService.getAuditLogs(),
    ]);
    setVisitors(loadedVisitors);
    setGroups(loadedGroups);
    setVisitRecords(loadedRecords);
    setAuditLogs(loadedLogs);
    const pendingRequests = loadedRecords.filter((r) => r.status === 'PENDING').length;
    setStats({
      totalRegistered: loadedVisitors.length || loadedRecords.length,
      pendingRequests,
      pendingVerification: pendingRequests,
      approvedWaiting: loadedRecords.filter((r) => r.status === 'APPROVED').length,
      currentlyInside: loadedRecords.filter((r) => r.status === 'INSIDE').length,
      exitedCount: loadedRecords.filter((r) => r.status === 'CHECKED_OUT').length,
      rejectedCount: loadedRecords.filter((r) => r.status === 'REJECTED').length,
      activeGroups: loadedGroups.filter((g) => g.groupStatus === 'active_on_campus' || g.groupStatus === 'submitted' || g.groupStatus === 'APPROVED').length,
    });
  };

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 4000);
    return () => clearInterval(timer);
  }, []);

  const showNotification = (text: string, type: 'success' | 'danger' | 'info' = 'success') => {
    setActionMessage({ text, type });
    setTimeout(() => setActionMessage(null), 4000);
  };

  // Helper to determine visitor's current effective status
  const getVisitorStatus = (visitorId: string): 'PENDING' | 'APPROVED' | 'INSIDE' | 'CHECKED_OUT' | 'REJECTED' => {
    const rec = visitRecords.find((r) => r.visitorId === visitorId);
    if (!rec) return 'PENDING';
    if (rec.status) return rec.status as 'PENDING' | 'APPROVED' | 'INSIDE' | 'CHECKED_OUT' | 'REJECTED';
    if (rec.entryStatus === 'approved_inside') return 'INSIDE';
    if (rec.entryStatus === 'exited') return 'CHECKED_OUT';
    if (rec.entryStatus === 'rejected') return 'REJECTED';
    return 'PENDING';
  };

  // STEP 5: APPROVE ENTRY
  const handleApprove = async (visitor: Visitor) => {
    const guardId = authUser?.userId || 'SEC-GUARD-01';
    const res = await SupabaseDataService.approveVisitorEntry(
      visitor.visitorId,
      guardId,
      'Approved after visual photo inspection at Gate 01.'
    );
    if (res.success) {
      await loadData();
      showNotification(`${visitor.fullName} approved. Click 'Check In' when they cross the turnstile.`, 'success');
      if (selectedVisitor?.visitorId === visitor.visitorId) {
        setSelectedVisitor(null);
      }
    } else {
      showNotification(res.message, 'danger');
    }
  };

  // STEP 6: PHYSICAL CHECK IN
  const handleCheckIn = async (visitor: Visitor) => {
    const guardId = authUser?.userId || 'SEC-GUARD-01';
    const res = await SupabaseDataService.checkInVisitor(visitor.visitorId, guardId);
    if (res.success) {
      await loadData();
      showNotification(`${visitor.fullName} checked in. Active on campus.`, 'success');
      if (selectedVisitor?.visitorId === visitor.visitorId) {
        setSelectedVisitor(null);
      }
    } else {
      showNotification(res.message, 'danger');
    }
  };

  // STEP 5: REJECT ENTRY
  const handleConfirmReject = async () => {
    if (!rejectingVisitor) return;
    const finalReason = rejectionReason === 'Other' ? customRejectionReason.trim() : rejectionReason;
    if (!finalReason) {
      alert('Please specify a rejection reason.');
      return;
    }

    const guardId = authUser?.userId || 'SEC-GUARD-01';
    const res = await SupabaseDataService.rejectVisitorEntry(rejectingVisitor.visitorId, finalReason, guardId);
    if (res.success) {
      await loadData();
      showNotification(`Entry rejected for ${rejectingVisitor.fullName}.`, 'danger');
      setRejectingVisitor(null);
      if (selectedVisitor?.visitorId === rejectingVisitor.visitorId) {
        setSelectedVisitor(null);
      }
    } else {
      showNotification(res.message, 'danger');
    }
  };

  // Manual Departure / Check Out
  const handleRecordExit = async (visitor: Visitor) => {
    const res = await SupabaseDataService.recordVisitorExit(visitor.visitorId);
    if (res.success) {
      await loadData();
      showNotification(`Departure recorded for ${visitor.fullName}.`, 'info');
      if (selectedVisitor?.visitorId === visitor.visitorId) {
        setSelectedVisitor(null);
      }
    } else {
      showNotification(res.message, 'danger');
    }
  };

  // Filter visitors
  const filteredVisitors = visitors.filter((v) => {
    const currentStatus = getVisitorStatus(v.visitorId);

    // Search query
    const q = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !q ||
      v.fullName.toLowerCase().includes(q) ||
      v.visitorId.toLowerCase().includes(q) ||
      v.phone.includes(q) ||
      (v.companyName && v.companyName.toLowerCase().includes(q)) ||
      (v.groupId && v.groupId.toLowerCase().includes(q));

    // Status filter
    const matchesStatus = statusFilter === 'ALL' || currentStatus === statusFilter;

    // Group filter
    const matchesGroup =
      groupFilter === 'ALL' ||
      (groupFilter === 'INDIVIDUAL' && !v.groupId) ||
      (groupFilter === 'GROUP' && Boolean(v.groupId));

    return matchesSearch && matchesStatus && matchesGroup;
  });

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Top Banner / Notification */}
      {actionMessage && (
        <Alert
          variant={actionMessage.type === 'danger' ? 'danger' : actionMessage.type === 'info' ? 'info' : 'success'}
          onDismiss={() => setActionMessage(null)}
          className="animate-fadeIn"
        >
          {actionMessage.text}
        </Alert>
      )}

      {/* Security Station Header (Light Apple Glassmorphism) */}
      <div className="apple-glass-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#1769D2] flex items-center justify-center text-white shadow-[0_6px_18px_rgba(23,105,210,0.22)]">
            <Shield className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h1 className="text-xl font-bold tracking-tight text-[#17243A]">Security Turnstile Console</h1>
              <Badge variant="success" size="sm" dot>
                Duty Gate: {authUser?.assignedGateName || 'Gate 01 (North Entrance)'}
              </Badge>
              {isAdmin && (
                <Badge variant="primary" size="sm">
                  Superuser (Admin)
                </Badge>
              )}
            </div>
            <p className="text-xs text-[#667085] mt-0.5">
              Officer On Duty: <strong className="text-[#17243A]">{authUser?.fullName || 'Officer Rajesh S.'}</strong> &bull; Guard ID: {authUser?.badgeNumber || 'SEC-GUARD-01'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <Button
              variant="secondary"
              size="sm"
              className="rounded-full"
              onClick={() => navigate('/admin')}
            >
              Admin Console
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={loadData}
          >
            Refresh
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="border-rose-900 text-rose-300 hover:bg-rose-950/60"
            leftIcon={<LogOut className="w-3.5 h-3.5" />}
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            Sign Out
          </Button>

          <div className="glass-pill rounded-xl p-1 flex items-center">
            <button
              type="button"
              onClick={() => setActiveTab('roster')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${
                activeTab === 'roster' ? 'bg-[#1769D2] text-white shadow-xs' : 'text-[#667085] hover:text-[#17243A]'
              }`}
            >
              Visitor Roster
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${
                activeTab === 'audit' ? 'bg-[#1769D2] text-white shadow-xs' : 'text-[#667085] hover:text-[#17243A]'
              }`}
            >
              Audit History ({auditLogs.length})
            </button>
          </div>
        </div>
      </div>

      {/* KPI Stats Ribbon (Step 2) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Total Registered */}
        <Card variant="default" padding="sm" className="text-center">
          <span className="text-[10px] uppercase font-bold text-slate-400">Total Registered</span>
          <p className="text-2xl font-black text-slate-900 mt-0.5">{stats.totalRegistered}</p>
        </Card>

        {/* Pending Requests */}
        <Card
          variant={stats.pendingRequests > 0 ? 'raised' : 'default'}
          padding="sm"
          className={`text-center cursor-pointer transition-all ${statusFilter === 'PENDING' ? 'ring-2 ring-amber-500' : ''}`}
          onClick={() => setStatusFilter('PENDING')}
        >
          <span className="text-[10px] uppercase font-bold text-amber-700">Pending Requests</span>
          <p className="text-2xl font-black text-amber-600 mt-0.5 flex items-center justify-center gap-1">
            {stats.pendingRequests > 0 && <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />}
            {stats.pendingRequests}
          </p>
        </Card>

        {/* Approved Waiting */}
        <Card
          variant="default"
          padding="sm"
          className={`text-center cursor-pointer transition-all ${statusFilter === 'APPROVED' ? 'ring-2 ring-blue-500' : ''}`}
          onClick={() => setStatusFilter('APPROVED')}
        >
          <span className="text-[10px] uppercase font-bold text-blue-700">Approved (Ready)</span>
          <p className="text-2xl font-black text-blue-600 mt-0.5">{stats.approvedWaiting}</p>
        </Card>

        {/* Currently Inside (Occupancy) */}
        <Card
          variant="default"
          padding="sm"
          className={`text-center cursor-pointer transition-all bg-emerald-50/50 border-emerald-200 ${
            statusFilter === 'INSIDE' ? 'ring-2 ring-emerald-500' : ''
          }`}
          onClick={() => setStatusFilter('INSIDE')}
        >
          <span className="text-[10px] uppercase font-bold text-emerald-800">Currently Inside</span>
          <p className="text-2xl font-black text-emerald-600 mt-0.5">{stats.currentlyInside}</p>
        </Card>

        {/* Checked Out */}
        <Card
          variant="default"
          padding="sm"
          className={`text-center cursor-pointer transition-all ${statusFilter === 'CHECKED_OUT' ? 'ring-2 ring-slate-500' : ''}`}
          onClick={() => setStatusFilter('CHECKED_OUT')}
        >
          <span className="text-[10px] uppercase font-bold text-slate-500">Checked Out</span>
          <p className="text-2xl font-black text-slate-700 mt-0.5">{stats.exitedCount}</p>
        </Card>

        {/* Rejected */}
        <Card
          variant="default"
          padding="sm"
          className={`text-center cursor-pointer transition-all ${statusFilter === 'REJECTED' ? 'ring-2 ring-rose-500' : ''}`}
          onClick={() => setStatusFilter('REJECTED')}
        >
          <span className="text-[10px] uppercase font-bold text-rose-700">Rejected</span>
          <p className="text-2xl font-black text-rose-600 mt-0.5">{stats.rejectedCount}</p>
        </Card>
      </div>

      {activeTab === 'roster' ? (
        <>
          {/* Search & Filter Toolbar */}
          <Card variant="raised" padding="md">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
              {/* Search Box */}
              <div className="flex-1 max-w-md">
                <Input
                  placeholder="Search by Visitor Name, Phone, or ID..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  leftIcon={<Search className="w-4 h-4 text-slate-400" />}
                />
              </div>

              {/* Status Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'PENDING', 'APPROVED', 'INSIDE', 'CHECKED_OUT', 'REJECTED'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 ${
                      statusFilter === s
                        ? 'bg-[#1769D2] text-white shadow-xs'
                        : 'bg-white/75 text-[#667085] border border-white/85 hover:bg-white hover:text-[#17243A]'
                    }`}
                  >
                    {s === 'ALL' ? 'All Visitors' : s.replace('_', ' ')}
                  </button>
                ))}
              </div>

              {/* Group Type Selector */}
              <div className="flex items-center space-x-1 border-l border-slate-200 pl-4">
                <button
                  type="button"
                  onClick={() => setGroupFilter('ALL')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold ${
                    groupFilter === 'ALL' ? 'text-blue-600 font-bold' : 'text-slate-400'
                  }`}
                >
                  All Types
                </button>
                <button
                  type="button"
                  onClick={() => setGroupFilter('INDIVIDUAL')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold ${
                    groupFilter === 'INDIVIDUAL' ? 'text-blue-600 font-bold' : 'text-slate-400'
                  }`}
                >
                  Individuals
                </button>
                <button
                  type="button"
                  onClick={() => setGroupFilter('GROUP')}
                  className={`px-2.5 py-1 rounded text-xs font-semibold ${
                    groupFilter === 'GROUP' ? 'text-blue-600 font-bold' : 'text-slate-400'
                  }`}
                >
                  Groups
                </button>
              </div>
            </div>
          </Card>

          {/* Visitor Cards Roster (Step 3: Pending & Active Visitor Management) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
              <span>Showing {filteredVisitors.length} visitor record(s)</span>
              <span>Each group member is verified independently</span>
            </div>

            {filteredVisitors.length === 0 ? (
              <Card variant="flat" padding="lg" className="text-center py-12">
                <Users className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="font-bold text-slate-700 text-base">No Visitors Found</h3>
                <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
                  No visitor records matched your search query and status filter.
                </p>
              </Card>
            ) : (
              filteredVisitors.map((visitor) => {
                const effectiveStatus = getVisitorStatus(visitor.visitorId);
                const hasPhoto = Boolean(visitor.faceImagePath);
                const visitRec = visitRecords.find((r) => r.visitorId === visitor.visitorId);
                const gpsCoord = visitor.gpsCoordinates;
                const locTimestamp = visitRec?.lastLocationTimestamp || gpsCoord?.timestamp;
                const isLocStale = LocationService.isLocationStale(locTimestamp);
                const elapsedLocStr = LocationService.formatElapsedDuration(locTimestamp);
                const geofence = visitRec?.geofenceStatus || gpsCoord?.geofenceStatus;
                const accuracy = visitRec?.lastAccuracy ?? gpsCoord?.accuracy;
                const hasGps = visitor.gpsPermissionStatus === 'granted' || Boolean(gpsCoord);
                const hasPossibleExit = Boolean(visitRec?.possibleExitAlert);

                return (
                  <Card
                    key={visitor.visitorId}
                    variant="default"
                    padding="md"
                    className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-slate-300 transition-all ${
                      hasPossibleExit ? 'border-rose-400 bg-rose-50/20' : ''
                    }`}
                  >
                    {/* Visitor Photo & Identification */}
                    <div className="flex items-center space-x-4">
                      {/* Photo Thumbnail */}
                      <div
                        onClick={() => setSelectedVisitor(visitor)}
                        className="relative w-16 h-16 rounded-2xl overflow-hidden bg-slate-100 border-2 border-slate-200 shrink-0 cursor-pointer group"
                        title="Click to inspect photo"
                      >
                        {visitor.faceImagePath ? (
                          <img
                            src={visitor.faceImagePath}
                            alt={visitor.fullName}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400">
                            <User className="w-6 h-6" />
                            <span className="text-[9px] uppercase font-bold text-amber-600">No Photo</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Eye className="w-4 h-4" />
                        </div>
                      </div>

                      {/* Details */}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900">{visitor.fullName}</h3>
                          {visitor.isLeader && (
                            <Badge variant="primary" size="sm">
                              Team Leader
                            </Badge>
                          )}
                          {visitor.groupId && (
                            <Badge variant="default" size="sm" className="font-mono text-[10px]">
                              {visitor.groupId}
                            </Badge>
                          )}
                          {hasPossibleExit && (
                            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white animate-pulse">
                              <AlertTriangle className="w-3 h-3 mr-0.5" />
                              <span>POSSIBLE EXIT ALERT</span>
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-600 font-mono mt-0.5">
                          ID: <span className="font-bold text-slate-800">{visitor.visitorId}</span> &bull; {visitor.phone}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                          <span>Org: <strong>{visitor.companyName || 'Independent'}</strong></span>
                          <span>&bull;</span>
                          <span>Host: <strong>{visitor.hostName}</strong></span>
                          <span>&bull;</span>
                          <span>Purpose: <strong>{visitor.purpose}</strong></span>
                        </div>

                        {/* GPS Location Telemetry Line */}
                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px]">
                          <span className="text-slate-400 font-semibold flex items-center">
                            <MapPin className="w-3 h-3 mr-1 text-slate-400" />
                            GPS:
                          </span>
                          {!hasGps ? (
                            <span className="text-slate-400 italic">Not Shared</span>
                          ) : isLocStale ? (
                            <span className="font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                              LOCATION STALE ({elapsedLocStr})
                            </span>
                          ) : geofence === 'INSIDE_CAMPUS' ? (
                            <span className="font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                              Inside Campus ({elapsedLocStr}{accuracy ? `, ±${accuracy}m` : ''})
                            </span>
                          ) : geofence === 'OUTSIDE_CAMPUS' ? (
                            <span className="font-medium text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                              Outside Campus ({elapsedLocStr}{accuracy ? `, ±${accuracy}m` : ''})
                            </span>
                          ) : (
                            <span className="font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                              Uncertain Boundary ({elapsedLocStr})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Status Pill & Action Buttons */}
                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                      {/* Status Badge */}
                      <div>
                        {effectiveStatus === 'PENDING' && (
                          <Badge variant="warning" size="md" dot>
                            Pending Inspection
                          </Badge>
                        )}
                        {effectiveStatus === 'APPROVED' && (
                          <Badge variant="primary" size="md">
                            Approved &bull; Ready
                          </Badge>
                        )}
                        {effectiveStatus === 'INSIDE' && (
                          <Badge variant="success" size="md" dot>
                            Inside Campus
                          </Badge>
                        )}
                        {effectiveStatus === 'CHECKED_OUT' && (
                          <Badge variant="default" size="md">
                            Checked Out
                          </Badge>
                        )}
                        {effectiveStatus === 'REJECTED' && (
                          <Badge variant="danger" size="md">
                            Entry Rejected
                          </Badge>
                        )}
                      </div>

                      {/* Quick Action Buttons */}
                      <div className="flex items-center space-x-2">
                        {/* 1. Inspect button */}
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<Eye className="w-3.5 h-3.5" />}
                          onClick={() => setSelectedVisitor(visitor)}
                        >
                          Inspect
                        </Button>

                        {/* 2. Actions depending on status */}
                        {effectiveStatus === 'PENDING' && (
                          <>
                            <Button
                              variant="success"
                              size="sm"
                              leftIcon={<Check className="w-3.5 h-3.5" />}
                              onClick={() => handleApprove(visitor)}
                            >
                              Approve
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              leftIcon={<X className="w-3.5 h-3.5" />}
                              onClick={() => setRejectingVisitor(visitor)}
                            >
                              Reject
                            </Button>
                          </>
                        )}

                        {effectiveStatus === 'APPROVED' && (
                          <>
                            <Button
                              variant="primary"
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700"
                              leftIcon={<ArrowRight className="w-3.5 h-3.5" />}
                              onClick={() => handleCheckIn(visitor)}
                            >
                              Check In (Open Gate)
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-rose-600 hover:bg-rose-50"
                              onClick={() => setRejectingVisitor(visitor)}
                            >
                              Reject
                            </Button>
                          </>
                        )}

                        {effectiveStatus === 'INSIDE' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            leftIcon={<LogOut className="w-3.5 h-3.5 text-slate-500" />}
                            onClick={() => handleRecordExit(visitor)}
                          >
                            Check Out
                          </Button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </>
      ) : (
        /* STEP 7: AUDIT HISTORY STREAM */
        <Card variant="raised" padding="lg">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <History className="w-5 h-5 text-blue-600" />
                Security Guard Audit Trail
              </h2>
              <p className="text-xs text-slate-500">
                Immutable chronological log of all approvals, check-ins, rejections, and exits.
              </p>
            </div>
            <Badge variant="primary" size="sm">
              {auditLogs.length} Events Logged
            </Badge>
          </div>

          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No security actions recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {auditLogs.map((log) => {
                const targetVisitor = visitors.find((v) => v.visitorId === log.targetVisitorId);
                const isApproved = log.action === 'GUARD_APPROVED';
                const isRejected = log.action === 'GUARD_REJECTED';
                const isCheckout = log.action === 'VISITOR_CHECKOUT';

                return (
                  <div
                    key={log.logId}
                    className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center space-x-3">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isApproved
                            ? 'bg-emerald-100 text-emerald-700'
                            : isRejected
                            ? 'bg-rose-100 text-rose-700'
                            : isCheckout
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isApproved && <CheckCircle2 className="w-4 h-4" />}
                        {isRejected && <XCircle className="w-4 h-4" />}
                        {isCheckout && <LogOut className="w-4 h-4" />}
                        {!isApproved && !isRejected && !isCheckout && <FileText className="w-4 h-4" />}
                      </div>

                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="font-bold text-slate-900 font-mono text-[11px] uppercase">
                            {log.action.replace('_', ' ')}
                          </span>
                          <span className="text-slate-400">&bull;</span>
                          <span className="font-semibold text-slate-800">
                            {targetVisitor ? targetVisitor.fullName : log.targetVisitorId}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {typeof log.details === 'string'
                            ? log.details
                            : JSON.stringify(log.details)}
                        </p>
                      </div>
                    </div>

                    <div className="text-right text-[11px] text-slate-400 shrink-0">
                      <span>{new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                      <p className="text-[10px] text-slate-400 font-mono">By: {log.actorId}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* STEP 4: VISUAL PHOTO INSPECTION DRAWER/MODAL */}
      {selectedVisitor && (
        <Modal
          isOpen={Boolean(selectedVisitor)}
          onClose={() => setSelectedVisitor(null)}
          title={`Visual Inspection: ${selectedVisitor.fullName}`}
          description={`Visitor ID: ${selectedVisitor.visitorId} • Gate 01 Verification`}
          maxWidth="lg"
          footer={
            <div className="flex items-center justify-between w-full">
              <Button variant="outline" size="sm" onClick={() => setSelectedVisitor(null)}>
                Close
              </Button>

              <div className="flex items-center space-x-2">
                {getVisitorStatus(selectedVisitor.visitorId) === 'PENDING' && (
                  <>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => {
                        setRejectingVisitor(selectedVisitor);
                        setSelectedVisitor(null);
                      }}
                    >
                      Reject Entry
                    </Button>
                    <Button
                      variant="success"
                      size="sm"
                      onClick={() => handleApprove(selectedVisitor)}
                    >
                      Approve Entry
                    </Button>
                  </>
                )}

                {getVisitorStatus(selectedVisitor.visitorId) === 'APPROVED' && (
                  <Button
                    variant="primary"
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700"
                    onClick={() => handleCheckIn(selectedVisitor)}
                  >
                    Check In (Open Gate)
                  </Button>
                )}

                {getVisitorStatus(selectedVisitor.visitorId) === 'INSIDE' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleRecordExit(selectedVisitor)}
                  >
                    Record Exit
                  </Button>
                )}
              </div>
            </div>
          }
        >
          <div className="space-y-5">
            {/* Visual Photo Comparison */}
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 p-4 rounded-2xl glass-surface-inner">
              <div className="relative w-36 h-36 rounded-2xl overflow-hidden border-2 border-white/90 shadow-sm shrink-0 bg-[#F5F8FC] flex items-center justify-center">
                {selectedVisitor.faceImagePath ? (
                  <img
                    src={selectedVisitor.faceImagePath}
                    alt={selectedVisitor.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-2 text-[#98A2B3]">
                    <User className="w-10 h-10 mx-auto mb-1" />
                    <span className="text-[10px] font-bold text-amber-600 block">No Photo Captured</span>
                    <span className="text-[9px] text-[#667085]">Require Physical Photo ID</span>
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-2 text-center sm:text-left text-xs">
                <div>
                  <h3 className="text-lg font-bold text-[#17243A]">{selectedVisitor.fullName}</h3>
                  <p className="font-mono text-[#667085] font-semibold">{selectedVisitor.phone}</p>
                  <p className="text-[#667085]">{selectedVisitor.companyName || 'Independent Visitor'}</p>
                </div>

                <div className="pt-2 border-t border-white/80 space-y-1">
                  <p>
                    <span className="text-[#98A2B3] font-semibold uppercase text-[10px]">Host:</span>{' '}
                    <strong className="text-[#17243A]">{selectedVisitor.hostName}</strong>
                  </p>
                  <p>
                    <span className="text-[#98A2B3] font-semibold uppercase text-[10px]">Purpose:</span>{' '}
                    <strong className="text-[#17243A]">{selectedVisitor.purpose}</strong>
                  </p>
                  {selectedVisitor.visitorCount && selectedVisitor.visitorCount > 1 && (
                    <p>
                      <span className="text-[#98A2B3] font-semibold uppercase text-[10px]">Total Visitors:</span>{' '}
                      <strong className="text-[#1769D2]">
                        {selectedVisitor.visitorCount} Visitors
                        {selectedVisitor.additionalVisitors?.length
                          ? ` (${selectedVisitor.additionalVisitors.map((c) => c.fullName).join(', ')})`
                          : ''}
                      </strong>
                    </p>
                  )}
                  {selectedVisitor.groupId && (
                    <p>
                      <span className="text-[#98A2B3] font-semibold uppercase text-[10px]">Group ID:</span>{' '}
                      <strong className="font-mono text-[#1769D2]">{selectedVisitor.groupId}</strong>
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Verification Status Matrix (Required by Step 4) */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Verification Credentials Check
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* 1. Photo Capture */}
                <div className="p-3 rounded-xl glass-surface-inner text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-[#17243A]">Photo Capture</span>
                    <Camera className="w-3.5 h-3.5 text-[#1769D2]" />
                  </div>
                  <Badge
                    variant={selectedVisitor.faceImagePath ? 'success' : 'warning'}
                    size="sm"
                    dot={Boolean(selectedVisitor.faceImagePath)}
                  >
                    {selectedVisitor.faceImagePath ? 'Photo Captured' : 'Manual ID Check'}
                  </Badge>
                  <p className="text-[10px] text-[#667085] mt-1">Human visual comparison</p>
                </div>

                {/* 2. OTP Phone */}
                <div className="p-3 rounded-xl glass-surface-inner text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-[#17243A]">Phone OTP</span>
                    <Smartphone className="w-3.5 h-3.5 text-[#1769D2]" />
                  </div>
                  <Badge
                    variant={selectedVisitor.otpVerificationStatus === 'verified' ? 'success' : 'default'}
                    size="sm"
                  >
                    {selectedVisitor.otpVerificationStatus === 'verified' ? 'Verified (Demo)' : 'Pending SMS'}
                  </Badge>
                  <p className="text-[10px] text-[#667085] mt-1">Simulated test code</p>
                </div>

                {/* 3. GPS Location */}
                <div className="p-3 rounded-xl glass-surface-inner text-xs">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold text-[#17243A]">GPS Proximity</span>
                    <MapPin className="w-3.5 h-3.5 text-[#1769D2]" />
                  </div>
                  <Badge
                    variant={selectedVisitor.gpsPermissionStatus === 'granted' ? 'success' : 'default'}
                    size="sm"
                  >
                    {selectedVisitor.gpsPermissionStatus === 'granted' ? 'Granted & Active' : 'Not Granted'}
                  </Badge>
                  <p className="text-[10px] text-[#667085] mt-1">Perimeter geofence check</p>
                </div>
              </div>
            </div>

            {/* Live GPS Geofence Telemetry Box */}
            {(() => {
              const selRec = visitRecords.find((r) => r.visitorId === selectedVisitor.visitorId);
              const selGps = selectedVisitor.gpsCoordinates;
              const selTimestamp = selRec?.lastLocationTimestamp || selGps?.timestamp;
              const isStale = LocationService.isLocationStale(selTimestamp);
              const elapsedStr = LocationService.formatElapsedDuration(selTimestamp);
              const status = selRec?.geofenceStatus || selGps?.geofenceStatus;
              const hasAlert = Boolean(selRec?.possibleExitAlert);

              return (
                <div className="p-4 rounded-2xl glass-surface-inner space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="font-bold text-xs text-[#17243A] flex items-center space-x-1.5">
                      <Compass className="w-4 h-4 text-[#1769D2]" />
                      <span>Live Geofence Telemetry</span>
                    </h5>
                    <span className="text-[10px] font-mono text-[#667085]">
                      Visit ID: {selRec?.visitId || 'No Record'}
                    </span>
                  </div>

                  {hasAlert && (
                    <Alert variant="danger">
                      <div className="flex items-start space-x-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block">POSSIBLE EXIT ALERT ACTIVE</strong>
                          <span className="text-[11px] leading-tight block mt-0.5">
                            Visitor recorded {selRec?.consecutiveOutsideCount || 3} consecutive readings outside the {CAMPUS_GEOFENCE_CONFIG.radiusMeters}m campus boundary.
                            <strong> GPS does NOT automatically check out visitors.</strong> Please confirm visitor departure and execute manual checkout if appropriate.
                          </span>
                        </div>
                      </div>
                    </Alert>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2 rounded-xl glass-surface-inner">
                      <span className="text-[10px] text-[#667085] block uppercase font-bold">Geofence Status</span>
                      <span className={`font-bold ${
                        isStale ? 'text-amber-600' :
                        status === 'INSIDE_CAMPUS' ? 'text-emerald-600' :
                        status === 'OUTSIDE_CAMPUS' ? 'text-rose-600' :
                        'text-amber-600'
                      }`}>
                        {isStale ? 'LOCATION STALE' : status || 'NOT_REQUESTED'}
                      </span>
                    </div>

                    <div className="p-2 rounded-xl glass-surface-inner">
                      <span className="text-[10px] text-[#667085] block uppercase font-bold">Center Distance</span>
                      <span className="font-mono font-bold text-[#17243A]">
                        {selRec?.distanceFromCampusMeters ?? selGps?.distanceFromCenterMeters ?? '—'}m
                      </span>
                      <span className="text-[9px] text-[#98A2B3] block">Radius: {CAMPUS_GEOFENCE_CONFIG.radiusMeters}m</span>
                    </div>

                    <div className="p-2 rounded-xl glass-surface-inner">
                      <span className="text-[10px] text-[#667085] block uppercase font-bold">Accuracy</span>
                      <span className="font-mono font-bold text-[#17243A]">
                        {selRec?.lastAccuracy ?? selGps?.accuracy ? `±${selRec?.lastAccuracy ?? selGps?.accuracy}m` : '—'}
                      </span>
                      <span className="text-[9px] text-[#98A2B3] block">Max limit: {CAMPUS_GEOFENCE_CONFIG.maxAcceptableAccuracyMeters}m</span>
                    </div>

                    <div className="p-2 rounded-xl glass-surface-inner">
                      <span className="text-[10px] text-[#667085] block uppercase font-bold">Last Reading</span>
                      <span className="font-medium text-[#17243A] text-[11px] block">
                        {elapsedStr}
                      </span>
                      {isStale && <span className="text-[9px] font-bold text-amber-600">Threshold: 2m</span>}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Compliance & Verification Disclaimer */}
            <Alert variant="info">
              <strong>Human-in-the-Loop Protocol:</strong> Ensure the live visitor standing at the gate matches the face photo displayed above. Automated biometric face recognition is not used.
            </Alert>
          </div>
        </Modal>
      )}

      {/* STEP 5: REJECTION REASON MODAL */}
      {rejectingVisitor && (
        <Modal
          isOpen={Boolean(rejectingVisitor)}
          onClose={() => setRejectingVisitor(null)}
          title={`Reject Entry: ${rejectingVisitor.fullName}`}
          description={`Visitor ID: ${rejectingVisitor.visitorId}`}
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setRejectingVisitor(null)}>
                Cancel
              </Button>
              <Button variant="danger" size="sm" onClick={handleConfirmReject}>
                Confirm Rejection
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Alert variant="danger">
              Rejecting this visitor will deny physical turnstile access. The visitor's record will be preserved for security audit logs.
            </Alert>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 block mb-1.5">
                Rejection Reason <span className="text-rose-500">*</span>
              </label>
              <select
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="w-full min-h-[44px] px-3.5 glass-input text-sm text-[#17243A]"
              >
                <option value="Identity Mismatch">Identity Mismatch / Photo Does Not Match</option>
                <option value="Host Unavailable">Host Unavailable / Meeting Not Confirmed</option>
                <option value="Invalid Identification">Invalid or Expired Physical ID</option>
                <option value="Security Concern">Security Policy Violation / Prohibited Items</option>
                <option value="Other">Other (Specify below)</option>
              </select>
            </div>

            {rejectionReason === 'Other' && (
              <Input
                label="Custom Reason Description"
                placeholder="Enter specific security reason..."
                value={customRejectionReason}
                onChange={(e) => setCustomRejectionReason(e.target.value)}
                required
              />
            )}
          </div>
        </Modal>
      )}

    </div>
  );
};
