import React, { useState, useEffect } from 'react';
import {
  MapPin,
  ShieldCheck,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Smartphone,
  CheckCircle2,
  Copy,
  Navigation,
  Radio,
  RefreshCw,
  Info,
  Lock,
  Compass,
  AlertTriangle,
  XCircle,
  HelpCircle,
} from 'lucide-react';
import { StorageService } from '../services/storage';
import { FirestoreService } from '../services/firestoreService';
import { LocationService, LocationReading } from '../services/locationService';
import { CAMPUS_GEOFENCE_CONFIG } from '../config/constants';
import { Visitor, VisitorGroup, GpsPermissionStatus } from '../types';

interface MemberGpsPermissionPageProps {
  groupId: string;
  onBack: () => void;
  onProceedToReview: (groupId: string) => void;
  targetVisitorId?: string; // Optional direct member preview
}

export const MemberGpsPermissionPage: React.FC<MemberGpsPermissionPageProps> = ({
  groupId,
  onBack,
  onProceedToReview,
  targetVisitorId,
}) => {
  const [group, setGroup] = useState<VisitorGroup | null>(null);
  const [members, setMembers] = useState<Visitor[]>([]);
  const [simulatedMemberId, setSimulatedMemberId] = useState<string | null>(targetVisitorId || null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [locationStatus, setLocationStatus] = useState<GpsPermissionStatus>('not_requested');
  const [locationError, setLocationError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Reload group and members
  const reloadData = () => {
    const loadedGroup = StorageService.getGroupById(groupId);
    if (loadedGroup) {
      setGroup(loadedGroup);
      const allVisitors = StorageService.getVisitors();
      const groupVisitors = allVisitors.filter((v) => loadedGroup.memberIds.includes(v.visitorId));
      setMembers(groupVisitors);

      if (!simulatedMemberId && groupVisitors.length > 0) {
        setSimulatedMemberId(groupVisitors[0].visitorId);
      }
    }
  };

  useEffect(() => {
    reloadData();
  }, [groupId]);

  const activeMember = members.find((m) => m.visitorId === simulatedMemberId) || members[0];
  const allGranted = members.length > 0 && members.every((m) => m.gpsPermissionStatus === 'granted');

  // Sync active member's saved permission status into local state
  useEffect(() => {
    if (activeMember) {
      setLocationStatus(activeMember.gpsPermissionStatus || 'not_requested');
      setLocationError(null);
    }
  }, [simulatedMemberId, activeMember?.visitorId]);

  if (!group || members.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center text-slate-600">
        <p>Loading member permission links...</p>
      </div>
    );
  }

  // STEP 10.2: Request Browser Location (User Initiated)
  const handleRequestLocation = async () => {
    if (!activeMember) return;
    setIsLocating(true);
    setLocationError(null);

    const res = await LocationService.requestCurrentPosition({
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 10000,
    });

    if (res.success && res.reading) {
      // Synchronize with backend via FirestoreService (never fall back to LocalStorage in production)
      const syncResult = await FirestoreService.updateVisitorLocation({
        visitorId: activeMember.visitorId,
        token: activeMember.individualAccessToken,
        latitude: res.reading.latitude,
        longitude: res.reading.longitude,
        accuracy: res.reading.accuracy,
        timestamp: res.reading.timestamp,
      });

      if (syncResult.success) {
        setLocationStatus('granted');
        setLocationError(null);
        reloadData();
      } else {
        // Server rejected or failed: show clear failure and do NOT claim server success
        setLocationStatus(activeMember.gpsPermissionStatus || 'not_requested');
        setLocationError(syncResult.error || 'Failed to synchronize location with the campus security server.');
      }
    } else {
      setLocationStatus(res.status);
      setLocationError(res.error || 'Failed to acquire location.');

      // Update status as denied in storage if explicitly denied
      if (res.status === 'denied') {
        StorageService.updateVisitor(activeMember.visitorId, {
          gpsPermissionStatus: 'denied',
        });
      }

      reloadData();
    }
    setIsLocating(false);
  };

  // Simulation Helper for Testing & Verification
  const applySimulatedLocation = async (lat: number, lon: number, accuracy: number) => {
    if (!activeMember) return;
    setIsLocating(true);
    setLocationError(null);

    const syncResult = await FirestoreService.updateVisitorLocation({
      visitorId: activeMember.visitorId,
      token: activeMember.individualAccessToken,
      latitude: lat,
      longitude: lon,
      accuracy,
      timestamp: new Date().toISOString(),
    });

    if (syncResult.success) {
      setLocationStatus('granted');
      setLocationError(null);
      reloadData();
    } else {
      setLocationError(syncResult.error || 'Simulation sync failed.');
    }
    setIsLocating(false);
  };

  const handleSimulateInside = () => {
    // 60m from campus center (well inside 350m radius, high accuracy)
    applySimulatedLocation(
      CAMPUS_GEOFENCE_CONFIG.latitude + 0.0004,
      CAMPUS_GEOFENCE_CONFIG.longitude + 0.0003,
      12
    );
  };

  const handleSimulateOutside = () => {
    // ~1200m outside campus center
    applySimulatedLocation(
      CAMPUS_GEOFENCE_CONFIG.latitude + 0.010,
      CAMPUS_GEOFENCE_CONFIG.longitude + 0.010,
      15
    );
  };

  const handleSimulateUncertain = () => {
    // Poor accuracy (> 50m max threshold)
    applySimulatedLocation(
      CAMPUS_GEOFENCE_CONFIG.latitude,
      CAMPUS_GEOFENCE_CONFIG.longitude,
      85
    );
  };

  const handleGrantAllMembersDemo = async () => {
    setIsLocating(true);
    for (let idx = 0; idx < members.length; idx++) {
      const m = members[idx];
      const mockLat = CAMPUS_GEOFENCE_CONFIG.latitude + (idx * 0.0002);
      const mockLon = CAMPUS_GEOFENCE_CONFIG.longitude + (idx * 0.0002);
      await FirestoreService.updateVisitorLocation({
        visitorId: m.visitorId,
        token: m.individualAccessToken,
        latitude: mockLat,
        longitude: mockLon,
        accuracy: 10 + (idx * 2),
        timestamp: new Date().toISOString(),
      });
    }
    setIsLocating(false);
    reloadData();
  };

  const handleCopyLink = (token: string, visitorId: string) => {
    const fullLink = `${window.location.origin}${window.location.pathname}?token=${token}&visitorId=${visitorId}`;
    navigator.clipboard.writeText(fullLink);
    setCopiedToken(visitorId);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6">
      {/* Top Breadcrumb */}
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className="inline-flex items-center space-x-1 text-xs font-semibold text-slate-500 hover:text-navy-900 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 mr-1" />
          <span>Back to OTP Verification</span>
        </button>

        <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
          Page 6 &bull; Member GPS Permission
        </span>
      </div>

      {/* Main Architecture Notice (Light Apple Glassmorphism) */}
      <div className="apple-glass-card p-6 mb-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start space-x-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#1769D2] shrink-0">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#17243A] flex items-center flex-wrap gap-2">
                <span>Personal Device Geolocation Rule</span>
                <span className="text-[10px] font-semibold bg-[#16A36A]/10 text-[#16A36A] border border-[#16A36A]/25 px-2.5 py-0.5 rounded-full">
                  Privacy Compliance
                </span>
              </h2>
              <p className="text-xs text-[#667085] leading-relaxed mt-1 max-w-2xl">
                The team leader&apos;s phone <strong className="text-[#17243A]">cannot grant GPS permission for other members</strong>. Each member must open their private link on their own phone to grant location permission.
              </p>
            </div>
          </div>

          <button
            onClick={handleGrantAllMembersDemo}
            className="w-full sm:w-auto px-4 py-2.5 rounded-full liquid-btn-primary font-semibold text-xs shrink-0 flex items-center justify-center space-x-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Grant All (Quick Demo)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Individual Member Links & Status Roster (col 5) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="apple-glass-card p-6">
            <h3 className="font-semibold text-sm text-[#17243A] mb-1">Individual Member Roster</h3>
            <p className="text-xs text-[#667085] mb-4">
              Send each link to that member&apos;s phone, or switch simulation below:
            </p>

            <div className="space-y-3">
              {members.map((member) => {
                const isSelected = member.visitorId === activeMember.visitorId;
                const isGranted = member.gpsPermissionStatus === 'granted';
                const coords = member.gpsCoordinates;

                return (
                  <div
                    key={member.visitorId}
                    onClick={() => setSimulatedMemberId(member.visitorId)}
                    className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-[#1769D2] bg-[#EFF6FF]/75'
                        : 'border-[#E5EAF2] hover:border-[#60A5FA] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center space-x-2">
                        <span className="font-semibold text-xs text-[#17243A]">{member.fullName}</span>
                        {member.isLeader && (
                          <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1769D2] border border-[#DBEAFE]">
                            Leader
                          </span>
                        )}
                      </div>

                      {isGranted ? (
                        <span className="inline-flex items-center text-[10px] font-semibold text-[#16A36A] bg-[#16A36A]/10 px-2.5 py-0.5 rounded-full border border-[#16A36A]/25">
                          <CheckCircle2 className="w-3 h-3 mr-1" />
                          {coords?.geofenceStatus === 'INSIDE_CAMPUS' ? 'Inside' : coords?.geofenceStatus === 'OUTSIDE_CAMPUS' ? 'Outside' : 'GPS Active'}
                        </span>
                      ) : member.gpsPermissionStatus === 'denied' ? (
                        <span className="inline-flex items-center text-[10px] font-semibold text-[#DC4545] bg-[#FEF2F2] px-2.5 py-0.5 rounded-full border border-[#FECACA]">
                          <XCircle className="w-3 h-3 mr-1" />
                          Denied
                        </span>
                      ) : member.gpsPermissionStatus === 'timeout' ? (
                        <span className="inline-flex items-center text-[10px] font-semibold text-[#DC4545] bg-[#FEF2F2] px-2.5 py-0.5 rounded-full border border-[#FECACA]">
                          <AlertTriangle className="w-3 h-3 mr-1" />
                          Timeout
                        </span>
                      ) : (
                        <span className="inline-flex items-center text-[10px] font-medium text-[#667085] bg-[#F5F8FC] px-2.5 py-0.5 rounded-full border border-[#E5EAF2]">
                          Pending
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#667085] font-mono">
                      <span>{member.visitorId}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyLink(member.individualAccessToken || '', member.visitorId);
                        }}
                        className="p-1 text-[#1769D2] hover:underline flex items-center space-x-1"
                        title="Copy Member Link"
                      >
                        {copiedToken === member.visitorId ? (
                          <span className="text-[10px] text-[#16A36A] font-semibold">Copied!</span>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span className="text-[10px]">Copy Link</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: The Member's Own Smartphone Experience (col 7) */}
        <div className="lg:col-span-7">
          <div className="apple-glass-card p-6 sm:p-8 relative overflow-hidden">
            {/* Simulation Header Badge */}
            <div className="bg-[#EFF6FF] border border-[#DBEAFE] rounded-2xl px-4 py-2.5 mb-6 flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Radio className="w-4 h-4 text-[#1769D2]" />
                <span className="text-xs font-semibold text-[#17243A]">
                  Member Screen: <span className="text-[#1769D2]">{activeMember.fullName}</span>
                </span>
              </div>
              <span className="text-[10px] font-mono text-[#1769D2] font-semibold">{activeMember.visitorId}</span>
            </div>

            <div className="text-center max-w-md mx-auto mb-6">
              <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#1769D2] flex items-center justify-center mx-auto mb-4 border border-[#DBEAFE]">
                <MapPin className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-bold text-[#17243A] mb-1">Campus Safety &amp; Location Consent</h3>
              <p className="text-xs text-[#667085] leading-relaxed">
                Welcome to campus, <span className="font-semibold text-[#17243A]">{activeMember.fullName}</span>. Please authorize location permission to verify your physical campus entry.
              </p>
            </div>

            {/* Transparent Privacy Notice */}
            <div className="bg-white rounded-2xl p-4 border border-[#E5EAF2] mb-6 text-xs text-[#667085] space-y-2">
              <div className="flex items-center space-x-2 text-[#17243A] font-semibold">
                <ShieldCheck className="w-4 h-4 text-[#1769D2]" />
                <span>Foreground Location Consent &amp; Privacy</span>
              </div>
              <p className="leading-relaxed text-[11px] text-[#667085]">
                Location coordinates are captured only while this page is open in your active browser tab.
              </p>
              <p className="text-[11px] text-[#1769D2] font-medium">
                &bull; Verified solely against the campus perimeter ({CAMPUS_GEOFENCE_CONFIG.radiusMeters}m radius).
              </p>
            </div>

            {/* Live GPS Coordinates & Geofence Status Display */}
            {activeMember.gpsPermissionStatus === 'granted' && activeMember.gpsCoordinates && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-6 text-emerald-900">
                <div className="flex items-center justify-between font-bold text-xs mb-3">
                  <div className="flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>GPS Permission Granted & Geofence Evaluated</span>
                  </div>
                  {activeMember.gpsCoordinates.geofenceStatus === 'INSIDE_CAMPUS' ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white">
                      INSIDE CAMPUS
                    </span>
                  ) : activeMember.gpsCoordinates.geofenceStatus === 'OUTSIDE_CAMPUS' ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                      OUTSIDE CAMPUS
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                      LOCATION UNCERTAIN
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                    <span className="text-[10px] text-emerald-700 block font-sans">Latitude</span>
                    <span className="font-bold text-slate-800">{activeMember.gpsCoordinates.latitude}</span>
                  </div>
                  <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                    <span className="text-[10px] text-emerald-700 block font-sans">Longitude</span>
                    <span className="font-bold text-slate-800">{activeMember.gpsCoordinates.longitude}</span>
                  </div>
                  <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                    <span className="text-[10px] text-emerald-700 block font-sans">Accuracy</span>
                    <span className={`font-bold ${activeMember.gpsCoordinates.accuracy > 50 ? 'text-amber-600' : 'text-slate-800'}`}>
                      &plusmn;{activeMember.gpsCoordinates.accuracy}m
                    </span>
                  </div>
                  <div className="bg-white/80 p-2.5 rounded-xl border border-emerald-100">
                    <span className="text-[10px] text-emerald-700 block font-sans">Center Distance</span>
                    <span className="font-bold text-slate-800">
                      {activeMember.gpsCoordinates.distanceFromCenterMeters ?? '—'}m
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Error & Incomplete States Handling */}
            {locationStatus === 'denied' && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs p-4 rounded-2xl mb-6 space-y-2">
                <div className="flex items-center space-x-2 font-bold">
                  <XCircle className="w-4 h-4 text-rose-600" />
                  <span>Location Permission Denied in Browser</span>
                </div>
                <p className="text-[11px] text-rose-700 leading-relaxed">
                  Your browser blocked location access. To unblock: click the lock/settings icon in your browser URL bar, change Location to "Allow", then click "Retry Location Access" below.
                </p>
              </div>
            )}

            {locationStatus === 'timeout' && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs p-4 rounded-2xl mb-6 space-y-2">
                <div className="flex items-center space-x-2 font-bold">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>GPS Acquisition Timed Out</span>
                </div>
                <p className="text-[11px] text-amber-700 leading-relaxed">
                  Device sensors took too long to lock coordinates. Please ensure GPS/Location is enabled in device settings and retry in an open area.
                </p>
              </div>
            )}

            {locationStatus === 'unavailable' && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs p-4 rounded-2xl mb-6 space-y-2">
                <div className="flex items-center space-x-2 font-bold">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  <span>Location Sensors Unavailable</span>
                </div>
                <p className="text-[11px] text-amber-700 leading-relaxed">
                  Your device reported that location hardware is temporarily unavailable. Check if Location is toggled on in your system settings.
                </p>
              </div>
            )}

            {locationStatus === 'unsupported' && (
              <div className="bg-slate-100 border border-slate-300 text-slate-800 text-xs p-4 rounded-2xl mb-6">
                <p className="font-bold">Geolocation Unsupported</p>
                <p className="text-[11px] mt-1 text-slate-600">Your browser does not support the W3C Geolocation API.</p>
              </div>
            )}

            {locationStatus === 'insecure_context' && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs p-4 rounded-2xl mb-6">
                <p className="font-bold">Insecure Connection</p>
                <p className="text-[11px] mt-1 text-rose-700">Browsers restrict Geolocation to secure contexts (HTTPS or localhost).</p>
              </div>
            )}

            {locationError && locationStatus !== 'denied' && locationStatus !== 'timeout' && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs p-3.5 rounded-xl mb-6 flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Location Request Error</p>
                  <p className="text-[11px] mt-0.5">{locationError}</p>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={handleRequestLocation}
                  disabled={isLocating}
                  className="flex-1 py-3 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center space-x-2 transition-colors shadow-md shadow-blue-600/25"
                >
                  <Navigation className={`w-4 h-4 ${isLocating ? 'animate-spin' : ''}`} />
                  <span>
                    {isLocating
                      ? 'Acquiring GPS Fix...'
                      : locationStatus === 'denied' || locationStatus === 'timeout' || locationStatus === 'unavailable'
                      ? 'Retry Location Access'
                      : activeMember.gpsPermissionStatus === 'granted'
                      ? 'Refresh Current Location'
                      : 'Allow Browser Location Access'}
                  </span>
                </button>
              </div>

              {/* Developer / Testing Simulation Suite */}
              <div className="glass-surface-inner rounded-2xl p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Testing & Simulation Tools
                  </span>
                  <span className="text-[9px] font-mono text-slate-400">Campus R={CAMPUS_GEOFENCE_CONFIG.radiusMeters}m</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={handleSimulateInside}
                    className="py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold transition-colors"
                    title="Simulate point inside campus perimeter (60m from center, 12m acc)"
                  >
                    Simulate Inside
                  </button>
                  <button
                    onClick={handleSimulateOutside}
                    className="py-2 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-[11px] font-bold transition-colors"
                    title="Simulate point outside campus perimeter (1200m from center, 15m acc)"
                  >
                    Simulate Outside
                  </button>
                  <button
                    onClick={handleSimulateUncertain}
                    className="py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-[11px] font-bold transition-colors"
                    title="Simulate point with poor accuracy (> 50m uncertainty)"
                  >
                    Simulate Uncertain
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Proceed to Review */}
      <div className="mt-8 glass-panel rounded-3xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="text-xs text-slate-600">
          {allGranted ? (
            <span className="text-emerald-700 font-semibold flex items-center space-x-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>All {members.length} members have granted location permission. Ready for final review.</span>
            </span>
          ) : (
            <span className="text-slate-500">
              {members.filter((m) => m.gpsPermissionStatus === 'granted').length} of {members.length} members granted GPS.
            </span>
          )}
        </div>

        <button
          onClick={() => onProceedToReview(groupId)}
          disabled={!allGranted}
          className={`w-full sm:w-auto px-6 py-3 rounded-2xl font-bold text-xs flex items-center justify-center space-x-2 transition-all shadow-md ${
            allGranted
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/25'
              : 'bg-slate-200 text-slate-400 cursor-not-allowed'
          }`}
        >
          <span>Proceed to Group Review & Submission</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
