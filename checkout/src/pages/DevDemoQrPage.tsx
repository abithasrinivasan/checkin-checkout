import React, { useState, useEffect, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  QrCode,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  XCircle,
  LogOut,
  Check,
  Database
} from 'lucide-react';
import {
  DevDemoCheckoutService,
  DevDemoQrBundle,
  DevRejectionCheckItem,
  isDevDemoAllowed
} from '../services/devDemoCheckoutService';
import {
  isSupabaseConfigured,
  getSupabaseConfigDiagnostic,
  verifySupabaseConnectionHealth,
  SupabaseHealthCheckResult
} from '../services/supabase';
import { maskPhoneNumber, formatDateOnly, formatTimeOnly } from '../utils/formatters';

export const DevDemoQrPage: React.FC = () => {
  // Hard production guard
  if (!isDevDemoAllowed()) {
    return null;
  }

  const [isProvisioning, setIsProvisioning] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bundle, setBundle] = useState<DevDemoQrBundle | null>(null);
  const [statusLog, setStatusLog] = useState<string[]>([]);
  const [rejectionResults, setRejectionResults] = useState<DevRejectionCheckItem[]>([]);
  const [isBusyAction, setIsBusyAction] = useState<boolean>(false);
  const [healthResult, setHealthResult] = useState<SupabaseHealthCheckResult | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);

  const runHealthCheck = useCallback(async () => {
    setIsCheckingHealth(true);
    const result = await verifySupabaseConnectionHealth();
    setHealthResult(result);
    setIsCheckingHealth(false);
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured) {
      void runHealthCheck();
    }
  }, [runHealthCheck]);

  const appendLog = (entry: string) => {
    setStatusLog((prev) => [`[${new Date().toLocaleTimeString()}] ${entry}`, ...prev]);
  };

  const handleProvisionDemoQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProvisioning(true);
    setErrorMsg(null);
    setBundle(null);

    const res = await DevDemoCheckoutService.provisionBackendDemoCheckoutQr();

    setIsProvisioning(false);
    if (!res.success || !res.bundle) {
      setErrorMsg(res.error || 'Failed to provision demo checkout QR.');
      return;
    }

    setBundle(res.bundle);
    appendLog(`Issued real CPQR.v1 token for Visit ${res.bundle.visitId} (Status: INSIDE).`);
  };

  const handleTestStay = async () => {
    if (!bundle) return;
    setIsBusyAction(true);
    setErrorMsg(null);
    const live = await DevDemoCheckoutService.verifyLiveStatus(bundle.qrPayload);
    setIsBusyAction(false);

    if (live.valid && live.visitStatus === 'INSIDE') {
      setBundle((prev) =>
        prev
          ? { ...prev, visitRecord: { ...prev.visitRecord, status: 'INSIDE' } }
          : prev
      );
      appendLog('STAY verified: ZERO mutations performed; visit remains INSIDE and token stays active.');
    } else {
      setErrorMsg(`Unexpected live status after STAY: ${live.message}`);
    }
  };

  const handleTestCheckout = async () => {
    if (!bundle) return;
    setIsBusyAction(true);
    setErrorMsg(null);
    const { checkoutResult, replayCheck } =
      await DevDemoCheckoutService.executeLiveCheckoutAndVerifyReplay(bundle);
    setIsBusyAction(false);

    if (checkoutResult.success && checkoutResult.visitRecord) {
      setBundle((prev) =>
        prev
          ? {
              ...prev,
              visitRecord: {
                ...prev.visitRecord,
                status: 'CHECKED_OUT',
                checkOutTime: checkoutResult.checkoutTime,
              },
            }
          : prev
      );
      appendLog(
        `CHECK OUT succeeded: status=CHECKED_OUT, check_out_time=${checkoutResult.checkoutTime}. Post-exit QR replay rejected=${!replayCheck.valid} (${replayCheck.message}).`
      );
    } else {
      setErrorMsg(checkoutResult.message || 'Demo checkout failed.');
    }
  };

  const handleRunRejectionSuite = async () => {
    setIsBusyAction(true);
    const results = await DevDemoCheckoutService.runInvalidAndFakeQrChecks();
    setRejectionResults(results);
    setIsBusyAction(false);
    appendLog(`Executed ${results.length} invalid/fake QR rejection checks against backend validator.`);
  };

  return (
    <div className="py-6 px-4 sm:px-6 max-w-4xl mx-auto space-y-6">
      {/* DEVELOPMENT DEMO ONLY Banner */}
      <div className="bg-amber-400 text-slate-950 rounded-2xl p-4 border-2 border-amber-600 shadow-md flex items-start gap-3">
        <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5 text-slate-950" />
        <div className="space-y-1 text-xs sm:text-sm">
          <div className="font-black uppercase tracking-wider">
            DEVELOPMENT DEMO ONLY — NOT EXPOSED IN PRODUCTION
          </div>
          <p className="font-medium leading-relaxed">
            Provisions a synthetic test visitor in the shared Supabase test database and issues a real backend{' '}
            <code className="font-mono font-bold">CPQR.v1.*</code> token for camera scanning on{' '}
            <code className="font-mono font-bold">/scan</code>. Never mints hardcoded fake tokens or bypasses validation.
          </p>
        </div>
      </div>

      {/* Supabase Connection Status */}
      {(() => {
        const diag = getSupabaseConfigDiagnostic();
        const isHealthy = isSupabaseConfigured && healthResult?.ok === true;
        const hasHealthFailure = isSupabaseConfigured && healthResult && !healthResult.ok;

        return (
          <div className="apple-glass-card rounded-[24px] p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-[#1769D2]" />
                <span className="font-bold text-[#17243A]">Shared Supabase Test Database:</span>
                {diag.urlProjectRef && (
                  <code className="font-mono text-[11px] px-2 py-0.5 rounded-lg glass-surface-inner text-[#1769D2]">
                    {diag.urlProjectRef}
                  </code>
                )}
              </div>
              <div className="flex items-center gap-2">
                {isSupabaseConfigured && (
                  <button
                    type="button"
                    onClick={runHealthCheck}
                    disabled={isCheckingHealth}
                    className="liquid-btn-secondary px-2.5 py-1 rounded-full font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${isCheckingHealth ? 'animate-spin' : ''}`} />
                    <span>Verify Connection</span>
                  </button>
                )}
                {!diag.isConfigured ? (
                  <span className="px-2.5 py-1 rounded-full bg-rose-100/90 text-rose-800 border border-rose-200 font-bold">
                    Not Configured
                  </span>
                ) : isCheckingHealth ? (
                  <span className="px-2.5 py-1 rounded-full bg-sky-100/90 text-[#1769D2] border border-sky-200 font-bold">
                    Checking Health...
                  </span>
                ) : isHealthy ? (
                  <span className="glass-badge-success px-2.5 py-1 rounded-full font-bold">
                    Connected (Healthy)
                  </span>
                ) : hasHealthFailure ? (
                  <span className="px-2.5 py-1 rounded-full bg-rose-100/90 text-rose-800 border border-rose-200 font-bold">
                    Connection Failed
                  </span>
                ) : (
                  <span className="glass-badge-success px-2.5 py-1 rounded-full font-bold">
                    Configured
                  </span>
                )}
              </div>
            </div>
            {!diag.isConfigured && (
              <div className="rounded-xl bg-rose-50/90 border border-rose-200 p-3 text-rose-900 space-y-1">
                <p className="font-bold">{diag.reason}</p>
                <p>
                  Configure matching <code className="font-mono font-bold">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-mono font-bold">VITE_SUPABASE_ANON_KEY</code> (public anon/publishable key only, never{' '}
                  <code className="font-mono">service_role</code>) in <code className="font-mono">.env.local</code> across Check-in, Checkout, and Admin, then restart Vite.
                </p>
              </div>
            )}
            {diag.isConfigured && healthResult && (
              <div
                className={`rounded-xl border p-2.5 ${
                  healthResult.ok
                    ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50/90 border-rose-200 text-rose-900'
                }`}
              >
                <p className="font-semibold">{healthResult.message}</p>
              </div>
            )}
          </div>
        );
      })()}

      {errorMsg && (
        <div className="apple-glass-card rounded-2xl border-rose-200/80 bg-rose-50/85 p-4 flex items-start gap-2.5 text-xs sm:text-sm text-rose-900">
          <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left: Provision Form */}
        <div className="md:col-span-6 apple-glass-card rounded-[24px] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl glass-surface-inner flex items-center justify-center text-[#1769D2]">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <h1 className="text-lg font-extrabold text-[#17243A] tracking-tight">
              1. Provision Real Test Visit &amp; Demo QR
            </h1>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Provisions fixed synthetic visitor <strong>Demo Test Visitor (DEV)</strong> through the development-only backend endpoint using{' '}
            <code className="font-mono text-[#1769D2]">register-visitor</code>,{' '}
            <code className="font-mono text-[#1769D2]">approve_visitor</code>, and{' '}
            <code className="font-mono text-[#1769D2]">check_in_visitor</code> (<code className="font-mono text-[#1769D2]">INSIDE</code>) without visitor-facing staff sign-in.
          </p>

          <form onSubmit={handleProvisionDemoQr} className="space-y-3">
            <button
              type="submit"
              disabled={isProvisioning}
              className="w-full liquid-btn-primary py-3 px-4 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isProvisioning ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <QrCode className="w-4 h-4" />
              )}
              <span>
                {isProvisioning
                  ? 'Provisioning Backend Test Visit...'
                  : 'Generate Real Demo Checkout QR'}
              </span>
            </button>
          </form>

          <div className="pt-2 border-t border-white/60">
            <button
              type="button"
              onClick={handleRunRejectionSuite}
              disabled={isBusyAction}
              className="w-full liquid-btn-secondary py-2.5 px-4 rounded-2xl font-bold text-xs cursor-pointer"
            >
              Test Invalid / Fake QR Rejections
            </button>
          </div>
        </div>

        {/* Right: Scannable QR & Live Verification Actions */}
        <div className="md:col-span-6 glass-card-info rounded-[24px] p-6 space-y-4">
          <h2 className="text-lg font-extrabold text-[#17243A] tracking-tight">
            2. Scannable Demo Checkout QR
          </h2>

          {bundle ? (
            <div className="space-y-4 text-center">
              <div className="p-4 bg-white/95 border border-sky-200/80 rounded-2xl inline-block shadow-md">
                <QRCodeSVG value={bundle.qrPayload} size={210} level="M" />
              </div>

              <div className="text-left glass-surface-inner rounded-2xl p-4 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-600">Visitor:</span>
                  <span className="font-bold text-[#17243A]">{bundle.visitor.fullName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Visitor ID / Visit ID:</span>
                  <span className="font-mono font-bold text-[#1769D2]">
                    {bundle.visitorId} / {bundle.visitId}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Phone:</span>
                  <span className="font-mono text-[#17243A]">{maskPhoneNumber(bundle.visitor.phone)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Status:</span>
                  <span className="font-mono font-bold text-emerald-700">
                    {bundle.visitRecord.status}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Expires:</span>
                  <span className="text-[#17243A]">
                    {formatDateOnly(bundle.expiresAt)} • {formatTimeOnly(bundle.expiresAt)}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-600">
                Scan this QR with the Checkout camera on <code className="font-mono text-[#1769D2]">/scan</code>, or test backend actions below:
              </p>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleTestStay}
                  disabled={isBusyAction}
                  className="liquid-btn-secondary py-2.5 px-4 rounded-2xl font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4 text-[#1769D2]" />
                  <span>Verify STAY</span>
                </button>
                <button
                  type="button"
                  onClick={handleTestCheckout}
                  disabled={isBusyAction || bundle.visitRecord.status === 'CHECKED_OUT'}
                  className="liquid-btn-primary py-2.5 px-4 rounded-2xl font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Test CHECK OUT</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-600 glass-surface-inner border-2 border-dashed border-sky-200/80 rounded-2xl">
              Generate a real test visit to display its scannable <code className="font-mono text-[#1769D2]">CPQR.v1.*</code> QR code here.
            </div>
          )}
        </div>
      </div>

      {/* Rejection Check Results */}
      {rejectionResults.length > 0 && (
        <div className="apple-glass-card rounded-[24px] p-5 space-y-2">
          <h3 className="text-sm font-extrabold text-[#17243A]">
            Invalid / Fake QR Validation Results
          </h3>
          <div className="space-y-2 text-xs">
            {rejectionResults.map((r, i) => (
              <div
                key={i}
                className="flex items-center justify-between p-2.5 rounded-xl glass-surface-inner"
              >
                <div>
                  <span className="font-bold text-[#17243A]">{r.label}:</span>{' '}
                  <span className="text-slate-600">{r.message}</span>
                </div>
                <span
                  className={`font-bold px-2 py-0.5 rounded-full ${
                    r.rejected ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {r.rejected ? 'REJECTED' : 'UNEXPECTED PASS'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Event Log */}
      {statusLog.length > 0 && (
        <div className="glass-navy-viewport text-slate-100 rounded-[24px] p-4 text-xs font-mono space-y-1">
          {statusLog.map((line, idx) => (
            <div key={idx} className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
              <span>{line}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
