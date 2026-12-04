import React, { useEffect, useRef, useState, useCallback } from 'react';
import jsQR from 'jsqr';
import {
  ScanQrCode,
  X,
  Camera,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';

export interface QrScanRouteResult {
  valid: boolean;
  message?: string;
  screen?: 'register' | 'pass' | 'active-visit' | 'checkout';
  externalRoute?: string;
  visitorId?: string;
}

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onValidScan: (rawPayload: string) => QrScanRouteResult;
}

type ScannerState = 'requesting' | 'scanning' | 'detected' | 'error';

/**
 * Classifies camera initialization failures into clear, actionable messages.
 */
function formatCameraPermissionError(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Camera access requires a secure connection (HTTPS or localhost). Open CampusPass via HTTPS or localhost to use the live QR scanner.';
  }
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'Camera scanning is not supported by this browser. Please use Chrome, Edge, Safari, or Firefox.';
  }

  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    msg.toLowerCase().includes('denied') ||
    msg.toLowerCase().includes('permission')
  ) {
    return 'Camera permission is currently blocked. Allow camera access in your browser site settings, then click Enable Camera Access.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera device was detected on this device. Connect a webcam or open CampusPass on a mobile device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your camera is currently in use by another app or browser tab. Close other video apps and try again.';
  }

  return 'Allow camera access in your browser to scan the CampusPass Check-in QR code.';
}

/**
 * Lightweight Apple-inspired light glassmorphism modal with live WebRTC camera QR scanning
 * via native BarcodeDetector (when available) + jsQR fallback.
 */
export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onValidScan,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const isMountedRef = useRef<boolean>(false);

  const [scannerState, setScannerState] = useState<ScannerState>('requesting');
  const [isVideoReady, setIsVideoReady] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [invalidQrMessage, setInvalidQrMessage] = useState<string | null>(null);
  const [statusLabel, setStatusLabel] = useState<string>('Initializing camera...');

  const stopScanner = useCallback(() => {
    if (scanLoopRef.current !== null) {
      window.clearInterval(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup error
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsVideoReady(false);
  }, []);

  const handleDecodedValue = useCallback(
    (rawValue: string) => {
      const trimmed = rawValue.trim();
      if (!trimmed) return;

      const result = onValidScan(trimmed);
      if (result.valid) {
        stopScanner();
        setInvalidQrMessage(null);
        setScannerState('detected');
        setStatusLabel(result.message || 'QR code verified. Opening check-in...');
      } else {
        setInvalidQrMessage(
          result.message ||
            'Invalid QR code. Please scan an official CampusPass Check-in QR code.'
        );
      }
    },
    [onValidScan, stopScanner]
  );

  const checkVideoReady = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.videoWidth > 0 && video.videoHeight > 0 && video.readyState >= 2) {
      setIsVideoReady(true);
    }
  }, []);

  const startDetectionLoop = useCallback(() => {
    if (scanLoopRef.current !== null) {
      window.clearInterval(scanLoopRef.current);
    }

    type BarcodeDetectorCtor = new (opts: { formats: string[] }) => {
      detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
    };
    const DetectorClass = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
      .BarcodeDetector;
    const nativeDetector = DetectorClass
      ? (() => {
          try {
            return new DetectorClass({ formats: ['qr_code'] });
          } catch {
            return null;
          }
        })()
      : null;

    let busy = false;

    scanLoopRef.current = window.setInterval(async () => {
      if (busy || !isMountedRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      if (video.videoWidth === 0 || video.videoHeight === 0) return;

      setIsVideoReady(true);
      busy = true;
      try {
        // 1. Try native BarcodeDetector first when supported
        if (nativeDetector) {
          const codes = await nativeDetector.detect(video);
          const match = codes.find((c) => c.rawValue && c.rawValue.trim().length > 0);
          if (match?.rawValue) {
            handleDecodedValue(match.rawValue);
            return;
          }
        }

        // 2. Fallback to jsQR canvas frame decoding
        if (!canvasRef.current) {
          canvasRef.current = document.createElement('canvas');
        }
        const canvas = canvasRef.current;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (decoded?.data) {
            handleDecodedValue(decoded.data);
          }
        }
      } catch {
        // Ignore single-frame decode error
      } finally {
        busy = false;
      }
    }, 200);
  }, [handleDecodedValue]);

  const startCamera = useCallback(async () => {
    stopScanner();
    setCameraError(null);
    setInvalidQrMessage(null);
    setIsVideoReady(false);
    setScannerState('requesting');
    setStatusLabel('Requesting camera permission...');

    try {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw new Error('Insecure context');
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('MediaDevices unsupported');
      }

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
        checkVideoReady();
      }

      setScannerState('scanning');
      setStatusLabel('Align QR code within the frame');
      startDetectionLoop();
    } catch (err) {
      if (!isMountedRef.current) return;
      setScannerState('error');
      setCameraError(formatCameraPermissionError(err));
      setStatusLabel('Camera permission needed');
    }
  }, [checkVideoReady, startDetectionLoop, stopScanner]);

  useEffect(() => {
    isMountedRef.current = isOpen;
    if (isOpen) {
      startCamera();
    } else {
      stopScanner();
    }
    return () => {
      isMountedRef.current = false;
      stopScanner();
    };
  }, [isOpen, startCamera, stopScanner]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const showLiveFeed = scannerState === 'scanning' && isVideoReady;
  const showLoadingAnimation =
    scannerState === 'requesting' || (scannerState === 'scanning' && !isVideoReady);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#17243A]/30 backdrop-blur-md animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel-elevated max-w-md w-full p-6 text-[#17243A] relative space-y-4 animate-scaleUp">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/80 pb-3.5">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EAF3FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center">
              <ScanQrCode className="w-5 h-5 stroke-[1.8]" />
            </div>
            <div>
              <h3 id="qr-scanner-modal-title" className="text-base font-semibold text-[#17243A]">
                Scan QR Code
              </h3>
              <p className="text-[11px] text-[#667085]">Point camera at CampusPass gate QR</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="w-8 h-8 rounded-full liquid-btn-secondary text-[#667085] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera Viewfinder */}
        <div className="relative p-2.5 flex items-center justify-center">
          <div className="scanner-corner top-0.5 left-0.5 border-t-2 border-l-2 rounded-tl-xl z-20" />
          <div className="scanner-corner top-0.5 right-0.5 border-t-2 border-r-2 rounded-tr-xl z-20" />
          <div className="scanner-corner bottom-0.5 left-0.5 border-b-2 border-l-2 rounded-bl-xl z-20" />
          <div className="scanner-corner bottom-0.5 right-0.5 border-b-2 border-r-2 rounded-br-xl z-20" />

          <div className="w-full h-[270px] bg-gradient-to-b from-white/90 to-[#EAF3FF]/80 backdrop-blur-xl border border-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] rounded-2xl overflow-hidden relative flex items-center justify-center">
            {/* Live WebRTC Video Feed (hidden cleanly behind light glass until live frames arrive) */}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              onLoadedData={checkVideoReady}
              onPlaying={checkVideoReady}
              className={`w-full h-full object-cover transition-opacity duration-250 ${
                showLiveFeed ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            />

            {/* Live Scanning Beam & Indicator (when video frames are active) */}
            {showLiveFeed && (
              <>
                <div className="absolute inset-x-6 top-6 bottom-6 pointer-events-none overflow-hidden rounded-xl">
                  <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-[#1769D2] to-transparent shadow-[0_0_8px_rgba(23,105,210,0.45)] qr-scan-beam" />
                </div>
                <div className="absolute top-3 left-3 inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full glass-pill text-[11px] font-medium text-[#17243A]">
                  <span className="w-2 h-2 rounded-full bg-[#16A36A] animate-pulse" />
                  <span>Live Camera Active</span>
                </div>
              </>
            )}

            {/* Loading / Camera Startup Light-Blue Glass State */}
            {showLoadingAnimation && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-gradient-to-b from-white/90 to-[#EAF3FF]/85">
                <div className="relative w-16 h-16 rounded-2xl bg-white/85 border border-[#DBEAFE] shadow-[0_6px_20px_rgba(23,105,210,0.08)] flex items-center justify-center overflow-hidden">
                  <ScanQrCode className="w-8 h-8 text-[#1769D2] stroke-[1.7]" />
                  <div className="absolute inset-x-2 top-1 bottom-1 pointer-events-none">
                    <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-[#1769D2] to-transparent qr-scan-beam" />
                  </div>
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#17243A]">Starting QR Scanner...</p>
                  <p className="text-xs text-[#667085] max-w-[235px]">
                    Allow camera access when prompted.
                  </p>
                </div>
              </div>
            )}

            {/* Detected State */}
            {scannerState === 'detected' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-2.5 bg-white/90 backdrop-blur-md">
                <div className="w-12 h-12 rounded-full bg-[#16A36A]/10 border border-[#16A36A]/25 text-[#16A36A] flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-[#17243A]">QR Code Verified</p>
                <p className="text-xs text-[#667085]">{statusLabel}</p>
              </div>
            )}

            {/* Clean White / Light-Blue Camera Permission State */}
            {scannerState === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center space-y-3 bg-gradient-to-b from-white/95 to-[#EAF3FF]/85">
                <div className="w-12 h-12 rounded-2xl bg-[#EAF3FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center shadow-[0_4px_14px_rgba(23,105,210,0.1)]">
                  <Camera className="w-6 h-6 stroke-[1.8]" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#17243A]">Camera Permission Required</p>
                  <p className="text-xs text-[#667085] leading-relaxed max-w-[260px]">
                    {cameraError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-4 py-2 rounded-full liquid-btn-primary text-xs font-semibold inline-flex items-center space-x-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Enable Camera Access</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Instruction Caption */}
        <p className="text-center text-xs text-[#667085] font-medium">
          Align QR code within the frame
        </p>

        {/* Invalid QR Code Feedback Banner */}
        {invalidQrMessage && (
          <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#DC4545] flex items-start justify-between gap-2 animate-fadeIn">
            <div className="flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{invalidQrMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setInvalidQrMessage(null)}
              className="text-[11px] font-semibold underline shrink-0"
            >
              Scan Again
            </button>
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex items-center justify-end gap-2 pt-0.5">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 rounded-full liquid-btn-secondary text-xs font-medium"
          >
            Close Scanner
          </button>
        </div>
      </div>
    </div>
  );
};
