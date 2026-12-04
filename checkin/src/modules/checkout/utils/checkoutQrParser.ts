/**
 * CampusPass Checkout QR Payload Parser
 * Validates strictly opaque Visitor Pass Checkout QR tokens (`CPQR.v1.<token>`).
 * Rejects URLs, raw visitor/visit IDs, phone numbers, and arbitrary text.
 */

import { CHECKOUT_QR_PREFIX } from '../../../utils/qrUrlService';

export { CHECKOUT_QR_PREFIX };

export interface ParsedCheckoutQrResult {
  valid: boolean;
  token?: string;
  error?: string;
}

/**
 * Parses a scanned Digital Visitor Pass Checkout QR string.
 * Accepts ONLY opaque Checkout QR tokens in `CPQR.v1.<token>` format.
 */
export function parseCheckoutQrPayload(raw: string): ParsedCheckoutQrResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Empty QR code payload.' };
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
    return {
      valid: false,
      error:
        'This QR is a web link, not a Visitor Pass Checkout QR. Please scan the QR code inside an active Digital Visitor Pass.',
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
      error:
        'Unrecognized QR format. Please scan the Checkout QR displayed inside an active Digital Visitor Pass.',
    };
  }

  const token = trimmed.slice(CHECKOUT_QR_PREFIX.length).trim();
  if (!/^[a-zA-Z0-9_-]{16,160}$/.test(token)) {
    return {
      valid: false,
      error: 'Malformed or tampered Checkout QR credential.',
    };
  }

  return { valid: true, token };
}
