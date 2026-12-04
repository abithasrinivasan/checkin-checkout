import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, CheckCircle2, AlertTriangle, RefreshCw, Eye, ShieldAlert, Sparkles, UserCheck, ShieldCheck, Lock, Smartphone } from 'lucide-react';
import { FaceDetectionService, FaceDetectionResult } from '../services/faceDetection';

interface FaceScannerProps {
  memberName: string;
  visitorId: string;
  isLeader?: boolean;
  existingFacesHashes?: Record<string, string>; // visitorId -> hash
  onScanSuccess: (dataUrl: string, hash: string, confidence: number) => void;
  onManualOverride?: () => void;
}

export const FaceScanner: React.FC<FaceScannerProps> = ({
  memberName,
  visitorId,
  isLeader = false,
  existingFacesHashes = {},
  onScanSuccess,
  onManualOverride,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const guideCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSimulatedMode, setIsSimulatedMode] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(true);
  const [detectionState, setDetectionState] = useState<FaceDetectionResult>({
    faceDetected: false,
    faceCount: 0,
    message: 'Initializing camera sensor...',
    confidence: 0,
    isNativeDetector: false,
  });

  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  // Start Camera with resilient fallback constraints
  const startCamera = useCallback(async () => {
    setErrorMessage(null);
    setDuplicateWarning(null);
    setIsSimulatedMode(false);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera API requires a secure context (https or localhost).');
      }

      let stream: MediaStream | null = null;

      // Attempt 1: Front camera (mobile / smartphone ideal)
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (e1) {
        // Attempt 2: Generic video device (works on desktop laptops / webcams)
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        } catch (e2) {
          throw e2;
        }
      }

      if (stream) {
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setHasPermission(true);
        setIsAnalyzing(true);
      }
    } catch (err: unknown) {
      console.warn('Camera error:', err);
      setHasPermission(false);
      const msg = err instanceof Error ? err.message : 'Unable to access camera.';
      
      if (msg.includes('NotAllowedError') || msg.includes('Permission denied')) {
        setErrorMessage('Camera access was blocked by your browser. Please allow permission using the browser address bar icon or switch to the Demo Face Simulator below.');
      } else if (msg.includes('NotFoundError') || msg.includes('DevicesNotFoundError')) {
        setErrorMessage('No physical camera or webcam was found on this device. Please use the Demo Face Simulator.');
      } else if (msg.includes('NotReadableError') || msg.includes('TrackStartError')) {
        setErrorMessage('Your camera is currently in use by another application (e.g. Zoom, Teams). Please close it or use the Demo Face Simulator.');
      } else {
        setErrorMessage('Could not open camera stream. You can enable Demo Face Simulator to continue testing.');
      }
    }
  }, []);

  // Stop Camera
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    startCamera();
    return () => {
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  // Periodic Face Detection Loop
  useEffect(() => {
    if (isSimulatedMode) {
      setDetectionState({
        faceDetected: true,
        faceCount: 1,
        message: '1 Face Detected (Simulated Camera Active)',
        confidence: 0.95,
        isNativeDetector: false,
      });
      return;
    }

    if (!hasPermission || !isAnalyzing || capturedImage) return;

    let isMounted = true;
    const interval = setInterval(async () => {
      if (videoRef.current && guideCanvasRef.current && videoRef.current.readyState >= 2) {
        const result = await FaceDetectionService.detectFace(videoRef.current, guideCanvasRef.current);
        if (isMounted) {
          setDetectionState(result);
        }
      }
    }, 400);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [hasPermission, isAnalyzing, capturedImage, isSimulatedMode]);

  // Audio tone feedback
  const playScanBeep = () => {
    try {
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    } catch {
      // Audio not permitted
    }
  };

  // Switch to Simulated Face Camera
  const handleEnableSimulatedCamera = () => {
    stopCamera();
    setIsSimulatedMode(true);
    setHasPermission(true);
    setErrorMessage(null);
    setDetectionState({
      faceDetected: true,
      faceCount: 1,
      message: 'Single Face Detected within frame (Demo Mode)',
      confidence: 0.96,
      isNativeDetector: false,
    });
  };

  // Perform Scan
  const handleScanFace = async () => {
    setIsProcessing(true);
    setDuplicateWarning(null);

    let dataUrl = '';

    if (isSimulatedMode) {
      // Generate realistic canvas snapshot of simulated face
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        // Gradient background
        const grad = ctx.createLinearGradient(0, 0, 480, 480);
        grad.addColorStop(0, '#1e293b');
        grad.addColorStop(1, '#0f172a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 480, 480);

        // Head shape
        ctx.fillStyle = '#fbcfe8';
        ctx.beginPath();
        ctx.ellipse(240, 220, 110, 140, 0, 0, Math.PI * 2);
        ctx.fill();

        // Eyes
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(200, 200, 12, 0, Math.PI * 2);
        ctx.arc(280, 200, 12, 0, Math.PI * 2);
        ctx.fill();

        // Smile
        ctx.strokeStyle = '#991b1b';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(240, 250, 40, 0.2, Math.PI - 0.2);
        ctx.stroke();

        // Label
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(memberName, 240, 400);
        ctx.font = '14px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(visitorId, 240, 430);

        dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      }
    } else if (videoRef.current) {
      dataUrl = FaceDetectionService.captureSnapshot(videoRef.current);
    }

    if (!dataUrl) {
      setIsProcessing(false);
      return;
    }

    playScanBeep();

    const hash = await FaceDetectionService.computeImageHash(dataUrl);

    // Duplicate check
    let duplicateMemberId: string | null = null;
    for (const [otherVisitorId, otherHash] of Object.entries(existingFacesHashes)) {
      if (otherVisitorId !== visitorId && FaceDetectionService.isDuplicateFace(hash, otherHash)) {
        duplicateMemberId = otherVisitorId;
        break;
      }
    }

    if (duplicateMemberId) {
      setDuplicateWarning(
        `Security Alert: This face strongly matches an existing scanned group member (${duplicateMemberId}). To maintain campus security integrity, one person cannot be registered as multiple members without supervisor authorization.`
      );
      setCapturedImage(dataUrl);
      setIsProcessing(false);
      return;
    }

    setCapturedImage(dataUrl);
    setIsProcessing(false);
    onScanSuccess(dataUrl, hash, detectionState.confidence || 0.94);
  };

  const handleRetake = () => {
    setCapturedImage(null);
    setDuplicateWarning(null);
    setIsAnalyzing(true);
    if (!isSimulatedMode) {
      startCamera();
    }
  };

  const handleManualVerificationFallback = () => {
    // Generate an official manual bypass record badge
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 480, 480);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MANUAL ID VERIFIED', 240, 200);
      ctx.font = '16px sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(memberName, 240, 240);
      ctx.font = '14px monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(visitorId, 240, 270);
      ctx.fillStyle = '#10b981';
      ctx.fillText('Physical ID Inspected by Security', 240, 310);
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

    setCapturedImage(dataUrl);
    if (onManualOverride) {
      onManualOverride();
    }
    onScanSuccess(dataUrl, 'MANUAL_OVERRIDE_' + Date.now(), 1.0);
  };

  return (
    <div className="apple-glass-card overflow-hidden text-[#17243A]">
      {/* Header bar */}
      <div className="bg-white/90 px-5 py-3.5 border-b border-[#E5EAF2] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#1769D2]">
            <Camera className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-[#17243A] flex items-center space-x-2">
              <span>Scanning: {memberName}</span>
              {isLeader && (
                <span className="text-[10px] uppercase font-semibold tracking-wider px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1769D2] border border-[#DBEAFE]">
                  Team Leader
                </span>
              )}
            </h3>
            <p className="text-xs text-[#667085] font-mono">Visitor ID: {visitorId}</p>
          </div>
        </div>

        {/* Action Toggle to Demo Simulator */}
        <div className="flex items-center space-x-2">
          <button
            onClick={isSimulatedMode ? startCamera : handleEnableSimulatedCamera}
            className="px-3 py-1 rounded-full bg-white hover:bg-[#F5F8FC] text-[11px] font-medium text-[#1769D2] border border-[#E5EAF2] transition-colors flex items-center space-x-1"
            title="Toggle between physical camera and simulated face"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{isSimulatedMode ? 'Try Real Camera' : 'Use Demo Simulator'}</span>
          </button>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-[#F5F8FC] text-[#667085] border border-[#E5EAF2]">
            Visual Verification
          </span>
        </div>
      </div>

      {/* Main Camera Viewport */}
      <div className="relative bg-[#F5F8FC] aspect-[4/3] sm:aspect-video flex items-center justify-center overflow-hidden">
        <canvas ref={guideCanvasRef} className="hidden" />

        {!capturedImage && !isSimulatedMode && (
          <video
            ref={videoRef}
            playsInline
            muted
            className="absolute inset-0 w-full h-full object-cover transform scale-x-[-1]"
          />
        )}

        {!capturedImage && isSimulatedMode && (
          <div className="absolute inset-0 bg-[#F5F8FC] flex flex-col items-center justify-center">
            <div className="relative w-40 h-40 rounded-full bg-white border-2 border-[#60A5FA] flex items-center justify-center shadow-sm">
              <div className="w-24 h-24 rounded-full bg-[#EFF6FF] flex items-center justify-center">
                <UserCheck className="w-14 h-14 text-[#1769D2]" />
              </div>
            </div>
            <div className="mt-4 text-center">
              <span className="text-sm font-semibold text-[#17243A] block">{memberName}</span>
              <span className="text-xs text-[#667085] font-mono">Demo Verification Simulation</span>
            </div>
          </div>
        )}

        {capturedImage && (
          <img
            src={capturedImage}
            alt="Scanned Face"
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        {hasPermission === false && !isSimulatedMode && (
          <div className="absolute inset-0 bg-white/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-20 overflow-y-auto">
            <div className="w-12 h-12 rounded-full bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center text-[#DC4545] mb-3 shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h4 className="text-base font-semibold text-[#17243A] mb-1">Camera Permission Required</h4>
            <p className="text-xs text-[#667085] max-w-md mb-4 leading-relaxed">
              {errorMessage}
            </p>

            <div className="bg-[#F5F8FC] border border-[#E5EAF2] rounded-xl p-3 text-left max-w-md w-full mb-5 text-[11px] text-[#667085] space-y-1.5">
              <p className="font-semibold text-[#17243A] flex items-center space-x-1">
                <Lock className="w-3.5 h-3.5 text-[#1769D2]" />
                <span>How to Allow Camera Access:</span>
              </p>
              <ol className="list-decimal list-inside space-y-1">
                <li>Click the site settings icon in your address bar.</li>
                <li>Set <strong>Camera</strong> permission to <span className="text-[#16A36A] font-semibold">Allow</span>.</li>
                <li>Click <strong>Retry Camera</strong> below or use the Demo Simulator.</li>
              </ol>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                onClick={handleEnableSimulatedCamera}
                className="px-4 py-2 rounded-full liquid-btn-primary text-xs font-semibold flex items-center space-x-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Use Demo Simulator</span>
              </button>
              <button
                onClick={startCamera}
                className="px-4 py-2 rounded-full liquid-btn-secondary text-xs font-medium flex items-center space-x-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Camera</span>
              </button>
              <button
                onClick={handleManualVerificationFallback}
                className="px-4 py-2 rounded-full liquid-btn-secondary text-xs font-medium"
              >
                Manual Override
              </button>
            </div>
          </div>
        )}

        {!capturedImage && hasPermission && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
            <div className={`relative w-56 sm:w-64 h-72 sm:h-80 rounded-[50%] border-2 transition-colors duration-300 flex items-center justify-center shadow-[0_0_0_9999px_rgba(23,36,58,0.38)] ${
              detectionState.faceCount === 1
                ? 'border-[#16A36A]'
                : detectionState.faceCount > 1
                ? 'border-[#DC4545]'
                : 'border-[#60A5FA]'
            }`}>
              <div className="opacity-30 flex flex-col items-center">
                <Eye className="w-12 h-12 text-white" />
              </div>
            </div>

            <div className="mt-4 px-4 py-1.5 rounded-full bg-white/90 border border-[#E5EAF2] text-xs font-medium backdrop-blur-md shadow-sm flex items-center space-x-2">
              {detectionState.faceCount === 1 ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#16A36A]" />
                  <span className="text-[#16A36A] font-semibold">1 Face Detected &bull; Ready to Scan</span>
                </>
              ) : detectionState.faceCount > 1 ? (
                <>
                  <AlertTriangle className="w-4 h-4 text-[#DC4545]" />
                  <span className="text-[#DC4545] font-semibold">Multiple Faces &bull; Only 1 Allowed</span>
                </>
              ) : (
                <>
                  <div className="w-2 h-2 rounded-full bg-[#1769D2]" />
                  <span className="text-[#17243A]">Position face inside the frame</span>
                </>
              )}
            </div>
          </div>
        )}

        {capturedImage && !duplicateWarning && (
          <div className="absolute inset-0 bg-white/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center z-10 animate-fadeIn">
            <div className="w-14 h-14 rounded-full bg-[#16A36A]/10 border border-[#16A36A]/25 flex items-center justify-center text-[#16A36A] mb-3">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h4 className="text-lg font-bold text-[#17243A] mb-1">Photo Captured</h4>
            <p className="text-xs text-[#667085] max-w-sm mb-2">
              Visual snapshot attached to visitor record:
            </p>
            <div className="bg-[#F5F8FC] border border-[#E5EAF2] px-4 py-1.5 rounded-full text-xs font-mono text-[#1769D2] mb-4">
              {memberName} &bull; {visitorId}
            </div>
            <button
              onClick={handleRetake}
              className="px-4 py-2 rounded-full liquid-btn-secondary text-xs font-medium flex items-center space-x-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retake Photo</span>
            </button>
          </div>
        )}

        {duplicateWarning && (
          <div className="absolute inset-0 bg-white/95 flex flex-col items-center justify-center p-6 text-center z-20">
            <div className="w-12 h-12 rounded-full bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-center text-[#DC4545] mb-3">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h4 className="text-base font-semibold text-[#DC4545] mb-2">Duplicate Face Detected</h4>
            <p className="text-xs text-[#667085] max-w-md mb-5 leading-relaxed">
              {duplicateWarning}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                onClick={handleRetake}
                className="px-4 py-2 rounded-full liquid-btn-primary text-xs font-semibold flex items-center justify-center space-x-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retake Photo</span>
              </button>
              <button
                onClick={() => {
                  if (capturedImage) {
                    setDuplicateWarning(null);
                    onScanSuccess(capturedImage, 'OVERRIDE_' + Date.now(), 0.85);
                  }
                }}
                className="px-4 py-2 rounded-full liquid-btn-secondary text-xs font-medium"
              >
                Supervisor Override
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Control bar */}
      <div className="bg-white/90 px-5 py-4 border-t border-[#E5EAF2] flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center space-x-2 text-xs text-[#667085]">
          <Sparkles className="w-4 h-4 text-[#1769D2]" />
          <span>{isSimulatedMode ? 'Demo Simulator Feed Active' : 'Single-face camera verification active'}</span>
        </div>

        <div className="flex items-center space-x-2.5 w-full sm:w-auto">
          {!capturedImage && (
            <>
              <button
                onClick={handleManualVerificationFallback}
                className="px-4 py-2 rounded-full liquid-btn-secondary text-xs font-medium"
              >
                Manual Bypass
              </button>
              <button
                onClick={handleScanFace}
                disabled={isProcessing || (!hasPermission && !isSimulatedMode) || detectionState.faceCount > 1}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center space-x-2 px-5 py-2.5 rounded-full font-semibold text-sm transition-all ${
                  detectionState.faceCount === 1
                    ? 'liquid-btn-primary'
                    : 'bg-[#F5F8FC] text-[#98A2B3] cursor-not-allowed border border-[#E5EAF2]'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>{isProcessing ? 'Processing...' : 'Capture Photo'}</span>
              </button>
            </>
          )}

          {capturedImage && (
            <div className="flex items-center space-x-2 text-[#16A36A] text-xs font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>Photo record attached</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
