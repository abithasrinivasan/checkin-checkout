/**
 * CampusPass Checkout QR URL Generator
 * -------------------------------------------------------------------------------------------------
 * Generates the common static Checkout QR code URL displayed at exit turnstiles.
 *
 * CRITICAL ZERO-PII ARCHITECTURAL INVARIANT:
 * The Checkout QR code encodes ONLY the public root/checkout URL.
 * It contains:
 * - ZERO visitor names
 * - ZERO phone numbers
 * - ZERO visitor IDs
 * - ZERO visit IDs
 * - ZERO private access tokens
 * - ZERO personal information
 */

// Global definition from vite.config.ts
declare const __APP_LAN_IP__: string | undefined;

/**
 * Returns the preferred reachable host for mobile devices scanning the QR:
 * 1. Production explicit URL if configured via VITE_APP_URL (e.g. https://campuspass.institution.edu)
 * 2. Window location origin if running under a custom domain / hostname
 * 3. LAN IP (e.g. 192.168.0.3:5174) for local Wi-Fi mobile testing
 */
export function getReachableCheckoutBaseUrl(): string {
  // 1. Explicit production URL
  const explicitAppUrl = import.meta.env.VITE_APP_URL || '';
  if (explicitAppUrl && explicitAppUrl.startsWith('http')) {
    return explicitAppUrl.replace(/\/+$/, '');
  }

  // 2. Client-side browser inspection
  if (typeof window !== 'undefined') {
    const { hostname, port, protocol } = window.location;
    const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';

    if (!isLocalhost && hostname) {
      return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
    }

    // When on localhost, substitute with LAN IP so smartphones on Wi-Fi can reach it
    const lanIp =
      import.meta.env.VITE_LAN_IP ||
      (typeof __APP_LAN_IP__ !== 'undefined' ? __APP_LAN_IP__ : '192.168.0.3');

    const targetPort = port || '5174';
    return `http://${lanIp}:${targetPort}`;
  }

  return 'http://192.168.0.3:5174';
}

/**
 * Generates the dedicated checkout URL for the exit gate signboard.
 * Always strictly Zero-PII without query parameters, pointing directly to /checkout.
 */
export function generateCommonCheckoutQrUrl(): string {
  const base = getReachableCheckoutBaseUrl();
  return `${base}/checkout`;
}

export const CHECKOUT_QR_PREFIX = 'CPQR.v1.';

/**
 * Parses a scanned Digital Visitor Pass Checkout QR string.
 * Accepts ONLY opaque Checkout QR tokens in `CPQR.v1.<token>` format.
 * Rejects URLs, raw visitor/visit IDs, phone numbers, session tokens, or arbitrary text.
 */
export function parseCheckoutQrPayload(raw: string): {
  valid: boolean;
  token?: string;
  error?: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Empty QR code payload.' };
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
    return {
      valid: false,
      error: 'This QR is a web link, not a Visitor Pass Checkout QR. Please scan the QR code inside your active Digital Visitor Pass.',
    };
  }

  if (/^(CPV-|REC-|VIS-|VISIT-|CAMPUSPASS:)/i.test(trimmed)) {
    return {
      valid: false,
      error: 'Legacy or raw identifier QR codes are not permitted for checkout.',
    };
  }

  if (!trimmed.startsWith(CHECKOUT_QR_PREFIX)) {
    return {
      valid: false,
      error: 'Unrecognized QR format. Please scan the Checkout QR displayed inside an active Digital Visitor Pass.',
    };
  }

  const token = trimmed.slice(CHECKOUT_QR_PREFIX.length).trim();
  // Opaque server-issued checkout tokens look like cpchk_<64 hex> or alphanumeric/underscore/hyphen >= 16 chars
  if (!/^[a-zA-Z0-9_-]{16,160}$/.test(token)) {
    return {
      valid: false,
      error: 'Malformed or tampered Checkout QR credential.',
    };
  }

  return { valid: true, token };
}

