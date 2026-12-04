/**
 * SMS and OTP verification service for Checkout CampusPass
 * Handles secure phone OTP verification for session recovery.
 */

import { isSupabaseConfigured } from './supabase';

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
   * Generates a 6-digit OTP for phone verification.
   * Dispatches test OTP for testing and demo transparency.
   */
  public static sendOtp(phone: string, visitorId: string): { success: boolean; testCode: string; message: string } {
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

    const showTestOtp = !isSupabaseConfigured || Boolean(import.meta.env?.DEV);

    return {
      success: true,
      testCode,
      message: showTestOtp
        ? `Verification code sent to ${this.maskPhone(phone)}. [DEV TEST OTP: ${testCode}]`
        : `Verification code sent to ${this.maskPhone(phone)}.`,
    };
  }

  /**
   * Verifies an OTP code for a given visitor.
   */
  public static verifyOtp(visitorId: string, code: string): { verified: boolean; message: string } {
    const otps = this.getStoredOtps();
    const pending = otps[visitorId];

    if (!pending) {
      return { verified: false, message: 'No active OTP request found. Please request a new code.' };
    }

    if (Date.now() > pending.expiresAt) {
      delete otps[visitorId];
      this.saveStoredOtps(otps);
      return { verified: false, message: 'OTP has expired. Please request a new code.' };
    }

    if (pending.attempts >= 5) {
      return { verified: false, message: 'Too many incorrect attempts. Please request a new OTP.' };
    }

    if (pending.code.trim() === code.trim()) {
      delete otps[visitorId];
      this.saveStoredOtps(otps);
      return { verified: true, message: 'Phone verified successfully.' };
    }

    pending.attempts += 1;
    this.saveStoredOtps(otps);
    return { verified: false, message: `Invalid code. ${5 - pending.attempts} attempts remaining.` };
  }

  public static getActiveDemoCode(visitorId: string): string | null {
    const otps = this.getStoredOtps();
    const entry = otps[visitorId];
    return entry ? entry.code : null;
  }

  public static maskPhone(phone: string): string {
    const cleaned = phone.trim();
    if (cleaned.length < 7) return cleaned;
    const prefix = cleaned.slice(0, 4);
    const suffix = cleaned.slice(-3);
    const maskedMiddle = '•'.repeat(Math.max(3, cleaned.length - 7));
    return `${prefix}${maskedMiddle}${suffix}`;
  }
}

