/**
 * CampusPass Checkout Credential Service
 * -------------------------------------------------------------------------------------------------
 * Manages secure client-side persistence of visit-bound private checkout credentials.
 * Compatible with the Check-in application's token storage contracts.
 *
 * Invariants:
 * 1. Tokens are stored in persistent device storage (localStorage + sessionStorage).
 * 2. Tokens are NEVER embedded in the common QR code URL.
 * 3. Clearing storage triggers secure Phone OTP recovery.
 */

import { ActiveCheckoutSession } from '../types';

export const STORAGE_KEYS = {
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

