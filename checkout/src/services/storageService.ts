/**
 * CampusPass Storage Service
 * -------------------------------------------------------------------------------------------------
 * Manages client storage persistence compatible with CampusPass Check-in Application.
 * Shares the exact storage keys and schema for local/demo mode and fallback operation.
 */

import { Visitor, VisitRecord, SecurityLog } from '../types';

export const STORAGE_KEYS = {
  VISITORS: 'campuspass_visitors',
  VISITS: 'campuspass_visits',
  VISITORS_V1: 'campuspass_visitors_v1',
  VISITS_V1: 'campuspass_visit_records_v1',
  AUDIT_LOGS: 'campuspass_audit_logs',
  SETTINGS: 'campuspass_settings',
  CREDENTIAL: 'campuspass_active_checkout_credential_v1',
  LEGACY_TOKEN: 'campuspass_active_visit_token',
  LEGACY_VISITOR_ID: 'campuspass_active_visitor_id',
};

export class StorageService {
  // --- 1. Visitors ---

  public static getVisitors(): Visitor[] {
    try {
      const v0 = localStorage.getItem(STORAGE_KEYS.VISITORS);
      const v1 = localStorage.getItem(STORAGE_KEYS.VISITORS_V1);
      const list0: Visitor[] = v0 ? JSON.parse(v0) : [];
      const list1: Visitor[] = v1 ? JSON.parse(v1) : [];
      
      const map = new Map<string, Visitor>();
      [...list0, ...list1].forEach((v) => {
        if (v && v.visitorId) map.set(v.visitorId, v);
      });
      return Array.from(map.values());
    } catch (e) {
      console.warn('[StorageService] Error loading visitors:', e);
      return [];
    }
  }

  public static getVisitorById(visitorId: string): Visitor | null {
    const visitors = this.getVisitors();
    return visitors.find((v) => v.visitorId === visitorId) || null;
  }

  public static saveVisitor(visitor: Visitor): void {
    const visitors = this.getVisitors();
    const index = visitors.findIndex((v) => v.visitorId === visitor.visitorId);
    if (index >= 0) {
      visitors[index] = { ...visitors[index], ...visitor, updatedAt: new Date().toISOString() };
    } else {
      visitors.push({ ...visitor, createdAt: visitor.createdAt || new Date().toISOString() });
    }
    const json = JSON.stringify(visitors);
    localStorage.setItem(STORAGE_KEYS.VISITORS, json);
    localStorage.setItem(STORAGE_KEYS.VISITORS_V1, json);
  }

  // --- 2. Visit Records ---

  public static getVisitRecords(): VisitRecord[] {
    try {
      const v0 = localStorage.getItem(STORAGE_KEYS.VISITS);
      const v1 = localStorage.getItem(STORAGE_KEYS.VISITS_V1);
      const list0: VisitRecord[] = v0 ? JSON.parse(v0) : [];
      const list1: VisitRecord[] = v1 ? JSON.parse(v1) : [];

      const map = new Map<string, VisitRecord>();
      [...list0, ...list1].forEach((r) => {
        if (r && r.visitId) map.set(r.visitId, r);
      });
      return Array.from(map.values());
    } catch (e) {
      console.warn('[StorageService] Error loading visit records:', e);
      return [];
    }
  }

  public static getVisitRecordById(visitId: string): VisitRecord | null {
    const records = this.getVisitRecords();
    return records.find((r) => r.visitId === visitId) || null;
  }

  public static getVisitRecordByVisitorId(visitorId: string): VisitRecord | null {
    const records = this.getVisitRecords();
    return records.find((r) => r.visitorId === visitorId) || null;
  }

  public static updateVisitRecord(visitId: string, updates: Partial<VisitRecord>): VisitRecord | null {
    const records = this.getVisitRecords();
    const index = records.findIndex((r) => r.visitId === visitId);
    if (index >= 0) {
      records[index] = {
        ...records[index],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      const json = JSON.stringify(records);
      localStorage.setItem(STORAGE_KEYS.VISITS, json);
      localStorage.setItem(STORAGE_KEYS.VISITS_V1, json);
      return records[index];
    }
    return null;
  }

  public static saveVisitRecord(record: VisitRecord): void {
    const records = this.getVisitRecords();
    const index = records.findIndex((r) => r.visitId === record.visitId);
    if (index >= 0) {
      records[index] = { ...records[index], ...record, updatedAt: new Date().toISOString() };
    } else {
      records.push({ ...record, createdAt: record.createdAt || new Date().toISOString() });
    }
    const json = JSON.stringify(records);
    localStorage.setItem(STORAGE_KEYS.VISITS, json);
    localStorage.setItem(STORAGE_KEYS.VISITS_V1, json);
  }

  // --- 3. Visitor Identification & OTP Lookup ---

  /**
   * Finds an active on-campus visit matching the given 10-digit phone number.
   * STRICT SECURITY: Only returns matches where visit status is 'INSIDE' (or 'approved_inside').
   */
  public static findActiveVisitByPhone(rawPhone: string): { activeVisit?: VisitRecord; visitor?: Visitor } {
    const matches = this.findAllActiveVisitsByPhone(rawPhone);
    if (matches.length > 0) {
      return matches[0];
    }

    // Return first visitor profile even if not active inside, so caller can give specific feedback
    const cleanDigits = rawPhone.replace(/\D/g, '');
    const suffix = cleanDigits.slice(-10);
    const visitors = this.getVisitors().filter((v) => {
      const vDigits = (v.phone || '').replace(/\D/g, '');
      return vDigits.endsWith(suffix);
    });

    return { visitor: visitors[0] };
  }

  /**
   * Finds ALL active on-campus visits matching the given 10-digit phone number.
   * Essential for delegations and group contingents with multiple registered members.
   */
  public static findAllActiveVisitsByPhone(rawPhone: string): { activeVisit: VisitRecord; visitor: Visitor }[] {
    const cleanDigits = rawPhone.replace(/\D/g, '');
    if (cleanDigits.length < 10) return [];
    const suffix = cleanDigits.slice(-10);

    const visitors = this.getVisitors().filter((v) => {
      const vDigits = (v.phone || '').replace(/\D/g, '');
      return vDigits.endsWith(suffix);
    });

    if (visitors.length === 0) return [];

    const records = this.getVisitRecords();
    const results: { activeVisit: VisitRecord; visitor: Visitor }[] = [];

    for (const v of visitors) {
      const activeVisit = records.find(
        (r) => r.visitorId === v.visitorId && (r.status === 'INSIDE' || r.entryStatus === 'approved_inside')
      );
      if (activeVisit) {
        results.push({ activeVisit, visitor: v });
      }
    }

    return results;
  }

  // --- 4. Audit Logging ---

  public static getAuditLogs(): SecurityLog[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  public static saveAuditLog(log: SecurityLog): void {
    try {
      const logs = this.getAuditLogs();
      logs.unshift(log);
      if (logs.length > 500) logs.pop();
      localStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(logs));
    } catch (e) {
      console.warn('[StorageService] Error saving audit log:', e);
    }
  }
}

