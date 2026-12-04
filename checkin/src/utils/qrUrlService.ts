/**
 * CampusPass QR URL Service
 * -------------------------------------------------------------------------------------------------
 * Generates and validates dynamic, functional check-in QR URLs that are reachable from external
 * mobile devices on the same Wi-Fi network (local dev) or via HTTPS in production.
 *
 * Rules:
 * 1. NEVER embed `localhost` or `127.0.0.1` into a QR intended for mobile camera scanning.
 * 2. In production or when hosted publicly, use the deployed HTTPS origin.
 * 3. In local dev, resolve the reachable LAN IPv4 address (e.g. 192.168.0.3) and match the active port.
 * 4. Target path must be `/visitor?screen=register`.
 * 5. Validate the URL before generating or rendering the QR code.
 */

// Global constant injected by Vite define, or environment variable fallback
declare const __APP_LAN_IP__: string | undefined;

export interface QrUrlValidationResult {
  isValid: boolean;
  url: string;
  host: string;
  protocol: string;
  port: string;
  path: string;
  error?: string;
  warning?: string;
  isLocalLoopback: boolean;
}

/**
 * Resolves the computer's reachable LAN IP address.
 */
export function getReachableLanIp(): string {
  // 1. Check Vite injected build-time define
  if (typeof __APP_LAN_IP__ !== 'undefined' && __APP_LAN_IP__) {
    return __APP_LAN_IP__;
  }
  // 2. Check import.meta.env
  if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_LAN_IP) {
    return import.meta.env.VITE_LAN_IP;
  }
  // 3. Fallback to host's confirmed network adapter IP
  return '192.168.0.3';
}

/**
 * Resolves the application base URL for external device scanning.
 */
export function resolveApplicationBaseUrl(): string {
  // Priority 1: Explicit production / public environment variable
  const envUrl = typeof import.meta !== 'undefined'
    ? (import.meta.env?.VITE_APP_URL || import.meta.env?.VITE_PUBLIC_URL)
    : undefined;

  if (envUrl && typeof envUrl === 'string' && envUrl.trim().length > 0) {
    return envUrl.replace(/\/+$/, '');
  }

  // Priority 2: Client runtime inspection
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, port } = window.location;

    // If already running on a real domain or reachable IP (not localhost / 127.0.0.1 / 0.0.0.0)
    const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0';

    if (!isLoopback) {
      return window.location.origin;
    }

    // If running on loopback, swap in the computer's reachable LAN IP
    const lanIp = getReachableLanIp();
    const portSuffix = port ? `:${port}` : '';
    return `${protocol}//${lanIp}${portSuffix}`;
  }

  // Priority 3: Fallback default
  const lanIp = getReachableLanIp();
  return `http://${lanIp}:5173`;
}

/**
 * Validates a check-in URL for functional mobile scanning.
 */
export function validateCheckInUrl(candidateUrl: string): QrUrlValidationResult {
  if (!candidateUrl || typeof candidateUrl !== 'string') {
    return {
      isValid: false,
      url: candidateUrl,
      host: '',
      protocol: '',
      port: '',
      path: '',
      isLocalLoopback: false,
      error: 'URL is empty or undefined.'
    };
  }

  try {
    const parsed = new URL(candidateUrl);

    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (!isHttp) {
      return {
        isValid: false,
        url: candidateUrl,
        host: parsed.hostname,
        protocol: parsed.protocol,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        isLocalLoopback: false,
        error: `Invalid protocol (${parsed.protocol}). URL must use http: or https:.`
      };
    }

    const isLoopback =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0';

    if (isLoopback) {
      return {
        isValid: false,
        url: candidateUrl,
        host: parsed.hostname,
        protocol: parsed.protocol,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        isLocalLoopback: true,
        error: `Unreachable host (${parsed.hostname}). Mobile devices cannot connect to localhost on another device. Use LAN IP or public domain.`
      };
    }

    // Verify registration target path & screen param
    const hasRegisterRoute =
      (parsed.pathname === '/visitor' && parsed.searchParams.get('screen') === 'register') ||
      parsed.pathname === '/register' ||
      parsed.pathname === '/register/individual';

    let warning: string | undefined;
    if (!hasRegisterRoute) {
      warning = 'URL does not point directly to the visitor registration form.';
    }

    return {
      isValid: true,
      url: candidateUrl,
      host: parsed.hostname,
      protocol: parsed.protocol,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      isLocalLoopback: false,
      warning
    };
  } catch (err) {
    return {
      isValid: false,
      url: candidateUrl,
      host: '',
      protocol: '',
      port: '',
      path: '',
      isLocalLoopback: false,
      error: `Malformed URL: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

/**
 * Generates the verified Check-in QR URL pointing directly to the registration form.
 */
export function generateCheckInQrUrl(customBaseUrl?: string): { url: string; validation: QrUrlValidationResult } {
  const base = (customBaseUrl && customBaseUrl.trim().length > 0)
    ? customBaseUrl.replace(/\/+$/, '')
    : resolveApplicationBaseUrl();

  const candidateUrl = `${base}/visitor?screen=register`;
  const validation = validateCheckInUrl(candidateUrl);

  return {
    url: candidateUrl,
    validation
  };
}

/**
 * Validates a checkout URL for functional mobile and desktop scanning.
 * Localhost is permitted for local computer testing, with an advisory note for mobile phone testing.
 */
export function validateCheckoutUrl(candidateUrl: string): QrUrlValidationResult {
  if (!candidateUrl || typeof candidateUrl !== 'string') {
    return {
      isValid: false,
      url: candidateUrl,
      host: '',
      protocol: '',
      port: '',
      path: '',
      isLocalLoopback: false,
      error: 'URL is empty or undefined.'
    };
  }

  try {
    const parsed = new URL(candidateUrl);
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (!isHttp) {
      return {
        isValid: false,
        url: candidateUrl,
        host: parsed.hostname,
        protocol: parsed.protocol,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        isLocalLoopback: false,
        error: `Invalid protocol (${parsed.protocol}). URL must use http: or https:.`
      };
    }

    const isLoopback =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0';

    return {
      isValid: true,
      url: candidateUrl,
      host: parsed.hostname,
      protocol: parsed.protocol,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      isLocalLoopback: isLoopback,
      warning: isLoopback
        ? 'Localhost URL is only reachable on the same computer. For mobile phones, configure VITE_CHECKOUT_URL with your LAN IP or HTTPS domain.'
        : undefined
    };
  } catch (err) {
    return {
      isValid: false,
      url: candidateUrl,
      host: '',
      protocol: '',
      port: '',
      path: '',
      isLocalLoopback: false,
      error: `Malformed URL: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

/**
 * Resolves the Checkout application URL for visitor checkout.
 * Configurable via VITE_CHECKOUT_URL.
 * Supports:
 * - Environment variable: VITE_CHECKOUT_URL (e.g. http://localhost:5174/ or https://domain.edu/checkout)
 * - Safe fallback to current host /checkout or reachable LAN IP in local network dev
 * - ZERO tokens, ZERO phone numbers, ZERO sensitive visitor data in the URL
 */
export function resolveCheckoutAppUrl(customUrl?: string): string {
  if (customUrl && typeof customUrl === 'string' && customUrl.trim().length > 0) {
    return customUrl.trim();
  }

  const envCheckoutUrl = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_CHECKOUT_URL : undefined;
  if (envCheckoutUrl && typeof envCheckoutUrl === 'string' && envCheckoutUrl.trim().length > 0) {
    const trimmed = envCheckoutUrl.trim();
    if (trimmed.endsWith('/checkout')) return trimmed;
    return `${trimmed.replace(/\/+$/, '')}/checkout`;
  }

  const base = resolveApplicationBaseUrl();
  return `${base}/checkout`;
}

/**
 * Generates the clean, common Checkout QR URL pointing directly to /checkout.
 * STRICT SECURITY REQUIREMENT:
 * - Must encode ONLY `${baseUrl}/checkout`.
 * - Zero visitor tokens, zero visitor IDs, zero PII, zero query parameters.
 */
export function generateCheckoutQrUrl(customBaseUrl?: string): { url: string; validation: QrUrlValidationResult } {
  let targetUrl = '';

  if (customBaseUrl && customBaseUrl.trim().length > 0) {
    targetUrl = customBaseUrl.trim();
  } else if (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CHECKOUT_URL) {
    const envVal = String(import.meta.env.VITE_CHECKOUT_URL).trim();
    targetUrl = envVal.endsWith('/checkout') ? envVal : `${envVal.replace(/\/+$/, '')}/checkout`;
  } else {
    const base = resolveApplicationBaseUrl();
    targetUrl = `${base}/checkout`;
  }

  const validation = validateCheckoutUrl(targetUrl);

  return {
    url: targetUrl,
    validation
  };
}

/**
 * Generates an opaque, cryptographically random, revocable checkout QR token.
 * Distinct from the visitor's session / GPS individualAccessToken.
 */
export function generateOpaqueCheckoutToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `cpchk_${hex}`;
  }
  const fallback = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  return `cpchk_${fallback}`;
}

export const CHECKOUT_QR_PREFIX = 'CPQR.v1.';

/**
 * Wraps a dedicated opaque checkout token into the Digital Visitor Pass QR payload.
 * Contains ZERO visitor names, phone numbers, visitor IDs, visit IDs, or private GPS/session tokens.
 */
export function buildCheckoutPassQrPayload(checkoutToken: string): string {
  const clean = checkoutToken.trim();
  if (!clean) {
    throw new Error('Cannot build Checkout Pass QR without a valid opaque checkout token.');
  }
  if (clean.startsWith(CHECKOUT_QR_PREFIX)) {
    return clean;
  }
  return `${CHECKOUT_QR_PREFIX}${clean}`;
}



