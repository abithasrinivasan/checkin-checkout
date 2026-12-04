/**
 * CampusPass Checkout Credential Service
 * -------------------------------------------------------------------------------------------------
 * Manages secure client-side persistence of visit-bound private checkout credentials.
 *
 * Requirements:
 * 1. Store the private token in scoped localStorage to survive camera-spawned browser tabs.
 * 2. Sync to sessionStorage for fast memory retrieval.
 * 3. Never store private tokens in the common Checkout QR URL.
 * 4. Provide phone number masking (+91 98765 •••••) to protect PII on checkout display.
 */

export interface ActiveCheckoutSession {
  token: string;
  visitorId: string;
  visitId: string;
  phone?: string;
  issuedAt?: string;
  expiresAt?: string;
}

const STORAGE_KEYS = {
  CREDENTIAL: 'campuspass_active_checkout_credential_v1',
  LEGACY_TOKEN: 'campuspass_active_visit_token',
  LEGACY_VISITOR_ID: 'campuspass_active_visitor_id',
};

/**
 * Saves the active checkout credential to persistent device storage.
 */
export function saveActiveCheckoutSession(session: ActiveCheckoutSession): void {
  if (typeof window === 'undefined') return;

  try {
    const payload = JSON.stringify(session);
    localStorage.setItem(STORAGE_KEYS.CREDENTIAL, payload);
    localStorage.setItem(STORAGE_KEYS.LEGACY_TOKEN, session.token);
    localStorage.setItem(STORAGE_KEYS.LEGACY_VISITOR_ID, session.visitorId);

    // Also mirror to sessionStorage
    sessionStorage.setItem(STORAGE_KEYS.CREDENTIAL, payload);
    sessionStorage.setItem(STORAGE_KEYS.LEGACY_TOKEN, session.token);
    sessionStorage.setItem(STORAGE_KEYS.LEGACY_VISITOR_ID, session.visitorId);
  } catch (err) {
    console.warn('[CheckoutCredentialService] Failed to save session to storage:', err);
  }
}

/**
 * Retrieves the stored checkout session credential.
 * Checks localStorage first (cross-tab persistent), then sessionStorage.
 */
export function getActiveCheckoutSession(): ActiveCheckoutSession | null {
  if (typeof window === 'undefined') return null;

  try {
    // 1. Try modern scoped credential from localStorage
    const stored = localStorage.getItem(STORAGE_KEYS.CREDENTIAL) || sessionStorage.getItem(STORAGE_KEYS.CREDENTIAL);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && parsed.token && parsed.visitorId) {
        return parsed as ActiveCheckoutSession;
      }
    }

    // 2. Try legacy token keys
    const rawToken = localStorage.getItem(STORAGE_KEYS.LEGACY_TOKEN) || sessionStorage.getItem(STORAGE_KEYS.LEGACY_TOKEN);
    const visitorId = localStorage.getItem(STORAGE_KEYS.LEGACY_VISITOR_ID) || sessionStorage.getItem(STORAGE_KEYS.LEGACY_VISITOR_ID);

    if (rawToken && visitorId) {
      return {
        token: rawToken,
        visitorId,
        visitId: '',
      };
    }
  } catch (err) {
    console.warn('[CheckoutCredentialService] Failed to parse stored session:', err);
  }

  return null;
}

/**
 * Completely clears the active checkout session from device storage upon successful checkout.
 */
export function clearActiveCheckoutSession(): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.removeItem(STORAGE_KEYS.CREDENTIAL);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_VISITOR_ID);

    sessionStorage.removeItem(STORAGE_KEYS.CREDENTIAL);
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_TOKEN);
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_VISITOR_ID);
  } catch (err) {
    console.warn('[CheckoutCredentialService] Failed to clear session from storage:', err);
  }
}

/**
 * Masks a mobile phone number for privacy preservation on public-facing screens.
 * e.g., "+91 98765 43210" -> "+91 98765 •••••"
 *       "9876543210" -> "98765 •••••"
 */
export function maskPhoneNumber(phone?: string): string {
  if (!phone || typeof phone !== 'string') return '••••••••••';
  const clean = phone.trim();

  // If phone has country code like +91 9876543210
  if (clean.startsWith('+')) {
    const parts = clean.split(' ');
    if (parts.length >= 2) {
      const prefix = parts[0];
      const digits = parts.slice(1).join('').replace(/\D/g, '');
      const visible = digits.slice(0, 5);
      return `${prefix} ${visible} •••••`;
    }
    const digitsOnly = clean.replace(/[^\d+]/g, '');
    if (digitsOnly.length >= 10) {
      return `${digitsOnly.slice(0, 8)} •••••`;
    }
  }

  const digits = clean.replace(/\D/g, '');
  if (digits.length >= 10) {
    return `${digits.slice(0, 5)} •••••`;
  }

  return '••••••••••';
}

