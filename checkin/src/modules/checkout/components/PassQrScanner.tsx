import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  QrCode,
  Loader2,
  X,
} from 'lucide-react';

interface PassQrScannerProps {
  onScanSuccess: (decodedText: string) => void | Promise<void>;
  onCancel?: () => void;
  externalError?: string | null;
  isVerifying?: boolean;
  autoStart?: boolean;
}

const READER_ELEMENT_ID = 'campuspass-checkout-qr-reader';

export const PassQrScanner: React.FC<PassQrScannerProps> = ({
  onScanSuccess,
  onCancel,
  externalError,
  isVerifying = false,
  autoStart = false,
}) => {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scanLockedRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const autoStartedRef = useRef<boolean>(false);

  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'scanning' | 'stopped' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [startupStage, setStartupStage] = useState<string>('Initializing scanner...');

  const releaseAllMediaTracks = useCallback(() => {
    try {
      const container = document.getElementById(READER_ELEMENT_ID);
      if (!container) return;
      const videos = container.querySelectorAll('video');
      videos.forEach((video) => {
        const stream = video.srcObject as MediaStream | null;
        if (stream && typeof stream.getTracks === 'function') {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore track stop error
            }
          });
        }
        video.srcObject = null;
      });
    } catch {
      // ignore DOM cleanup errors
    }
  }, []);

  const stopScanner = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        await instance.stop();
      } catch {
        // ignore if scanner already stopped or not running
      }
      try {
        instance.clear();
      } catch {
        // ignore clear failure
      }
    }
    releaseAllMediaTracks();
    if (mountedRef.current) {
      setCameraState('stopped');
    }
  }, [releaseAllMediaTracks]);

  const startScanner = useCallback(async () => {
    if (typeof window === 'undefined' || startingRef.current) return;
    startingRef.current = true;

    try {
      if (!window.isSecureContext) {
        setCameraState('error');
        setCameraError(
          'Camera access blocked: Browser is not in a secure context (HTTPS or localhost required).'
        );
        return;
      }

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraState('error');
        setCameraError(
          'Camera API unavailable: navigator.mediaDevices.getUserMedia() is not supported in this browser.'
        );
        return;
      }

      await stopScanner();
      if (!mountedRef.current) return;

      setCameraError(null);
      setCameraState('starting');
      setStartupStage('Requesting browser camera permission...');
      scanLockedRef.current = false;

      let preflightStream: MediaStream | null = null;
      let preferredDeviceId: string | undefined;
      try {
        try {
          preflightStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch {
          preflightStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        const videoTracks = preflightStream?.getVideoTracks?.() || [];
        if (videoTracks.length === 0) {
          throw new Error('Browser returned a MediaStream with 0 active video tracks.');
        }

        const settings =
          typeof videoTracks[0].getSettings === 'function'
            ? videoTracks[0].getSettings()
            : undefined;
        preferredDeviceId = settings?.deviceId || undefined;
      } catch (permErr: unknown) {
        const errName = permErr instanceof Error ? permErr.name : '';
        const errMsg = permErr instanceof Error ? permErr.message : String(permErr || '');
        const combined = `${errName} ${errMsg}`.toLowerCase();

        if (mountedRef.current) {
          setCameraState('error');
          if (
            combined.includes('notallowed') ||
            combined.includes('permission') ||
            combined.includes('denied')
          ) {
            setCameraError(
              `getUserMedia() permission denied (${errName || 'NotAllowedError'}): Allow camera access for this site in Chrome settings and click Retry Camera.`
            );
          } else if (combined.includes('notfound') || combined.includes('devicesnotfound')) {
            setCameraError(
              `No camera device found (${errName || 'NotFoundError'}): Connect or enable a webcam and click Retry Camera.`
            );
          } else if (
            combined.includes('notreadable') ||
            combined.includes('trackstarterror') ||
            combined.includes('in use')
          ) {
            setCameraError(
              `Camera hardware is busy or unreadable (${errName || 'NotReadableError'}): Close other apps/tabs using the camera and click Retry Camera.`
            );
          } else {
            setCameraError(
              `getUserMedia() failed (${errName || 'CameraError'}: ${errMsg || 'unknown error'}).`
            );
          }
        }
        return;
      } finally {
        if (preflightStream) {
          preflightStream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              // ignore track stop failure
            }
          });
        }
      }

      if (!mountedRef.current) return;
      setStartupStage('Initializing QR scanner and video stream...');

      const readerEl = document.getElementById(READER_ELEMENT_ID);
      if (!readerEl) {
        setCameraState('error');
        setCameraError(`Scanner container #${READER_ELEMENT_ID} was not found in DOM.`);
        return;
      }

      let qr: Html5Qrcode;
      try {
        qr = new Html5Qrcode(READER_ELEMENT_ID, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        scannerRef.current = qr;
      } catch (initErr: unknown) {
        const msg = initErr instanceof Error ? initErr.message : String(initErr || '');
        setCameraState('error');
        setCameraError(`Failed to initialize Html5Qrcode library: ${msg || 'unknown error'}`);
        return;
      }

      const handleDecoded = async (decodedText: string) => {
        if (scanLockedRef.current) return;
        scanLockedRef.current = true;
        await stopScanner();
        if (!mountedRef.current) return;
        await onScanSuccess(decodedText);
      };

      const config = {
        fps: 10,
        qrbox: { width: 220, height: 220 },
      };

      const verifyVideoPlayback = async () => {
        const container = document.getElementById(READER_ELEMENT_ID);
        const videoEl = container?.querySelector('video') as HTMLVideoElement | null;
        if (!videoEl) {
          throw new Error('QR scanner started, but no <video> preview element was mounted.');
        }
        if (!videoEl.srcObject) {
          throw new Error('Video element mounted, but srcObject camera stream is missing.');
        }
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.setAttribute('playsinline', 'true');
        if (videoEl.paused) {
          await videoEl.play();
        }
      };

      try {
        const primarySource: string | MediaTrackConstraints = preferredDeviceId
          ? preferredDeviceId
          : { facingMode: 'environment' };
        await qr.start(primarySource, config, handleDecoded, () => {});
        await verifyVideoPlayback();
        if (mountedRef.current) {
          setCameraState('scanning');
        }
      } catch (primaryErr: unknown) {
        try {
          await stopScanner();
          if (!mountedRef.current) return;

          const retryQr = new Html5Qrcode(READER_ELEMENT_ID, {
            formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
            verbose: false,
          });
          scannerRef.current = retryQr;

          const devices = await Html5Qrcode.getCameras();
          if (!devices || devices.length === 0) {
            throw primaryErr instanceof Error ? primaryErr : new Error('NO_CAMERA_DETECTED');
          }
          const preferred =
            devices.find((d) => /back|rear|environment/i.test(d.label)) || devices[0];
          await retryQr.start(preferred.id, config, handleDecoded, () => {});
          await verifyVideoPlayback();
          if (mountedRef.current) {
            setCameraState('scanning');
          }
        } catch (innerErr: unknown) {
          await stopScanner();
          if (!mountedRef.current) return;
          const errName = innerErr instanceof Error ? innerErr.name : '';
          const rawMsg =
            innerErr instanceof Error ? innerErr.message : String(innerErr || '');
          setCameraState('error');
          setCameraError(
            `Scanner failed to render live video (${errName ? `${errName}: ` : ''}${rawMsg || 'unknown error'}). Click Retry Camera to try again.`
          );
        }
      }
    } finally {
      startingRef.current = false;
    }
  }, [onScanSuccess, stopScanner]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const instance = scannerRef.current;
      scannerRef.current = null;
      if (instance) {
        Promise.resolve(instance.stop())
          .catch(() => {})
          .finally(() => {
            try {
              instance.clear();
            } catch {
              // ignore
            }
            releaseAllMediaTracks();
          });
      } else {
        releaseAllMediaTracks();
      }
    };
  }, [releaseAllMediaTracks]);

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      const timer = window.setTimeout(() => {
        if (mountedRef.current) {
          void startScanner();
        }
      }, 120);
      return () => window.clearTimeout(timer);
    }
  }, [autoStart, startScanner]);

  const handleCancelClick = async () => {
    await stopScanner();
    if (onCancel) onCancel();
  };

  return (
    <div className="w-full max-w-lg mx-auto">
      <div className="glass-scanner-card rounded-[28px] overflow-hidden">
        <div
          className="text-white py-3.5 px-5 flex items-center justify-between border-b border-white/35"
          style={{
            background: 'linear-gradient(90deg, #1660C8 0%, #2678EB 55%, #3B8DF6 100%)',
          }}
        >
          <div className="flex items-center space-x-2.5">
            <div className="w-7 h-7 rounded-xl bg-white/20 backdrop-blur-md border border-white/40 flex items-center justify-center shadow-inner">
              <QrCode className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-sm text-white tracking-tight">
              Scan Visitor Checkout Pass
            </span>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={handleCancelClick}
              aria-label="Cancel scanning"
              className="text-sky-100 hover:text-white p-1.5 rounded-xl hover:bg-white/15 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <div className="text-center space-y-1.5">
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#0F1E36] tracking-tight">
              Scan Visitor Checkout Pass
            </h1>
            <p className="text-xs sm:text-sm text-[#475569] leading-relaxed max-w-sm mx-auto">
              Point the camera at the visitor&apos;s active{' '}
              <strong className="text-[#0F1E36]">Digital Visitor Pass Checkout QR</strong>.
            </p>
          </div>

          <div className="relative rounded-[20px] overflow-hidden glass-navy-viewport min-h-[260px] flex items-center justify-center">
            <div id={READER_ELEMENT_ID} className="w-full [&_video]:w-full [&_video]:object-cover" />

            <div className="pointer-events-none absolute inset-4 z-10">
              <span className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-[#38BDF8] rounded-tl-xl shadow-[0_0_12px_rgba(56,189,248,0.65)]" />
              <span className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-[#38BDF8] rounded-tr-xl shadow-[0_0_12px_rgba(56,189,248,0.65)]" />
              <span className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-[#38BDF8] rounded-bl-xl shadow-[0_0_12px_rgba(56,189,248,0.65)]" />
              <span className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-[#38BDF8] rounded-br-xl shadow-[0_0_12px_rgba(56,189,248,0.65)]" />

              {cameraState === 'scanning' && (
                <div className="qr-scan-beam absolute left-3 right-3 top-0 h-0.5 bg-gradient-to-r from-transparent via-[#38BDF8] to-transparent shadow-[0_0_12px_rgba(56,189,248,0.9)]" />
              )}
            </div>

            {cameraState !== 'scanning' && (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white space-y-3.5"
                style={{
                  background:
                    'radial-gradient(circle at 50% 40%, rgba(37, 99, 235, 0.24) 0%, rgba(11, 31, 72, 0.94) 65%, rgba(7, 19, 46, 0.98) 100%)',
                }}
              >
                {cameraState === 'starting' || isVerifying ? (
                  <>
                    <div className="w-14 h-14 rounded-full bg-[#1D4ED8]/35 border border-[#60A5FA]/55 flex items-center justify-center shadow-[0_0_24px_rgba(56,189,248,0.35)]">
                      <Loader2 className="w-7 h-7 text-[#7DD3FC] animate-spin" />
                    </div>
                    <p className="text-sm font-semibold text-sky-100">
                      {isVerifying
                        ? 'Verifying Checkout QR credential...'
                        : startupStage}
                    </p>
                  </>
                ) : cameraState === 'error' ? (
                  <>
                    <div className="w-14 h-14 rounded-full bg-rose-500/20 border border-rose-400/50 flex items-center justify-center text-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.25)]">
                      <CameraOff className="w-7 h-7" />
                    </div>
                    <p className="text-xs sm:text-sm text-rose-100 max-w-xs leading-relaxed font-medium">
                      {cameraError}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="w-14 h-14 rounded-full bg-[#2563EB]/30 border border-[#60A5FA]/60 flex items-center justify-center text-[#93C5FD] shadow-[0_0_24px_rgba(59,130,246,0.45)] backdrop-blur-md">
                      <Camera className="w-7 h-7" />
                    </div>
                    <p className="text-xs sm:text-sm text-sky-100/95 max-w-xs leading-relaxed">
                      Camera is paused. Tap <strong className="text-white">Start Scanner</strong> to grant camera permission and scan a visitor pass QR.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {(externalError || (cameraState !== 'error' && cameraError)) && (
            <div className="bg-rose-50/90 backdrop-blur-md border border-rose-200 rounded-2xl p-3.5 flex items-start gap-2.5 text-left shadow-sm">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-800 font-medium leading-relaxed">
                {externalError || cameraError}
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={startScanner}
              disabled={isVerifying || cameraState === 'scanning' || cameraState === 'starting'}
              className="liquid-btn-primary w-full py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Camera className="w-4 h-4" />
              <span>Start Scanner</span>
            </button>

            <button
              type="button"
              onClick={stopScanner}
              disabled={cameraState !== 'scanning' && cameraState !== 'starting'}
              className="liquid-btn-secondary w-full py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CameraOff className="w-4 h-4 text-[#475569]" />
              <span>Stop Scanner</span>
            </button>

            <button
              type="button"
              onClick={startScanner}
              disabled={isVerifying || cameraState === 'starting'}
              className="liquid-btn-retry w-full py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className="w-4 h-4 text-[#1769D2]" />
              <span>Retry Camera</span>
            </button>
          </div>

          <div className="glass-surface-inner rounded-2xl p-3.5 flex items-start gap-2.5 text-[11px] text-[#475569]">
            <ShieldCheck className="w-4 h-4 text-[#1769D2] shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              Camera permission is used strictly to read the visitor&apos;s opaque{' '}
              <code className="font-mono font-semibold text-[#1769D2]">CPQR.v1.*</code> Checkout QR. Staff verification protects all visitor data.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
