import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield,
  Users,
  UserCheck,
  Building2,
  Calendar,
  Clock,
  Download,
  Search,
  Filter,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  LogOut,
  FileText,
  UserPlus,
  Lock,
  ChevronLeft,
  ChevronRight,
  Eye,
  Settings,
  RefreshCw,
  SlidersHorizontal,
  History,
  TrendingUp,
  BarChart3,
  Building,
  KeyRound,
  LogOut as LogOutIcon,
  CheckCircle,
  Database
} from 'lucide-react';
import { Button, Input, Card, Badge, Alert, Modal } from '../components/ui';
import { StorageService } from '../services/storage';
import { FirestoreService } from '../services/firestoreService';
import { isFirebaseConfigured } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { Visitor, VisitorGroup, VisitRecord, SecurityLog, SecurityUser } from '../types';
import { formatTimestamp, formatElapsedTime } from '../utils/formatters';

type AdminTab = 'overview' | 'visitors' | 'history' | 'groups' | 'security' | 'audit' | 'reports';

export const AdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user: authUser, logout } = useAuth();

  // Active Admin Tab
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const isDemo = !isFirebaseConfigured;

  // Core Data
  const [adminStats, setAdminStats] = useState(StorageService.getAdminStats());
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [groups, setGroups] = useState<VisitorGroup[]>([]);
  const [visitRecords, setVisitRecords] = useState<VisitRecord[]>([]);
  const [securityUsers, setSecurityUsers] = useState<SecurityUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityLog[]>([]);

  // Search & Filter state
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [historyFromDate, setHistoryFromDate] = useState<string>('');
  const [historyToDate, setHistoryToDate] = useState<string>('');

  // Selected Visitor Detail Modal
  const [inspectedVisitor, setInspectedVisitor] = useState<Visitor | null>(null);

  // Security Staff Modal state
  const [isAddStaffModalOpen, setIsAddStaffModalOpen] = useState<boolean>(false);
  const [newStaffName, setNewStaffName] = useState<string>('');
  const [newStaffBadge, setNewStaffBadge] = useState<string>('');
  const [newStaffRole, setNewStaffRole] = useState<'SECURITY' | 'ADMIN'>('SECURITY');
  const [newStaffGate, setNewStaffGate] = useState<string>('gate-01');
  const [newStaffShift, setNewStaffShift] = useState<'MORNING' | 'AFTERNOON' | 'NIGHT'>('MORNING');

  // Pagination for Visit History
  const [historyPage, setHistoryPage] = useState<number>(1);
  const rowsPerPage = 10;

  // Notification Banner
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'info' | 'danger' } | null>(null);

  const showNotification = (message: string, type: 'success' | 'info' | 'danger' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const loadAllData = async () => {
    try {
      if (isFirebaseConfigured) {
        const [stats, vList, gList, rList, uList, aList] = await Promise.all([
          FirestoreService.getAdminStats(),
          FirestoreService.getAllVisitors(),
          FirestoreService.getAllGroups(),
          FirestoreService.getAllVisitRecords(),
          FirestoreService.getSecurityUsers(),
          FirestoreService.getAuditLogs(),
        ]);
        setAdminStats(stats);
        setVisitors(vList);
        setGroups(gList);
        setVisitRecords(rList);
        setSecurityUsers(uList);
        setAuditLogs(aList);
      } else {
        setAdminStats(StorageService.getAdminStats());
        setVisitors(StorageService.getVisitors());
        setGroups(StorageService.getGroups());
        setVisitRecords(StorageService.getVisitRecords());
        setSecurityUsers(StorageService.getSecurityUsers());
        setAuditLogs(StorageService.getAuditLogs());
      }
    } catch (e) {
      console.warn('[CampusPass] Cloud sync error, falling back to local storage:', e);
      setAdminStats(StorageService.getAdminStats());
      setVisitors(StorageService.getVisitors());
      setGroups(StorageService.getGroups());
      setVisitRecords(StorageService.getVisitRecords());
      setSecurityUsers(StorageService.getSecurityUsers());
      setAuditLogs(StorageService.getAuditLogs());
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    loadAllData();
    const timer = setInterval(loadAllData, 5000);
    return () => clearInterval(timer);
  }, []);

  // Helper for visitor status
  const getVisitorStatus = (visitorId: string): string => {
    const rec = visitRecords.find((r) => r.visitorId === visitorId);
    if (!rec) return 'PENDING';
    if (rec.status) return rec.status;
    if (rec.entryStatus === 'approved_inside') return 'INSIDE';
    if (rec.entryStatus === 'exited') return 'CHECKED_OUT';
    if (rec.entryStatus === 'rejected') return 'REJECTED';
    return 'PENDING';
  };

  // Add Security Staff
  const handleAddSecurityStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim() || !newStaffBadge.trim()) {
      alert('Please fill out full name and badge number.');
      return;
    }

    const newStaff: SecurityUser = {
      userId: `SEC-${Math.floor(100 + Math.random() * 900)}`,
      badgeNumber: newStaffBadge.trim(),
      fullName: newStaffName.trim(),
      role: newStaffRole,
      assignedGateId: newStaffGate,
      assignedGateName: newStaffGate === 'gate-01' ? 'North Main Gate' : 'South Gate Terminal',
      activeShift: newStaffShift,
      isActive: true,
      lastLoginAt: new Date().toISOString(),
    };

    await FirestoreService.saveSecurityUser(newStaff);
    await loadAllData();
    setIsAddStaffModalOpen(false);
    setNewStaffName('');
    setNewStaffBadge('');
    showNotification(`Security officer ${newStaff.fullName} added successfully.`, 'success');
  };

  // Toggle Security Staff Status
  const handleToggleStaffStatus = async (user: SecurityUser) => {
    await FirestoreService.updateSecurityUser(user.userId, {
      isActive: !user.isActive,
    });
    await loadAllData();
    showNotification(`Account ${user.fullName} is now ${!user.isActive ? 'Active' : 'Disabled'}.`, 'info');
  };

  // CSV Export Function (Sanitizes out sensitive face photos, auth tokens, and formula injection)
  const sanitizeCsvField = (val: unknown): string => {
    if (val === null || val === undefined) return '""';
    let str = String(val).replace(/"/g, '""');
    // Prevent spreadsheet formula injection (CWE-1236)
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str}"`;
  };

  const handleExportCsv = (reportType: 'all_visitors' | 'visit_history' | 'groups') => {
    let csvContent = '';
    const dateStamp = new Date().toISOString().split('T')[0];

    if (reportType === 'all_visitors') {
      const headers = ['Visitor ID', 'Full Name', 'Phone', 'Company / Org', 'Purpose', 'Host Name', 'Host Dept', 'Group ID', 'Registration Date', 'Effective Status'];
      const rows = visitors.map((v) => [
        sanitizeCsvField(v.visitorId),
        sanitizeCsvField(v.fullName),
        sanitizeCsvField(v.phone),
        sanitizeCsvField(v.companyName || ''),
        sanitizeCsvField(v.purpose),
        sanitizeCsvField(v.hostName),
        sanitizeCsvField(v.hostDepartment || ''),
        sanitizeCsvField(v.groupId || 'INDIVIDUAL'),
        sanitizeCsvField(v.createdAt),
        sanitizeCsvField(getVisitorStatus(v.visitorId)),
      ]);
      csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    } else if (reportType === 'visit_history') {
      const headers = ['Visit ID', 'Visitor ID', 'Group ID', 'Gate', 'Entry Time', 'Exit Time', 'Status', 'Exit Method'];
      const rows = visitRecords.map((r) => [
        sanitizeCsvField(r.visitId),
        sanitizeCsvField(r.visitorId),
        sanitizeCsvField(r.groupId || 'N/A'),
        sanitizeCsvField(r.gateId || 'gate-01'),
        sanitizeCsvField(r.entryTime || 'N/A'),
        sanitizeCsvField(r.exitTime || 'N/A'),
        sanitizeCsvField(r.status || r.entryStatus),
        sanitizeCsvField(r.exitStatus === 'exited_normal' ? 'QR_SELF_CHECKOUT' : r.exitStatus === 'exited_manual' ? 'MANUAL_SECURITY' : 'N/A'),
      ]);
      csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    } else if (reportType === 'groups') {
      const headers = ['Group ID', 'Company Name', 'Leader Name', 'Leader Phone', 'Purpose', 'Host', 'Expected Count', 'Created Date'];
      const rows = groups.map((g) => [
        sanitizeCsvField(g.groupId),
        sanitizeCsvField(g.companyName),
        sanitizeCsvField(g.leaderName),
        sanitizeCsvField(g.leaderPhone),
        sanitizeCsvField(g.purpose),
        sanitizeCsvField(g.hostName),
        sanitizeCsvField(g.expectedCount),
        sanitizeCsvField(g.createdAt),
      ]);
      csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `CampusPass_${reportType}_${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification(`CSV Report exported successfully.`, 'success');
  };

  // Filtered Visitors
  const filteredVisitors = visitors.filter((v) => {
    const q = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !q ||
      v.fullName.toLowerCase().includes(q) ||
      v.visitorId.toLowerCase().includes(q) ||
      v.phone.includes(q) ||
      (v.companyName && v.companyName.toLowerCase().includes(q));

    const status = getVisitorStatus(v.visitorId);
    const matchesStatus = statusFilter === 'ALL' || status === statusFilter;
    const matchesDate = !dateFilter || (v.createdAt && v.createdAt.startsWith(dateFilter));

    return matchesSearch && matchesStatus && matchesDate;
  });

  // Filtered Visit Records with Date Range
  const filteredHistory = visitRecords.filter((r) => {
    if (historyFromDate && r.createdAt < historyFromDate) return false;
    if (historyToDate && r.createdAt > `${historyToDate}T23:59:59`) return false;
    return true;
  });

  const totalHistoryPages = Math.ceil(filteredHistory.length / rowsPerPage) || 1;
  const paginatedHistory = filteredHistory.slice((historyPage - 1) * rowsPerPage, historyPage * rowsPerPage);

  return (
    <div className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Feedback Alert */}
      {notification && (
        <Alert
          variant={notification.type === 'danger' ? 'danger' : notification.type === 'info' ? 'info' : 'success'}
          onDismiss={() => setNotification(null)}
          className="animate-fadeIn"
        >
          {notification.message}
        </Alert>
      )}

      {/* Admin Executive Header (Light Apple Glassmorphism) */}
      <div className="apple-glass-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#1769D2] flex items-center justify-center text-white shadow-[0_6px_18px_rgba(23,105,210,0.22)]">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h1 className="text-xl font-bold tracking-tight text-[#17243A]">CampusPass Administration Console</h1>
              <Badge variant="primary" size="sm">
                Institution Admin
              </Badge>
              <Badge variant={isDemo ? 'warning' : 'success'} size="sm" dot>
                {isDemo ? 'Demo Mode' : 'Cloud Firestore Active'}
              </Badge>
            </div>
            <p className="text-xs text-[#667085] mt-0.5">
              Alpha College of Engineering &bull; Governance Portal &bull; Signed in as: <strong className="text-[#17243A]">{authUser?.fullName || 'Dr. Aris Thorne'}</strong> ({authUser?.badgeNumber || 'ADMIN'})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={loadAllData}
          >
            Refresh
          </Button>

          <Button
            variant="secondary"
            size="sm"
            className="rounded-full"
            onClick={() => navigate('/security')}
          >
            Switch to Guard Console
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="rounded-full border-[#FECACA] text-[#DC4545] hover:bg-[#FEF2F2]"
            leftIcon={<LogOutIcon className="w-3.5 h-3.5" />}
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            Sign Out
          </Button>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="glass-nav rounded-full p-1.5 flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'overview', label: 'Overview', icon: BarChart3 },
          { id: 'visitors', label: `Visitors (${visitors.length})`, icon: UserCheck },
          { id: 'history', label: `Visit History (${visitRecords.length})`, icon: Clock },
          { id: 'groups', label: `Groups (${groups.length})`, icon: Users },
          { id: 'security', label: `Security Staff (${securityUsers.length})`, icon: Shield },
          { id: 'audit', label: `Audit Trail (${auditLogs.length})`, icon: History },
          { id: 'reports', label: 'Reports & Export', icon: Download },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as AdminTab)}
              className={`flex items-center space-x-1.5 px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-[#1769D2] text-white font-semibold shadow-xs'
                  : 'text-[#667085] hover:text-[#17243A] hover:bg-[#F5F8FC]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6 animate-fadeIn">
          {/* 7 KPI Metric Cards (Step 1) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <Card variant="raised" padding="sm" className="text-center">
              <span className="text-[10px] uppercase font-bold text-slate-400">Total Visitors</span>
              <p className="text-2xl font-black text-slate-900 mt-0.5">{adminStats.totalVisitors}</p>
            </Card>

            <Card variant="raised" padding="sm" className="text-center">
              <span className="text-[10px] uppercase font-bold text-amber-700">Pending Approvals</span>
              <p className="text-2xl font-black text-amber-600 mt-0.5">{adminStats.pendingApprovals}</p>
            </Card>

            <Card variant="raised" padding="sm" className="text-center bg-emerald-50/50 border-emerald-200">
              <span className="text-[10px] uppercase font-bold text-emerald-800">Currently Inside</span>
              <p className="text-2xl font-black text-emerald-600 mt-0.5">{adminStats.currentlyInside}</p>
            </Card>

            <Card variant="raised" padding="sm" className="text-center">
              <span className="text-[10px] uppercase font-bold text-slate-500">Checked Out</span>
              <p className="text-2xl font-black text-slate-700 mt-0.5">{adminStats.checkedOut}</p>
            </Card>

            <Card variant="raised" padding="sm" className="text-center">
              <span className="text-[10px] uppercase font-bold text-rose-700">Rejected</span>
              <p className="text-2xl font-black text-rose-600 mt-0.5">{adminStats.rejectedCount}</p>
            </Card>

            <Card variant="raised" padding="sm" className="text-center">
              <span className="text-[10px] uppercase font-bold text-[#1769D2]">Total Groups</span>
              <p className="text-2xl font-black text-[#1769D2] mt-0.5">{adminStats.totalGroups}</p>
            </Card>

            <Card variant="raised" padding="sm" className="text-center bg-blue-50/50 border-blue-200">
              <span className="text-[10px] uppercase font-bold text-blue-700">Today's Visits</span>
              <p className="text-2xl font-black text-blue-600 mt-0.5">{adminStats.todayVisits}</p>
            </Card>
          </div>

          {/* Institutional Status & Overview Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card variant="raised" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4 flex items-center justify-between">
                <span>Real-Time Turnstile Summary</span>
                <Badge variant="success" size="sm" dot>Live Sync</Badge>
              </h3>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between p-3 rounded-xl glass-surface-inner">
                  <span className="text-[#667085]">Active Campus Perimeter Occupancy</span>
                  <strong className="text-[#16A36A] font-bold">{adminStats.currentlyInside} Active Visitors</strong>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl glass-surface-inner">
                  <span className="text-[#667085]">Active Security Staff on Duty</span>
                  <strong className="text-[#17243A] font-bold">{adminStats.activeStaff} of {adminStats.totalSecurityStaff} Officers</strong>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl glass-surface-inner">
                  <span className="text-[#667085]">Data Retention Cleanup Status</span>
                  <Badge variant="info" size="sm">DPDP Act 2023 Compliant (7-Day Purge)</Badge>
                </div>
              </div>
            </Card>

            <Card variant="raised" padding="lg">
              <h3 className="text-sm font-bold text-[#17243A] uppercase tracking-wider mb-4">
                Gate Checkpoints Status
              </h3>

              <div className="space-y-3 text-xs">
                <div className="p-3.5 rounded-xl glass-surface-inner flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-[#17243A]">Gate 01 — North Main Entrance</h4>
                    <p className="text-[#667085] text-[11px] mt-0.5">Primary Turnstiles &bull; Reception Signboard Active</p>
                  </div>
                  <Badge variant="success" size="sm">Operational</Badge>
                </div>

                <div className="p-3.5 rounded-xl glass-surface-inner flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-[#17243A]">Gate 02 — South Terminal Checkpoint</h4>
                    <p className="text-[#667085] text-[11px] mt-0.5">Secondary Staff Access & Delivery Entry</p>
                  </div>
                  <Badge variant="default" size="sm">Standby</Badge>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: VISITOR MANAGEMENT */}
      {activeTab === 'visitors' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Search & Filter Toolbar */}
          <Card variant="raised" padding="md">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Input
                placeholder="Search by Visitor Name, Phone, ID, or Org..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                leftIcon={<Search className="w-4 h-4 text-slate-400" />}
              />

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-[44px] px-3.5 glass-input text-xs text-[#17243A]"
              >
                <option value="ALL">All Statuses</option>
                <option value="PENDING">Pending Approval</option>
                <option value="APPROVED">Approved (Waiting)</option>
                <option value="INSIDE">Inside Campus</option>
                <option value="CHECKED_OUT">Checked Out</option>
                <option value="REJECTED">Rejected</option>
              </select>

              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="min-h-[44px] px-3.5 glass-input text-xs text-[#17243A]"
                title="Filter by registration date"
              />
            </div>
          </Card>

          {/* Visitors Table */}
          <Card variant="default" padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/60 text-[#667085] font-bold uppercase tracking-wider border-b border-white/80">
                  <tr>
                    <th className="p-3.5">Visitor ID</th>
                    <th className="p-3.5">Full Name</th>
                    <th className="p-3.5">Phone</th>
                    <th className="p-3.5">Organization</th>
                    <th className="p-3.5">Purpose / Host</th>
                    <th className="p-3.5">Type</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredVisitors.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        No visitor records matched the criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredVisitors.map((v) => {
                      const status = getVisitorStatus(v.visitorId);
                      return (
                        <tr key={v.visitorId} className="hover:bg-slate-50/60 transition-colors">
                          <td className="p-3.5 font-mono font-bold text-slate-900">{v.visitorId}</td>
                          <td className="p-3.5 font-semibold text-slate-800">{v.fullName}</td>
                          <td className="p-3.5 font-mono text-slate-600">{v.phone}</td>
                          <td className="p-3.5 text-slate-600">{v.companyName || 'Independent'}</td>
                          <td className="p-3.5 text-slate-500">
                            <div>{v.purpose}</div>
                            <span className="text-[10px] text-slate-400">Host: {v.hostName}</span>
                          </td>
                          <td className="p-3.5">
                            {v.groupId ? (
                              <Badge variant="default" size="sm" className="font-mono text-[10px]">
                                {v.groupId}
                              </Badge>
                            ) : (
                              <Badge variant="primary" size="sm">Solo</Badge>
                            )}
                          </td>
                          <td className="p-3.5">
                            <Badge
                              variant={
                                status === 'INSIDE'
                                  ? 'success'
                                  : status === 'APPROVED'
                                  ? 'primary'
                                  : status === 'REJECTED'
                                  ? 'danger'
                                  : status === 'CHECKED_OUT'
                                  ? 'default'
                                  : 'warning'
                              }
                              size="sm"
                              dot={status === 'INSIDE'}
                            >
                              {status.replace('_', ' ')}
                            </Badge>
                          </td>
                          <td className="p-3.5 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              leftIcon={<Eye className="w-3.5 h-3.5" />}
                              onClick={() => setInspectedVisitor(v)}
                            >
                              Profile
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: VISIT HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4 animate-fadeIn">
          {/* Date Range Filter */}
          <Card variant="raised" padding="md">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center space-x-3 w-full sm:w-auto">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">From Date</span>
                  <input
                    type="date"
                    value={historyFromDate}
                    onChange={(e) => {
                      setHistoryFromDate(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="min-h-[40px] px-3 glass-input text-xs text-[#17243A]"
                  />
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-[#667085] block mb-1">To Date</span>
                  <input
                    type="date"
                    value={historyToDate}
                    onChange={(e) => {
                      setHistoryToDate(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="min-h-[40px] px-3 glass-input text-xs text-[#17243A]"
                  />
                </div>
                {(historyFromDate || historyToDate) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-4"
                    onClick={() => {
                      setHistoryFromDate('');
                      setHistoryToDate('');
                    }}
                  >
                    Clear Dates
                  </Button>
                )}
              </div>

              <Button
                variant="outline"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() => handleExportCsv('visit_history')}
              >
                Export History CSV
              </Button>
            </div>
          </Card>

          {/* History Data Table */}
          <Card variant="default" padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/60 text-[#667085] font-bold uppercase tracking-wider border-b border-white/80">
                  <tr>
                    <th className="p-3.5">Visit ID</th>
                    <th className="p-3.5">Visitor</th>
                    <th className="p-3.5">Gate</th>
                    <th className="p-3.5">Entry Time</th>
                    <th className="p-3.5">Exit Time</th>
                    <th className="p-3.5">Dwell Time</th>
                    <th className="p-3.5">Exit Method</th>
                    <th className="p-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedHistory.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400">
                        No visit history records found.
                      </td>
                    </tr>
                  ) : (
                    paginatedHistory.map((rec) => {
                      const visitor = visitors.find((v) => v.visitorId === rec.visitorId);
                      return (
                        <tr key={rec.visitId} className="hover:bg-slate-50/60 transition-colors">
                          <td className="p-3.5 font-mono font-bold text-blue-700">{rec.visitId}</td>
                          <td className="p-3.5">
                            <span className="font-semibold text-slate-800">{visitor ? visitor.fullName : rec.visitorId}</span>
                            <span className="text-[10px] font-mono text-slate-400 block">{rec.visitorId}</span>
                          </td>
                          <td className="p-3.5 text-slate-600">{rec.gateId || 'gate-01'}</td>
                          <td className="p-3.5 text-slate-700">
                            {rec.entryTime ? formatTimestamp(rec.entryTime) : 'N/A'}
                          </td>
                          <td className="p-3.5 text-slate-700">
                            {rec.exitTime ? formatTimestamp(rec.exitTime) : 'Active Inside'}
                          </td>
                          <td className="p-3.5 font-semibold text-slate-700">
                            {rec.entryTime ? formatElapsedTime(rec.entryTime) : 'N/A'}
                          </td>
                          <td className="p-3.5">
                            {rec.exitStatus === 'exited_normal' ? (
                              <Badge variant="success" size="sm">QR Self-Checkout</Badge>
                            ) : rec.exitStatus === 'exited_manual' ? (
                              <Badge variant="warning" size="sm">Manual Guard</Badge>
                            ) : (
                              <span className="text-slate-400">&bull;&bull;&bull;</span>
                            )}
                          </td>
                          <td className="p-3.5">
                            <Badge
                              variant={
                                rec.status === 'INSIDE' || rec.entryStatus === 'approved_inside'
                                  ? 'success'
                                  : rec.status === 'CHECKED_OUT' || rec.entryStatus === 'exited'
                                  ? 'default'
                                  : rec.status === 'REJECTED'
                                  ? 'danger'
                                  : 'warning'
                              }
                              size="sm"
                            >
                              {rec.status || rec.entryStatus}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="p-3.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>
                Showing page <strong>{historyPage}</strong> of <strong>{totalHistoryPages}</strong> ({filteredHistory.length} records)
              </span>
              <div className="flex items-center space-x-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={historyPage <= 1}
                  onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={historyPage >= totalHistoryPages}
                  onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: GROUP MANAGEMENT */}
      {activeTab === 'groups' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              Registered Group Delegations ({groups.length})
            </h3>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => handleExportCsv('groups')}
            >
              Export Groups CSV
            </Button>
          </div>

          <div className="space-y-4">
            {groups.length === 0 ? (
              <Card variant="flat" padding="lg" className="text-center py-12 text-slate-400">
                No group delegations registered yet.
              </Card>
            ) : (
              groups.map((group) => {
                const groupMembers = visitors.filter((v) => group.memberIds.includes(v.visitorId));
                return (
                  <Card key={group.groupId} variant="raised" padding="md" className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="font-mono text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-md border border-indigo-200">
                            {group.groupId}
                          </span>
                          <h4 className="font-bold text-slate-900 text-sm">{group.companyName}</h4>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Team Leader: <strong className="text-slate-800">{group.leaderName}</strong> ({group.leaderPhone}) &bull; Host: <strong>{group.hostName}</strong>
                        </p>
                      </div>

                      <div className="text-right">
                        <Badge variant="primary" size="sm">
                          {groupMembers.length} Members
                        </Badge>
                      </div>
                    </div>

                    {/* Member List */}
                    <div className="space-y-2">
                      <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                        Independent Member Statuses
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {groupMembers.map((m) => {
                          const status = getVisitorStatus(m.visitorId);
                          return (
                            <div
                              key={m.visitorId}
                              className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                            >
                              <div>
                                <span className="font-semibold text-slate-800 block">{m.fullName}</span>
                                <span className="font-mono text-[10px] text-slate-400">{m.visitorId}</span>
                              </div>
                              <Badge
                                variant={
                                  status === 'INSIDE'
                                    ? 'success'
                                    : status === 'CHECKED_OUT'
                                    ? 'default'
                                    : status === 'APPROVED'
                                    ? 'primary'
                                    : 'warning'
                                }
                                size="sm"
                              >
                                {status.replace('_', ' ')}
                              </Badge>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 5: SECURITY STAFF MANAGEMENT (ADMIN ONLY - Step 5) */}
      {activeTab === 'security' && (
        <div className="space-y-4 animate-fadeIn">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                Authorized Security Personnel ({securityUsers.length})
              </h3>
              <p className="text-xs text-slate-500">
                Manage guard accounts, shift assignments, and turnstile permissions.
              </p>
            </div>

            <Button
              variant="primary"
              size="sm"
              leftIcon={<UserPlus className="w-4 h-4" />}
              onClick={() => setIsAddStaffModalOpen(true)}
            >
              Add Security Staff
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {securityUsers.map((user) => (
              <Card key={user.userId} variant="raised" padding="md" className="space-y-3">
                <div className="flex items-center justify-between">
                  <Badge variant={user.role === 'ADMIN' ? 'primary' : 'default'} size="sm">
                    {user.role}
                  </Badge>
                  <Badge variant={user.isActive ? 'success' : 'danger'} size="sm" dot={user.isActive}>
                    {user.isActive ? 'Active' : 'Disabled'}
                  </Badge>
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 text-sm">{user.fullName}</h4>
                  <p className="text-xs text-slate-500 font-mono mt-0.5">
                    ID: {user.userId} &bull; Badge: {user.badgeNumber}
                  </p>
                </div>

                <div className="text-xs text-slate-600 space-y-1 pt-2 border-t border-slate-100">
                  <p>Gate: <strong className="text-slate-800">{user.assignedGateName}</strong></p>
                  <p>Shift: <strong className="text-slate-800">{user.activeShift}</strong></p>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-end space-x-2">
                  <Button
                    variant={user.isActive ? 'outline' : 'success'}
                    size="sm"
                    className="w-full"
                    onClick={() => handleToggleStaffStatus(user)}
                  >
                    {user.isActive ? 'Disable Account' : 'Activate Account'}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: AUDIT LOGS (Step 6) */}
      {activeTab === 'audit' && (
        <Card variant="raised" padding="lg" className="animate-fadeIn">
          <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <History className="w-5 h-5 text-blue-600" />
                Immutable Audit Trail Ledger
              </h2>
              <p className="text-xs text-slate-500">
                System change records for turnstile operations and compliance auditing.
              </p>
            </div>
            <Badge variant="primary" size="sm">{auditLogs.length} Events Logged</Badge>
          </div>

          <div className="space-y-2.5">
            {auditLogs.map((log) => (
              <div
                key={log.logId}
                className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-bold font-mono text-[11px] uppercase text-slate-900">
                      {log.action.replace('_', ' ')}
                    </span>
                    <span className="text-slate-400">&bull;</span>
                    <span className="text-slate-700">By: <strong className="font-mono">{log.actorId}</strong> ({log.actorRole})</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {typeof log.details === 'string' ? log.details : JSON.stringify(log.details)}
                  </p>
                </div>

                <div className="text-right text-[11px] text-slate-400 shrink-0 font-mono">
                  {new Date(log.timestamp).toLocaleString([], { hour12: true })}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* TAB 7: REPORTS & EXPORT (Step 7) */}
      {activeTab === 'reports' && (
        <div className="space-y-6 animate-fadeIn">
          <Card variant="raised" padding="lg">
            <h3 className="text-base font-bold text-slate-900 mb-2">Institutional Compliance & Audit Reports</h3>
            <p className="text-xs text-slate-500 mb-6 leading-relaxed">
              Generate and download sanitized CSV reports for administrative review, campus accreditation, and safety compliance.
              Personal face photos and authentication tokens are strictly excluded from exported manifests.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl glass-surface-inner space-y-3">
                <FileText className="w-8 h-8 text-[#1769D2]" />
                <h4 className="font-bold text-[#17243A] text-sm">Full Visitor Directory</h4>
                <p className="text-xs text-[#667085]">
                  Complete manifest of all registered visitors, purposes, host departments, and current statuses.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  leftIcon={<Download className="w-4 h-4" />}
                  onClick={() => handleExportCsv('all_visitors')}
                >
                  Download Visitors CSV
                </Button>
              </div>

              <div className="p-5 rounded-2xl glass-surface-inner space-y-3">
                <Clock className="w-8 h-8 text-[#16A36A]" />
                <h4 className="font-bold text-[#17243A] text-sm">Turnstile Entry &amp; Exit Logs</h4>
                <p className="text-xs text-[#667085]">
                  Detailed check-in timestamps, exit times, dwell durations, and checkout methods (QR vs Guard).
                </p>
                <Button
                  variant="success"
                  size="sm"
                  className="w-full"
                  leftIcon={<Download className="w-4 h-4" />}
                  onClick={() => handleExportCsv('visit_history')}
                >
                  Download Visit History CSV
                </Button>
              </div>

              <div className="p-5 rounded-2xl glass-surface-inner space-y-3">
                <Users className="w-8 h-8 text-[#1769D2]" />
                <h4 className="font-bold text-[#17243A] text-sm">Group Delegations Report</h4>
                <p className="text-xs text-[#667085]">
                  Overview of visiting institutions, sports teams, research cohorts, and team leader contact details.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  leftIcon={<Download className="w-4 h-4" />}
                  onClick={() => handleExportCsv('groups')}
                >
                  Download Groups CSV
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* MODAL 1: VISITOR PROFILE DRAWER */}
      {inspectedVisitor && (
        <Modal
          isOpen={Boolean(inspectedVisitor)}
          onClose={() => setInspectedVisitor(null)}
          title={`Visitor Profile: ${inspectedVisitor.fullName}`}
          description={`Visitor ID: ${inspectedVisitor.visitorId}`}
          maxWidth="md"
          footer={
            <Button variant="outline" size="sm" onClick={() => setInspectedVisitor(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-xl glass-surface-inner space-y-2">
              <div className="flex justify-between">
                <span className="text-[#667085] uppercase font-semibold">Full Legal Name</span>
                <strong className="text-[#17243A] font-bold">{inspectedVisitor.fullName}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-[#667085] uppercase font-semibold">Phone Number</span>
                <span className="font-mono text-[#17243A]">{inspectedVisitor.phone}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#667085] uppercase font-semibold">Organization</span>
                <span className="text-[#17243A]">{inspectedVisitor.companyName || 'Independent'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#667085] uppercase font-semibold">Purpose</span>
                <span className="text-[#17243A]">{inspectedVisitor.purpose}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#667085] uppercase font-semibold">Host Faculty</span>
                <span className="text-[#17243A]">{inspectedVisitor.hostName} ({inspectedVisitor.hostDepartment || 'N/A'})</span>
              </div>
              {inspectedVisitor.groupId && (
                <div className="flex justify-between">
                  <span className="text-[#667085] uppercase font-semibold">Group Contingent</span>
                  <span className="font-mono font-bold text-[#1769D2]">{inspectedVisitor.groupId}</span>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] uppercase font-bold text-[#667085]">Security Verification States</span>
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl glass-surface-inner text-center">
                  <span className="text-[10px] text-[#667085] block">Photo</span>
                  <Badge variant={inspectedVisitor.faceImagePath ? 'success' : 'warning'} size="sm">
                    {inspectedVisitor.faceImagePath ? 'Captured' : 'Manual'}
                  </Badge>
                </div>
                <div className="p-2.5 rounded-xl glass-surface-inner text-center">
                  <span className="text-[10px] text-[#667085] block">Phone OTP</span>
                  <Badge variant={inspectedVisitor.otpVerificationStatus === 'verified' ? 'success' : 'default'} size="sm">
                    {inspectedVisitor.otpVerificationStatus === 'verified' ? 'Verified' : 'Pending'}
                  </Badge>
                </div>
                <div className="p-2.5 rounded-xl glass-surface-inner text-center">
                  <span className="text-[10px] text-[#667085] block">GPS</span>
                  <Badge variant={inspectedVisitor.gpsPermissionStatus === 'granted' ? 'success' : 'default'} size="sm">
                    {inspectedVisitor.gpsPermissionStatus === 'granted' ? 'Granted' : 'Pending'}
                  </Badge>
                </div>
              </div>
            </div>

            <Alert variant="info">
              Privacy Compliance: Raw biometric files are kept in private cloud storage and not exposed through public URLs.
            </Alert>
          </div>
        </Modal>
      )}

      {/* MODAL 2: ADD SECURITY STAFF (Step 5) */}
      {isAddStaffModalOpen && (
        <Modal
          isOpen={isAddStaffModalOpen}
          onClose={() => setIsAddStaffModalOpen(false)}
          title="Add New Security Officer Account"
          description="Create authorized turnstile operating credentials"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setIsAddStaffModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={handleAddSecurityStaff}>
                Create Staff Account
              </Button>
            </>
          }
        >
          <form onSubmit={handleAddSecurityStaff} className="space-y-4">
            <Input
              label="Officer Full Name"
              required
              placeholder="e.g. Suresh Varma"
              value={newStaffName}
              onChange={(e) => setNewStaffName(e.target.value)}
            />

            <Input
              label="Guard Badge Number"
              required
              placeholder="e.g. BDG-904"
              value={newStaffBadge}
              onChange={(e) => setNewStaffBadge(e.target.value)}
            />

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-[#17243A] block mb-1.5">
                  Role Authority
                </label>
                <select
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value as 'SECURITY' | 'ADMIN')}
                  className="w-full min-h-[44px] px-3 glass-input text-xs text-[#17243A]"
                >
                  <option value="SECURITY">SECURITY (Turnstile Guard)</option>
                  <option value="ADMIN">ADMIN (Full Governance)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-[#17243A] block mb-1.5">
                  Assigned Gate
                </label>
                <select
                  value={newStaffGate}
                  onChange={(e) => setNewStaffGate(e.target.value)}
                  className="w-full min-h-[44px] px-3 glass-input text-xs text-[#17243A]"
                >
                  <option value="gate-01">Gate 01 (North Main)</option>
                  <option value="gate-02">Gate 02 (South Terminal)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-[#17243A] block mb-1.5">
                Active Shift
              </label>
              <select
                value={newStaffShift}
                onChange={(e) => setNewStaffShift(e.target.value as 'MORNING' | 'AFTERNOON' | 'NIGHT')}
                className="w-full min-h-[44px] px-3 glass-input text-xs text-[#17243A]"
              >
                <option value="MORNING">Morning (06:00 - 14:00)</option>
                <option value="AFTERNOON">Afternoon (14:00 - 22:00)</option>
                <option value="NIGHT">Night (22:00 - 06:00)</option>
              </select>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

