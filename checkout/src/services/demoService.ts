/**
 * CampusPass Safe Local Demo Service
 * -------------------------------------------------------------------------------------------------
 * Provides a completely isolated, development-only sandbox for demonstrating
 * the full visitor checkout experience without requiring real SMS delivery,
 * real phone hardware, or modifying live database records.
 *
 * CRITICAL SAFETY INVARIANTS:
 * 1. Demo data is stored exclusively in an isolated localStorage partition ('campuspass_demo_data_v1').
 * 2. Never reads, modifies, or deletes real Supabase/production visitor records.
 * 3. Never permits demo bypasses in production environments (disabled if import.meta.env.PROD).
 * 4. All demo screens visibly display the "DEMO DATA — NOT A REAL VISIT" watermark.
 */

import { Visitor, VisitRecord, CheckoutResult } from '../types';

export interface DemoState {
  visitor: Visitor;
  visitRecord: VisitRecord;
  isExited: boolean;
  exitTime?: string;
}

const DEMO_STORAGE_KEY = 'campuspass_demo_data_v1';
export const DEMO_OTP_CODE = '882341';
export const DEMO_PHONE_NUMBER = '9876543210';
export const DEMO_PHONE_DISPLAY = '+91 98765 43210';

export class DemoService {
  /**
   * Only active in local development mode (never exposed in production builds).
   */
  public static isAvailable(): boolean {
    return import.meta.env.DEV === true && import.meta.env.PROD !== true;
  }

  /**
   * Creates initial sample visitor & visit data in INSIDE status.
   */
  public static getDefaultDemoData(): DemoState {
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    return {
      visitor: {
        visitorId: 'DEMO-VIS-2026-01',
        fullName: 'Dr. Rajesh Sharma',
        phone: DEMO_PHONE_DISPLAY,
        email: 'rajesh.sharma@iitm.ac.in',
        companyName: 'Indian Institute of Technology Madras',
        purpose: 'Annual Academic Review & Guest Lecture',
        hostName: 'Prof. K. Swaminathan (Dean of Academic Affairs)',
        hostDepartment: 'Department of Computer Science & Engineering',
        individualAccessToken: 'CPTK-DEMO-TOKEN-2026',
        consentGiven: true,
        createdAt: twoHoursAgo,
      },
      visitRecord: {
        visitId: 'DEMO-REC-2026-01',
        visitorId: 'DEMO-VIS-2026-01',
        gateId: 'gate-01',
        gateName: 'North Main Gate (Turnstile 01)',
        entryStatus: 'approved_inside',
        status: 'INSIDE',
        exitStatus: 'active',
        purpose: 'Annual Academic Review & Guest Lecture',
        hostName: 'Prof. K. Swaminathan (Dean of Academic Affairs)',
        hostDepartment: 'Department of Computer Science & Engineering',
        entryTime: twoHoursAgo,
        checkInTime: twoHoursAgo,
        createdAt: twoHoursAgo,
      },
      isExited: false,
    };
  }

  /**
   * Retrieves current demo state or initializes defaults.
   */
  public static getDemoState(): DemoState {
    if (typeof window === 'undefined') return this.getDefaultDemoData();
    try {
      const stored = localStorage.getItem(DEMO_STORAGE_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {
      // ignore
    }
    const fresh = this.getDefaultDemoData();
    this.saveDemoState(fresh);
    return fresh;
  }

  /**
   * Persists demo state to isolated demo key.
   */
  public static saveDemoState(state: DemoState): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }

  /**
   * Resets demo data back to active on-campus (INSIDE) status.
   */
  public static resetDemoData(): DemoState {
    const fresh = this.getDefaultDemoData();
    this.saveDemoState(fresh);
    return fresh;
  }

  /**
   * Checks whether the demo visitor is currently marked as exited.
   */
  public static isDemoExited(): boolean {
    const state = this.getDemoState();
    return state.isExited || state.visitRecord.status === 'CHECKED_OUT';
  }

  /**
   * Verifies if a given phone number matches the demo visitor.
   */
  public static isDemoPhone(phone: string): boolean {
    const clean = phone.replace(/\D/g, '');
    return clean.endsWith(DEMO_PHONE_NUMBER) || clean.endsWith('9876543210');
  }

  /**
   * Simulates OTP dispatch for the demo visitor.
   */
  public static requestDemoOtp(phone: string): { success: boolean; message: string; testCode?: string } {
    if (!this.isDemoPhone(phone)) {
      return {
        success: false,
        message: `Demo mode is active. For sample testing, please enter registered demo mobile: ${DEMO_PHONE_DISPLAY} (or 9876543210).`,
      };
    }

    const state = this.getDemoState();
    if (state.isExited || state.visitRecord.status === 'CHECKED_OUT') {
      return {
        success: false,
        message: 'This demo visitor has already completed campus departure. Please click "Reset Demo Data" to test again.',
      };
    }

    return {
      success: true,
      message: `[DEMO SIMULATION] Verification SMS dispatched to ${DEMO_PHONE_DISPLAY}. Use Demo Code: ${DEMO_OTP_CODE}`,
      testCode: DEMO_OTP_CODE,
    };
  }

  /**
   * Simulates OTP verification for the demo visitor.
   */
  public static verifyDemoOtp(
    phone: string,
    code: string
  ): { success: boolean; message: string; visitor?: Visitor; visitRecord?: VisitRecord } {
    if (!this.isDemoPhone(phone)) {
      return { success: false, message: 'Invalid demo mobile number.' };
    }

    if (code.trim() !== DEMO_OTP_CODE && code.trim() !== '123456') {
      return { success: false, message: `Invalid demo OTP. Please enter the documented demo code: ${DEMO_OTP_CODE}` };
    }

    const state = this.getDemoState();
    return {
      success: true,
      message: 'Demo identity verified successfully.',
      visitor: state.visitor,
      visitRecord: state.visitRecord,
    };
  }

  /**
   * Executes departure for the demo visitor.
   * Updates demo status to CHECKED_OUT and records server exit timestamp.
   */
  public static executeDemoCheckout(): CheckoutResult {
    const state = this.getDemoState();

    if (state.isExited || state.visitRecord.status === 'CHECKED_OUT') {
      return {
        success: false,
        alreadyCheckedOut: true,
        errorCode: 'ALREADY_CHECKED_OUT',
        message: 'Demo visitor has already completed departure.',
      };
    }

    const now = new Date().toISOString();
    state.isExited = true;
    state.exitTime = now;
    state.visitRecord.status = 'CHECKED_OUT';
    state.visitRecord.entryStatus = 'exited';
    state.visitRecord.exitStatus = 'exited_normal';
    state.visitRecord.exitTime = now;
    state.visitRecord.checkOutTime = now;

    this.saveDemoState(state);

    return {
      success: true,
      message: 'Campus departure successfully recorded (Demo Simulation).',
      visitor: state.visitor,
      visitRecord: state.visitRecord,
      checkoutTime: now,
    };
  }
}

