import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage, isFirebaseConfigured } from './firebase';

export class FirebaseStorageService {
  private static readonly MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB limit

  /**
   * Upload visitor face snapshot to private Firebase Storage bucket path.
   * Path format: visitors/{visitorId}/face_snapshot.jpg
   */
  public static async uploadVisitorPhoto(
    visitorId: string,
    dataUrl: string
  ): Promise<{ storagePath: string; url?: string }> {
    if (!isFirebaseConfigured || !storage) {
      // In demo mode, return the client-side dataUrl directly
      return {
        storagePath: `local://visitors/${visitorId}/face_snapshot.jpg`,
        url: dataUrl,
      };
    }

    try {
      // Convert data URL to Blob
      const response = await fetch(dataUrl);
      const blob = await response.blob();

      // Validate size
      if (blob.size > this.MAX_FILE_SIZE_BYTES) {
        throw new Error('Photo size exceeds 2 MB limit. Please take another photo.');
      }

      // Storage reference
      const storagePath = `visitors/${visitorId}/face_snapshot.jpg`;
      const fileRef = ref(storage, storagePath);

      // Upload metadata
      const metadata = {
        contentType: 'image/jpeg',
        customMetadata: {
          visitorId,
          uploadedAt: new Date().toISOString(),
          system: 'CampusPass-VMS',
        },
      };

      const result = await uploadBytes(fileRef, blob, metadata);
      const url = await getDownloadURL(result.ref);

      return {
        storagePath,
        url,
      };
    } catch (err: unknown) {
      console.warn('[Firebase Storage] Photo upload failed, using client dataUrl fallback:', err);
      return {
        storagePath: `fallback://visitors/${visitorId}/face_snapshot.jpg`,
        url: dataUrl,
      };
    }
  }

  /**
   * Delete visitor photo (e.g. for DPDP Act 2023 retention compliance cleanup)
   */
  public static async deleteVisitorPhoto(storagePath: string): Promise<boolean> {
    if (!isFirebaseConfigured || !storage || storagePath.startsWith('local://')) {
      return true;
    }

    try {
      const fileRef = ref(storage, storagePath);
      await deleteObject(fileRef);
      return true;
    } catch {
      return false;
    }
  }
}

