import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  X,
  Camera,
  AlertTriangle,
  RefreshCw,
  Phone,
  CheckCircle2,
  Sparkles,
  Zap,
  ShieldCheck,
  SwitchCamera
} from 'lucide-react';
import { validateCheckoutQr } from '../utils/qrValidator';
import { generateCommonCheckoutQrUrl } from '../utils/qrUrlService';

interface QrCameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSuccess: (decodedText: string) => void;
  onSwitchToOtp: () => void;
}

export const QrCameraScannerModal: React.FC<QrCameraScannerModalProps> = ({
  isOpen,
  onClose,
  onScanSuccess,
  onSwitchToOtp,
}) => {
  const scannerContainerId = 'campuspass-qr-reader';
  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);

  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [scannedFeedback, setScannedFeedback] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  // Stop camera when closing
  const stopCamera = async () => {
    if (html5QrCodeRef.current) {
      try {
        if (html5QrCodeRef.current.isScanning) {
          await html5QrCodeRef.current.stop();
        }
        await html5QrCodeRef.current.clear();
      } catch (err) {
        console.warn('Error stopping camera scanner:', err);
      } finally {
        html5QrCodeRef.current = null;
      }
    }
  };

  useEffect(() => {
    let isMounted = true;

    if (!isOpen) {
      stopCamera();
      setHasPermission(null);
      setErrorMessage(null);
      setScannedFeedback(null);
      return;
    }

    const startScanner = async () => {
      setIsInitializing(true);
      setErrorMessage(null);

      // Clean up previous instance if any
      await stopCamera();

      try {
        const scanner = new Html5Qrcode(scannerContainerId, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        html5QrCodeRef.current = scanner;

        // Determine best available camera device
        let cameraConfig: string | MediaTrackConstraints = { facingMode };
        try {
          const devices = await Html5Qrcode.getCameras();
          if (devices && devices.length > 0) {
            const preferred = devices.find((d) => {
              const label = (d.label || '').toLowerCase();
              return facingMode === 'environment'
                ? label.includes('back') || label.includes('rear') || label.includes('environment')
                : label.includes('front') || label.includes('user') || label.includes('selfie');
            });
            cameraConfig = preferred ? preferred.id : devices[0].id;
          }
        } catch {
          cameraConfig = { facingMode };
        }

        await scanner.start(
          cameraConfig,
          {
            fps: 15,
            qrbox: (viewfinderWidth, viewfinderHeight) => {
              const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
              const edge = Math.max(180, Math.floor(minEdge * 0.75));
              return { width: edge, height: edge };
            },
            aspectRatio: 1.0,
          },
          (decodedText) => {
            // Success Callback
            if (!isMounted) return;

            // Validate QR content
            const validation = validateCheckoutQr(decodedText);
            if (validation.isValid) {
              setScannedFeedback('CampusPass Checkout QR verified!');
              setTimeout(async () => {
                await stopCamera();
                onScanSuccess(decodedText);
              }, 400);
            } else {
              setErrorMessage('This is not a valid CampusPass Checkout QR.');
            }
          },
          () => {
            // Frame reading progress
          }
        );

        if (isMounted) {
          setHasPermission(true);
          setIsInitializing(false);
        }
      } catch (err: unknown) {
        console.error('Camera initialization error:', err);
        if (isMounted) {
          setHasPermission(false);
          setIsInitializing(false);
          const errString = String(err).toLowerCase();
          if (
            errString.includes('permission') ||
            errString.includes('notallowederror') ||
            errString.includes('denied')
          ) {
            setErrorMessage(
              'Camera access is needed to scan the Checkout QR. You can also verify using your registered phone number.'
            );
          } else {
            setErrorMessage(
              'Unable to access camera on this device. You can verify using your registered phone number.'
            );
          }
        }
      }
    };

    // Small delay to ensure DOM element is mounted
    const timer = setTimeout(() => {
      startScanner();
    }, 150);

    return () => {
      isMounted = false;
      clearTimeout(timer);
      stopCamera();
    };
  }, [isOpen, facingMode]);

  const handleToggleCamera = () => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
      <div
        className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-purple-100 flex flex-col"
        style={{ maxHeight: '92vh' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-purple-100 bg-gradient-to-r from-purple-50 to-indigo-50">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-sm">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Scan Campus Checkout QR</h3>
              <p className="text-[11px] text-purple-700">Point at gate checkout display</p>
            </div>
          </div>
          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-white text-slate-400 hover:text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors"
            title="Close scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 flex flex-col items-center">
          {/* Target Instruction */}
          <div className="w-full text-center mb-3">
            <p className="text-xs sm:text-sm font-semibold text-slate-800">
              Point your camera at the CampusPass Checkout QR displayed at the exit gate.
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Hold your camera steady over the signboard QR code to automatically read your pass.
            </p>
          </div>

          {/* Camera Viewfinder Box */}
          <div className="relative w-full aspect-square max-w-[280px] sm:max-w-[300px] bg-slate-900 rounded-2xl overflow-hidden shadow-inner flex items-center justify-center border-2 border-purple-200">
            {/* The html5-qrcode element */}
            <div id={scannerContainerId} className="w-full h-full object-cover" />

            {/* Viewfinder Target Framing Corners */}
            {hasPermission && !errorMessage && !isInitializing && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                {/* 4 Corner Markers */}
                <div className="w-48 h-48 relative">
                  <span className="absolute top-0 left-0 w-6 h-6 border-t-4 border-l-4 border-purple-400 rounded-tl-lg" />
                  <span className="absolute top-0 right-0 w-6 h-6 border-t-4 border-r-4 border-purple-400 rounded-tr-lg" />
                  <span className="absolute bottom-0 left-0 w-6 h-6 border-b-4 border-l-4 border-purple-400 rounded-bl-lg" />
                  <span className="absolute bottom-0 right-0 w-6 h-6 border-b-4 border-r-4 border-purple-400 rounded-br-lg" />

                  {/* Animated Scanning Beam Laser */}
                  <div
                    className="absolute left-1 right-1 h-0.5 bg-gradient-to-r from-transparent via-purple-400 to-transparent shadow-[0_0_8px_rgba(192,132,252,0.8)] animate-pulse"
                    style={{
                      animation: 'scanLaser 2.2s ease-in-out infinite alternate',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Initializing Spinner */}
            {isInitializing && (
              <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center text-white p-4 text-center">
                <RefreshCw className="w-8 h-8 text-purple-400 animate-spin mb-2" />
                <p className="text-xs font-medium text-slate-200">Starting camera...</p>
                <p className="text-[10px] text-slate-400 mt-1">Please allow camera permissions</p>
              </div>
            )}

            {/* Success Feedback Overlay */}
            {scannedFeedback && (
              <div className="absolute inset-0 bg-purple-900/90 flex flex-col items-center justify-center text-white p-4 text-center animate-fade-in z-20">
                <div className="w-12 h-12 rounded-full bg-emerald-500 text-white flex items-center justify-center mb-2 shadow-lg">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <p className="text-sm font-bold text-white">{scannedFeedback}</p>
                <p className="text-xs text-purple-200 mt-1">Identifying visitor pass...</p>
              </div>
            )}

            {/* Error / Permission Denied Overlay */}
            {hasPermission === false && (
              <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center text-white p-5 text-center z-10">
                <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mb-3">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <p className="text-xs font-semibold text-rose-200 leading-relaxed mb-3">
                  {errorMessage ||
                    'Camera access is needed to scan the Checkout QR. You can also verify using your registered phone number.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onClose();
                    onSwitchToOtp();
                  }}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold shadow-md flex items-center space-x-1.5 transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Verify with Phone OTP</span>
                </button>
              </div>
            )}
          </div>

          {/* Invalid QR Error Notice */}
          {errorMessage && hasPermission !== false && (
            <div className="w-full mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start space-x-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold">{errorMessage}</p>
                <p className="text-[11px] text-rose-600 mt-0.5">
                  Please scan the official CampusPass Checkout QR on the gate signboard.
                </p>
              </div>
            </div>
          )}

          {/* Camera Controls */}
          {hasPermission && (
            <div className="flex items-center justify-center w-full mt-3 px-2">
              <button
                type="button"
                onClick={handleToggleCamera}
                className="flex items-center space-x-1.5 text-xs font-semibold text-slate-700 hover:text-purple-700 py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-purple-50 transition-colors"
              >
                <SwitchCamera className="w-4 h-4 text-purple-600" />
                <span>Switch Camera</span>
              </button>
            </div>
          )}
        </div>

        {/* Modal Footer: Can't scan fallback */}
        <div className="px-5 py-3 border-t border-purple-100 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
          <span className="text-[11px] text-slate-500">Having trouble with camera?</span>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
              onSwitchToOtp();
            }}
            className="text-purple-700 hover:text-purple-900 font-semibold flex items-center space-x-1 hover:underline text-xs"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Verify with Phone OTP</span>
          </button>
        </div>
      </div>

      <style>{`
        @keyframes scanLaser {
          0% { top: 4px; }
          100% { top: 184px; }
        }
      `}</style>
    </div>
  );
};

