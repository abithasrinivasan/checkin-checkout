// Firebase configuration and mode detection
// Supports real Firebase setup when environment variables exist, with full transparency fallback to local mock store.

export interface FirebaseConfigStatus {
  isConfigured: boolean;
  projectId?: string;
  storageBucket?: string;
  authDomain?: string;
  modeLabel: string;
}

export const getFirebaseConfigStatus = (): FirebaseConfigStatus => {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;

  if (apiKey && projectId) {
    return {
      isConfigured: true,
      projectId,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      modeLabel: 'Firebase Production Cloud Connected',
    };
  }

  return {
    isConfigured: false,
    modeLabel: 'Transparent Frontend Demo Mode (Local Storage + Web APIs)',
  };
};

