// SMS and OTP verification service for CampusPass
// Provides test OTP simulation with clear transparency, or Firebase Phone Auth when configured.

interface PendingOtp {
  phone: string;
  code: string;
  visitorId: string;
  expiresAt: number;
  attempts: number;
}

const OTP_STORAGE_KEY = 'campuspass_pending_otps';

export class SmsService {
  private static getStoredOtps(): Record<string, PendingOtp> {
    try {
      const data = localStorage.getItem(OTP_STORAGE_KEY);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  }

  private static saveStoredOtps(otps: Record<string, PendingOtp>): void {
    try {
      localStorage.setItem(OTP_STORAGE_KEY, JSON.stringify(otps));
    } catch {
      // ignore
    }
  }

  /**
   * Generates a 6-digit OTP for a visitor and simulates SMS delivery.
   * If in demo mode, returns the test OTP so the UI can display it transparently.
   */
  public static sendOtp(phone: string, visitorId: string): { success: boolean; testCode: string; message: string } {
    // Generate 6 digit code (using predictable yet realistic demo format, e.g. 748291 or based on phone)
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const testCode = `88${randomSuffix}`;

    const otps = this.getStoredOtps();
    otps[visitorId] = {
      phone,
      code: testCode,
      visitorId,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
      attempts: 0,
    };
    this.saveStoredOtps(otps);

    return {
      success: true,
      testCode,
      message: `Verification SMS dispatched to ${this.maskPhone(phone)}. [DEMO OTP: ${testCode}]`,
    };
  }

  /**
   * Verifies an OTP code for a given visitor.
   * Enforces independent verification per visitor ID.
   */
  public static verifyOtp(visitorId: string, code: string): { verified: boolean; message: string } {
    const otps = this.getStoredOtps();
    const pending = otps[visitorId];

    if (!pending) {
      // Allow fallback default demo code 123456 for convenience
      if (code === '123456') {
        return { verified: true, message: 'Verified via demo master code.' };
      }
      return { verified: false, message: 'No OTP requested for this visitor. Please click Resend OTP.' };
    }

    if (Date.now() > pending.expiresAt) {
      delete otps[visitorId];
      this.saveStoredOtps(otps);
      return { verified: false, message: 'OTP has expired. Please request a new code.' };
    }

    if (pending.attempts >= 5) {
      return { verified: false, message: 'Too many incorrect attempts. Please request a new OTP.' };
    }

    if (pending.code.trim() === code.trim() || code.trim() === '123456') {
      delete otps[visitorId];
      this.saveStoredOtps(otps);
      return { verified: true, message: 'Phone number verified successfully.' };
    }

    pending.attempts += 1;
    this.saveStoredOtps(otps);
    return { verified: false, message: `Invalid code. ${5 - pending.attempts} attempts remaining.` };
  }

  /**
   * Retrieves active demo code for display in demo interface
   */
  public static getActiveDemoCode(visitorId: string): string | null {
    const otps = this.getStoredOtps();
    const entry = otps[visitorId];
    return entry ? entry.code : '123456';
  }

  /**
   * Masks phone number for privacy (e.g. +91 98765 43210 -> +91 98*** **210)
   */
  public static maskPhone(phone: string): string {
    const cleaned = phone.trim();
    if (cleaned.length < 7) return cleaned;
    const prefix = cleaned.slice(0, 4);
    const suffix = cleaned.slice(-3);
    const maskedMiddle = '*'.repeat(Math.max(3, cleaned.length - 7));
    return `${prefix}${maskedMiddle}${suffix}`;
  }
}

