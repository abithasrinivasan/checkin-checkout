import { StorageService } from './storage';
import { FirestoreService } from './firestoreService';
import { isFirebaseConfigured } from './firebase';

export interface MigrationSummary {
  visitorsMigrated: number;
  groupsMigrated: number;
  recordsMigrated: number;
  logsMigrated: number;
  success: boolean;
  message: string;
}

export class MigrationService {
  /**
   * Migrate existing localStorage prototype records to Cloud Firestore
   */
  public static async migratePrototypeDataToFirestore(): Promise<MigrationSummary> {
    if (!isFirebaseConfigured) {
      return {
        visitorsMigrated: 0,
        groupsMigrated: 0,
        recordsMigrated: 0,
        logsMigrated: 0,
        success: false,
        message: 'Firebase is not yet configured. Please supply VITE_FIREBASE_* environment variables.',
      };
    }

    try {
      const visitors = StorageService.getVisitors();
      const groups = StorageService.getGroups();
      const records = StorageService.getVisitRecords();

      let vCount = 0;
      for (const v of visitors) {
        await FirestoreService.saveVisitor(v);
        vCount++;
      }

      let gCount = 0;
      for (const g of groups) {
        await FirestoreService.saveGroup(g);
        gCount++;
      }

      let rCount = 0;
      for (const r of records) {
        await FirestoreService.saveVisitRecord(r);
        rCount++;
      }

      return {
        visitorsMigrated: vCount,
        groupsMigrated: gCount,
        recordsMigrated: rCount,
        logsMigrated: 0,
        success: true,
        message: `Successfully migrated ${vCount} visitors, ${gCount} groups, and ${rCount} visit records to Cloud Firestore.`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Migration failed.';
      return {
        visitorsMigrated: 0,
        groupsMigrated: 0,
        recordsMigrated: 0,
        logsMigrated: 0,
        success: false,
        message: msg,
      };
    }
  }
}

