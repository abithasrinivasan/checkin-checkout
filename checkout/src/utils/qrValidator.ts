/**
 * CampusPass Checkout QR Validator
 * -------------------------------------------------------------------------------------------------
 * Validates whether text decoded from camera scanner represents a legitimate CampusPass Checkout QR.
 *
 * Rules:
 * 1. Must point to the Checkout route (contains '/checkout' or matches current origin's checkout endpoint).
 * 2. Or matches recognized CampusPass checkout identifiers.
 * 3. Rejects unrelated URLs, random text, Wi-Fi configs, check-in URLs, or malicious payloads.
 */

export interface QrValidationResult {
  isValid: boolean;
  message?: string;
  targetPath?: string;
}

export function validateCheckoutQr(scannedText: string): QrValidationResult {
  if (!scannedText || typeof scannedText !== 'string') {
    return {
      isValid: false,
      message: 'This is not a valid CampusPass Checkout QR.',
    };
  }

  const trimmed = scannedText.trim();

  // 1. Check for URL structure
  try {
    // If it starts with http:// or https://
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const pathname = url.pathname.toLowerCase().replace(/\/+$/, '');

      // Must explicitly be a checkout route
      if (
        pathname === '/checkout' ||
        pathname.endsWith('/checkout') ||
        (url.searchParams.get('mode') === 'checkout')
      ) {
        return {
          isValid: true,
          targetPath: '/checkout',
        };
      }

      // If it points to root of the same host that serves checkout
      if (typeof window !== 'undefined') {
        const currentOrigin = window.location.origin.toLowerCase();
        if (url.origin.toLowerCase() === currentOrigin && (pathname === '' || pathname === '/')) {
          return {
            isValid: true,
            targetPath: '/checkout',
          };
        }
      }

      return {
        isValid: false,
        message: 'This is not a valid CampusPass Checkout QR.',
      };
    }
  } catch {
    // Not a standard URL
  }

  // 2. Relative or plain text matching checkout signature
  const lower = trimmed.toLowerCase();
  if (
    lower === '/checkout' ||
    lower === 'campuspass:checkout' ||
    lower === 'campuspass_checkout' ||
    lower.includes('campuspass-checkout')
  ) {
    return {
      isValid: true,
      targetPath: '/checkout',
    };
  }

  return {
    isValid: false,
    message: 'This is not a valid CampusPass Checkout QR.',
  };
}

