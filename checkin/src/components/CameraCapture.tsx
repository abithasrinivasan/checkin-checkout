import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, RefreshCw, AlertCircle, CheckCircle2, ArrowRight, Video, VideoOff, Loader2, ShieldCheck, Lock } from 'lucide-react';
import { Button, Alert, Badge, Spinner } from './ui';

export interface CameraCaptureProps {
  onCapture: (dataUrl: string, blob?: Blob) => void;
  onConfirm?: (dataUrl: string, blob?: Blob) => void;
  onBypass?: () => void;
  onContinue?: () => void;
  existingPhoto?: string | null;
  visitorName?: string;
  autoStart?: boolean;
  allowSkip?: boolean;
}

type CameraStatus = 'idle' | 'requesting' | 'active' | 'error';

/**
 * Classifies MediaDevices / getUserMedia errors into clear, actionable user messages.
 */
function classifyCameraError(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Camera access requires a secure context (HTTPS or localhost). Modern web browsers restrict device camera access on plain HTTP connections to protect privacy. Please access CampusPass via HTTPS or on localhost.';
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return 'The Camera API (navigator.mediaDevices.getUserMedia) is not supported by this browser. Please use a modern browser such as Chrome, Safari, Edge, or Firefox.';
  }

  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || message.includes('denied') || message.includes('dismissed')) {
    return 'Camera permission was denied. Please allow camera access in your browser address bar (site settings / permissions) and click "Retry Camera Access".';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || message.includes('not found')) {
    return 'No camera device was detected on this device. Please connect or enable your camera hardware and click "Retry Camera Access".';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || message.includes('in use') || message.includes('could not start')) {
    return 'The camera is currently in use by another application or tab. Please close any other video applications and click "Retry Camera Access".';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'The requested camera resolution was not supported by your hardware. Retrying with default device settings...';
  }
  if (name === 'SecurityError') {
    return 'Camera access was blocked by browser security policy. Please ensure the page is loaded over HTTPS or localhost.';
  }
  if (name === 'AbortError') {
    return 'Camera initialization was interrupted. Please click "Retry Camera Access".';
  }

  return `Camera initialization error (${message || 'Hardware failure'}). Please ensure camera permissions are granted and click "Retry Camera Access".`;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  onConfirm,
  onBypass,
  onContinue,
  existingPhoto,
  visitorName = 'Visitor',
  autoStart = true,
  allowSkip = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isVideoReady, setIsVideoReady] = useState<boolean>(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(existingPhoto || null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(existingPhoto || null);
  const [isConfirmed, setIsConfirmed] = useState<boolean>(Boolean(existingPhoto));

  // Stop active camera stream and release all hardware tracks immediately
  const stopAllTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {
          console.warn('[CameraCapture] Error stopping track:', e);
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsVideoReady(false);
    setCameraStatus('idle');
  }, []);

  // Check if video element is ready to capture
  const checkVideoReady = useCallback(() => {
    const video = videoRef.current;
    if (!video) {
      setIsVideoReady(false);
      return;
    }
    const hasDimensions = video.videoWidth > 0 && video.videoHeight > 0;
    const hasData = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA; // readyState >= 2
    const isPlaying = !video.paused && !video.ended;

    if (hasDimensions && hasData && isPlaying) {
      setIsVideoReady(true);
    }
  }, []);

  // Request camera and initialize live video stream
  const startCamera = useCallback(async () => {
    setErrorMessage(null);
    setCameraStatus('requesting');
    setIsVideoReady(false);

    // Stop existing stream if any
    stopAllTracks();

    try {
      if (typeof window !== 'undefined' && !window.isSecureContext) {
        throw new Error('Camera access requires a secure context (HTTPS or localhost). Please open CampusPass via HTTPS.');
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('Camera API (navigator.mediaDevices.getUserMedia) is not supported by this browser.');
      }

      let stream: MediaStream | null = null;

      // Primary attempt: Front-facing camera with ideal portrait/square dimensions
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 1280, min: 480 },
            height: { ideal: 720, min: 480 },
          },
          audio: false,
        });
      } catch (err1) {
        console.info('[CameraCapture] Front-facing constraint failed, falling back to default camera:', err1);
        // Fallback attempt: Any available video device
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (!stream) {
        throw new Error('No video stream was returned from the camera device.');
      }

      streamRef.current = stream;
      setCameraStatus('active');

      // Attach stream to video element if already mounted
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch((playErr) => {
          console.warn('[CameraCapture] Autoplay was prevented by browser policy; awaiting gesture:', playErr);
        });
      }
    } catch (err: unknown) {
      console.warn('[CameraCapture] Camera initialization error:', err);
      const userMessage = classifyCameraError(err);
      setErrorMessage(userMessage);
      setCameraStatus('error');
      setIsVideoReady(false);
      stopAllTracks();
    }
  }, [stopAllTracks]);

  // Callback ref: Guarantees stream is attached reliably whenever the <video> element mounts
  const setVideoRef = useCallback((element: HTMLVideoElement | null) => {
    videoRef.current = element;
    if (element && streamRef.current) {
      if (element.srcObject !== streamRef.current) {
        element.srcObject = streamRef.current;
      }
      element.play().catch((err) => {
        console.warn('[CameraCapture] Video play interrupted or requires user gesture:', err);
      });
    }
  }, []);

  // Auto-start camera when component mounts if requested, in secure context, and no existing photo
  useEffect(() => {
    if (autoStart && !existingPhoto) {
      if (typeof window !== 'undefined' && window.isSecureContext && typeof navigator?.mediaDevices?.getUserMedia === 'function') {
        startCamera();
      }
    }

    // Stop all tracks when user navigates away or component unmounts
    const handleBeforeUnload = () => {
      stopAllTracks();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      stopAllTracks();
    };
  }, [autoStart, existingPhoto, startCamera, stopAllTracks]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Capture frame from active video stream to a JPEG Blob
  const handleSnap = () => {
    const video = videoRef.current;
    if (!video) {
      setErrorMessage('Camera video feed is not available.');
      return;
    }

    // Verify stream track is live
    const activeTrack = streamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    if (!activeTrack) {
      setErrorMessage('Camera stream is no longer active. Please restart the camera.');
      return;
    }

    // Validate video dimensions and readyState
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height || width <= 0 || height <= 0 || video.readyState < 2) {
      setErrorMessage('Camera stream has not finished rendering frames. Please wait a moment and try again.');
      return;
    }

    if (video.paused || video.ended) {
      setErrorMessage('Video stream is paused. Please resume the camera before capturing.');
      return;
    }

    try {
      const canvas = document.createElement('canvas');
      const targetSize = 512;
      canvas.width = targetSize;
      canvas.height = targetSize;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setErrorMessage('Failed to initialize 2D canvas context for capture.');
        return;
      }

      // Center-crop square from video to avoid stretching
      const minDim = Math.min(width, height);
      const startX = (width - minDim) / 2;
      const startY = (height - minDim) / 2;

      // Flip horizontally to match the mirrored front-facing viewfinder
      ctx.translate(targetSize, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, startX, startY, minDim, minDim, 0, 0, targetSize, targetSize);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      // Validate that captured image is not empty or completely black
      const sample = ctx.getImageData(0, 0, targetSize, targetSize);
      let nonDarkPixels = 0;
      // Sample every 40th pixel across the image
      for (let i = 0; i < sample.data.length; i += 40) {
        const r = sample.data[i];
        const g = sample.data[i + 1];
        const b = sample.data[i + 2];
        if (r > 15 || g > 15 || b > 15) {
          nonDarkPixels++;
        }
      }

      if (nonDarkPixels < 20) {
        setErrorMessage('Captured image appears completely black or dark. Please ensure the camera lens is uncovered, properly illuminated, and retry.');
        return;
      }

      // Generate JPEG Blob
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size === 0) {
            setErrorMessage('Failed to generate image Blob from camera stream.');
            return;
          }

          const objectUrl = URL.createObjectURL(blob);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.92);

          // Stop all camera tracks immediately upon capture to release hardware
          stopAllTracks();

          setCapturedBlob(blob);
          setPreviewUrl(objectUrl);
          setCapturedDataUrl(dataUrl);
          setIsConfirmed(false);
          setErrorMessage(null);
        },
        'image/jpeg',
        0.92
      );
    } catch (captureErr) {
      console.error('[CameraCapture] Capture exception:', captureErr);
      setErrorMessage('An unexpected error occurred while capturing the photo.');
    }
  };

  // Handle native device camera capture via file input (works reliably over HTTP and on mobile)
  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const dataUrl = readerEvent.target?.result as string;
      if (!dataUrl) return;

      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const targetSize = 512;
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const minDim = Math.min(img.width, img.height);
        const startX = (img.width - minDim) / 2;
        const startY = (img.height - minDim) / 2;
        ctx.drawImage(img, startX, startY, minDim, minDim, 0, 0, targetSize, targetSize);

        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size === 0) return;
            const objectUrl = URL.createObjectURL(blob);
            const finalDataUrl = canvas.toDataURL('image/jpeg', 0.92);
            stopAllTracks();
            setCapturedBlob(blob);
            setPreviewUrl(objectUrl);
            setCapturedDataUrl(finalDataUrl);
            setIsConfirmed(false);
            setErrorMessage(null);
          },
          'image/jpeg',
          0.92
        );
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Handle Retake: clean up and restart live camera
  const handleRetake = () => {
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setCapturedBlob(null);
    setCapturedDataUrl(null);
    setIsConfirmed(false);
    setErrorMessage(null);
    onCapture('');
    stopAllTracks();
    startCamera();
  };

  // Handle Confirm: confirm the photo and notify parent callbacks
  const handleConfirm = () => {
    stopAllTracks();
    setIsConfirmed(true);

    const finalUrl = capturedDataUrl || previewUrl || '';
    onCapture(finalUrl, capturedBlob || undefined);
    if (onConfirm) {
      onConfirm(finalUrl, capturedBlob || undefined);
    }
    if (onContinue) {
      onContinue();
    }
  };

  return (
    <div className="w-full flex flex-col items-center">
      {/* 1. Preview Captured Photo State (with Retake & Confirm options) */}
      {previewUrl ? (
        <div className="w-full max-w-sm flex flex-col items-center p-6 bg-white rounded-2xl border border-[#E5EAF2] shadow-[0_8px_24px_rgba(30,60,100,0.06)] text-center space-y-4">
          <div className="relative w-44 h-44 rounded-2xl overflow-hidden border-2 border-[#16A36A] bg-[#F5F8FC]">
            <img
              src={previewUrl}
              alt="Captured visitor face"
              className="w-full h-full object-cover"
            />
            <div className="absolute bottom-2 right-2 bg-[#16A36A] text-white p-1.5 rounded-full shadow-sm">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>

          <div>
            <Badge variant="success" size="sm" dot className="mb-1.5">
              {isConfirmed ? 'Photo Confirmed' : 'Photo Captured • Ready for Confirmation'}
            </Badge>
            <h4 className="font-semibold text-[#17243A] text-base">{visitorName}</h4>
            <p className="text-xs text-[#667085] mt-0.5">
              Visual identity snapshot for gate verification.
            </p>
          </div>

          {/* Privacy & Compliance Notice */}
          <div className="w-full p-2.5 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] text-[#17243A] text-left flex items-start space-x-2">
            <Lock className="w-3.5 h-3.5 text-[#1769D2] mt-0.5 shrink-0" />
            <span>
              Security Notice: Human visual verification only. No automated biometric facial recognition is performed.
            </span>
          </div>

          {/* Retake and Confirm Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center gap-3 w-full pt-1">
            <Button
              variant="outline"
              size="md"
              leftIcon={<RefreshCw className="w-4 h-4" />}
              className="w-full sm:flex-1 rounded-full"
              onClick={handleRetake}
            >
              Retake Photo
            </Button>

            {!isConfirmed ? (
              <Button
                variant="primary"
                size="md"
                leftIcon={<CheckCircle2 className="w-4 h-4" />}
                className="w-full sm:flex-1 rounded-full"
                onClick={handleConfirm}
              >
                Confirm Photo
              </Button>
            ) : onContinue ? (
              <Button
                variant="primary"
                size="md"
                rightIcon={<ArrowRight className="w-4 h-4" />}
                className="w-full sm:flex-1 rounded-full"
                onClick={onContinue}
              >
                Proceed
              </Button>
            ) : null}
          </div>
        </div>
      ) : cameraStatus === 'active' || cameraStatus === 'requesting' ? (
        /* 2. Active Camera Viewfinder State (Live WebRTC Video Stream) */
        <div className="w-full max-w-md flex flex-col items-center">
          <div className="relative w-full aspect-square max-w-sm rounded-2xl overflow-hidden bg-[#17243A] shadow-md border border-[#E5EAF2] flex items-center justify-center">
            {/* The Live Video Element */}
            <video
              ref={setVideoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={checkVideoReady}
              onCanPlay={checkVideoReady}
              onPlaying={checkVideoReady}
              onTimeUpdate={checkVideoReady}
              className={`w-full h-full object-cover -scale-x-100 transition-opacity duration-300 ${
                isVideoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* Connecting Spinner Overlay */}
            {!isVideoReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#F5F8FC]">
                <Spinner size="lg" className="text-[#1769D2] mb-3" />
                <p className="text-sm font-medium text-[#17243A]">Starting Camera Stream...</p>
                <p className="text-xs text-[#667085] mt-1">Please allow camera permissions if prompted</p>
              </div>
            )}

            {/* Oval Face Framing Guide */}
            {isVideoReady && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
                <div className="w-48 h-60 border-2 border-dashed border-white/80 rounded-[50%] shadow-[0_0_0_9999px_rgba(23,36,58,0.45)] flex items-center justify-center">
                  <span className="text-[11px] font-medium text-white bg-[#17243A]/75 px-3 py-0.5 rounded-full">
                    Center Face Here
                  </span>
                </div>
              </div>
            )}

            {/* Top Status Watermark */}
            <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[11px] text-[#17243A] glass-pill px-3 py-1.5 rounded-full">
              <span className="font-medium">Gate Station #01</span>
              {isVideoReady ? (
                <span className="flex items-center text-[#16A36A] font-semibold">
                  <span className="w-2 h-2 rounded-full bg-[#16A36A] mr-1.5" />
                  Live Camera
                </span>
              ) : (
                <span className="flex items-center text-[#1769D2] font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#1769D2] mr-1.5" />
                  Connecting...
                </span>
              )}
            </div>
          </div>

          {/* Camera Controls */}
          <div className="mt-5 flex flex-col items-center gap-3 w-full">
            <Button
              variant="primary"
              size="lg"
              leftIcon={isVideoReady ? <Camera className="w-5 h-5" /> : <Loader2 className="w-5 h-5 animate-spin" />}
              className="w-full max-w-xs rounded-full"
              onClick={handleSnap}
              disabled={!isVideoReady}
            >
              {isVideoReady ? 'Capture Live Photo' : 'Connecting Camera...'}
            </Button>

            <button
              type="button"
              onClick={stopAllTracks}
              className="text-xs text-[#667085] hover:text-[#17243A] underline underline-offset-2 transition-colors"
            >
              Cancel Camera
            </button>
          </div>
        </div>
      ) : (
        /* 3. Idle / Error / Permission Request State */
        <div className="w-full max-w-md flex flex-col items-center p-6 sm:p-7 glass-surface-inner rounded-2xl text-center">
          <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#1769D2] flex items-center justify-center mb-4">
            <Camera className="w-7 h-7 stroke-[1.75]" />
          </div>

          <h3 className="text-base font-semibold text-[#17243A] mb-1.5">Visitor Photo Capture</h3>
          <p className="text-xs text-[#667085] max-w-sm mb-5 leading-relaxed">
            Capture a visual snapshot using your device camera for your digital visitor pass.
          </p>

          {errorMessage && (
            <Alert variant="warning" className="mb-5 text-left w-full text-xs">
              {errorMessage}
            </Alert>
          )}

          <input
            type="file"
            accept="image/*"
            capture="user"
            ref={fileInputRef}
            onChange={handleFileInputChange}
            className="hidden"
          />

          <div className="flex flex-col gap-2.5 w-full">
            <Button
              variant="primary"
              size="lg"
              leftIcon={<Camera className="w-4 h-4" />}
              className="w-full rounded-full"
              onClick={() => fileInputRef.current?.click()}
            >
              Take Photo with Device Camera
            </Button>

            <Button
              variant="outline"
              size="md"
              leftIcon={<Video className="w-4 h-4 text-[#1769D2]" />}
              className="w-full rounded-full"
              onClick={startCamera}
            >
              {errorMessage ? 'Retry Live Camera Stream' : 'Open Live Camera Capture'}
            </Button>

            {allowSkip && onBypass && (
              <Button
                variant="outline"
                size="sm"
                className="w-full rounded-full text-[#667085]"
                onClick={onBypass}
              >
                Use Manual Security Verification (No Camera)
              </Button>
            )}
          </div>

          <p className="text-[11px] text-[#98A2B3] mt-4 leading-relaxed">
            Live camera requires HTTPS or localhost. No biometric facial models are stored.
          </p>
        </div>
      )}
    </div>
  );
};
