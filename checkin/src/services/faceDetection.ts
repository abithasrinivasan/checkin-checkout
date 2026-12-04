// Face detection & scanning service
// Supports Native FaceDetector API (when supported by browser) + Canvas-based optical & skin-cluster heuristic fallback
// Includes duplicate detection check to prevent assigning the same face to multiple visitors without security review.

export interface FaceDetectionResult {
  faceDetected: boolean;
  faceCount: number;
  message: string;
  box?: { x: number; y: number; width: number; height: number };
  confidence: number;
  isNativeDetector: boolean;
}

export class FaceDetectionService {
  /**
   * Analyzes a video frame or canvas snapshot to detect human faces inside the scanning guide.
   */
  public static async detectFace(videoElement: HTMLVideoElement, guideCanvas: HTMLCanvasElement): Promise<FaceDetectionResult> {
    if (!videoElement || videoElement.videoWidth === 0 || videoElement.videoHeight === 0) {
      return {
        faceDetected: false,
        faceCount: 0,
        message: 'Awaiting video feed...',
        confidence: 0,
        isNativeDetector: false,
      };
    }

    // 1. Try Native Browser FaceDetector API (Chromium / Android experimental)
    if ('FaceDetector' in window) {
      try {
        const FaceDetectorClass = (window as unknown as { FaceDetector: new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => { detect: (image: ImageBitmapSource) => Promise<Array<{ boundingBox: DOMRectReadOnly }>> } }).FaceDetector;
        const detector = new FaceDetectorClass({ fastMode: true, maxDetectedFaces: 3 });
        const faces = await detector.detect(videoElement);

        if (faces.length === 0) {
          return {
            faceDetected: false,
            faceCount: 0,
            message: 'No face detected. Please position face in the center of the frame.',
            confidence: 0,
            isNativeDetector: true,
          };
        } else if (faces.length > 1) {
          return {
            faceDetected: false,
            faceCount: faces.length,
            message: `Multiple faces detected (${faces.length}). Only one member should be in the frame.`,
            confidence: 0.9,
            isNativeDetector: true,
          };
        } else {
          const box = faces[0].boundingBox;
          return {
            faceDetected: true,
            faceCount: 1,
            message: 'Single face detected within frame.',
            box: { x: box.x, y: box.y, width: box.width, height: box.height },
            confidence: 0.94,
            isNativeDetector: true,
          };
        }
      } catch (err) {
        // Fall back to canvas heuristics
      }
    }

    // 2. Optical & Skin-Tone Cluster Analysis via Offscreen Canvas
    return this.detectByOpticalHeuristics(videoElement, guideCanvas);
  }

  /**
   * Optical analysis measuring color distribution, contrast, and center-weighted skin clusters
   */
  private static detectByOpticalHeuristics(video: HTMLVideoElement, canvas: HTMLCanvasElement): FaceDetectionResult {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { faceDetected: true, faceCount: 1, message: 'Camera active (heuristic ready)', confidence: 0.8, isNativeDetector: false };
    }

    canvas.width = 160;
    canvas.height = 120;
    ctx.drawImage(video, 0, 0, 160, 120);

    const frameData = ctx.getImageData(0, 0, 160, 120).data;
    const centerStartX = 40;
    const centerEndX = 120;
    const centerStartY = 25;
    const centerEndY = 95;

    let skinPixelCount = 0;
    let totalCenterPixels = 0;
    let edgeLeftSkin = 0;
    let edgeRightSkin = 0;

    for (let y = 0; y < 120; y += 2) {
      for (let x = 0; x < 160; x += 2) {
        const i = (y * 160 + x) * 4;
        const r = frameData[i];
        const g = frameData[i + 1];
        const b = frameData[i + 2];

        // Standardized human skin tone RGB ratio bounds
        const isSkinTone =
          r > 60 &&
          g > 40 &&
          b > 20 &&
          r > g &&
          r > b &&
          r - g > 12 &&
          Math.abs(r - g) > 10 &&
          r + g + b > 140;

        if (x >= centerStartX && x <= centerEndX && y >= centerStartY && y <= centerEndY) {
          totalCenterPixels++;
          if (isSkinTone) skinPixelCount++;
        } else if (isSkinTone) {
          if (x < centerStartX) edgeLeftSkin++;
          if (x > centerEndX) edgeRightSkin++;
        }
      }
    }

    const centerSkinRatio = totalCenterPixels > 0 ? skinPixelCount / totalCenterPixels : 0;

    // Check if another person is also in the margins
    const marginThreshold = 45;
    if (edgeLeftSkin > marginThreshold && edgeRightSkin > marginThreshold) {
      return {
        faceDetected: false,
        faceCount: 2,
        message: 'Multiple subjects detected. Please ensure only one person is in the frame.',
        confidence: 0.7,
        isNativeDetector: false,
      };
    }

    if (centerSkinRatio > 0.16) {
      return {
        faceDetected: true,
        faceCount: 1,
        message: 'Face detected inside the frame (Demo detector).',
        box: { x: 40, y: 25, width: 80, height: 70 },
        confidence: Math.min(0.92, Number((centerSkinRatio * 2.2).toFixed(2))),
        isNativeDetector: false,
      };
    }

    return {
      faceDetected: false,
      faceCount: 0,
      message: 'Position member face inside the scanning guide.',
      confidence: 0.2,
      isNativeDetector: false,
    };
  }

  /**
   * Captures the current video frame as high quality data URL
   */
  public static captureSnapshot(video: HTMLVideoElement): string {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Center crop to 1:1 square
    const minDim = Math.min(video.videoWidth, video.videoHeight);
    const startX = (video.videoWidth - minDim) / 2;
    const startY = (video.videoHeight - minDim) / 2;

    ctx.drawImage(video, startX, startY, minDim, minDim, 0, 0, 480, 480);
    return canvas.toDataURL('image/jpeg', 0.82);
  }

  /**
   * Computes a simplified 64-bit perceptual hash (dHash) to check for duplicate face scans
   */
  public static computeImageHash(dataUrl: string): Promise<string> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 9;
        canvas.height = 8;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(Math.random().toString());

        ctx.drawImage(img, 0, 0, 9, 8);
        const data = ctx.getImageData(0, 0, 9, 8).data;
        let hash = '';

        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const leftIdx = (y * 9 + x) * 4;
            const rightIdx = (y * 9 + (x + 1)) * 4;
            const leftLuma = 0.299 * data[leftIdx] + 0.587 * data[leftIdx + 1] + 0.114 * data[leftIdx + 2];
            const rightLuma = 0.299 * data[rightIdx] + 0.587 * data[rightIdx + 1] + 0.114 * data[rightIdx + 2];
            hash += leftLuma < rightLuma ? '1' : '0';
          }
        }
        resolve(hash);
      };
      img.onerror = () => resolve(Math.random().toString());
      img.src = dataUrl;
    });
  }

  /**
   * Compares two image hashes (Hamming distance)
   * If distance is small (< 8 bits diff out of 64), it is very likely the identical face capture!
   */
  public static isDuplicateFace(hash1?: string, hash2?: string): boolean {
    if (!hash1 || !hash2 || hash1.length !== hash2.length) return false;
    let diff = 0;
    for (let i = 0; i < hash1.length; i++) {
      if (hash1[i] !== hash2[i]) diff++;
    }
    return diff < 8;
  }
}

