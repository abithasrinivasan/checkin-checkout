import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User as FirebaseUser,
  IdTokenResult,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../services/firebase';
import { StorageService } from '../services/storage';
import { SecurityUser, SecurityRole } from '../types';

interface AuthSession {
  user: SecurityUser;
  token: string;
  expiresAt: number;
}

interface AuthContextType {
  user: SecurityUser | null;
  firebaseUser: FirebaseUser | null;
  role: SecurityRole | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSecurity: boolean;
  isLoading: boolean;
  isDemoMode: boolean;
  login: (identifier: string, secret: string) => Promise<{ success: boolean; message: string }>;
  logout: () => Promise<void>;
  refreshToken: () => Promise<void>;
  switchShift?: (shift: 'MORNING' | 'AFTERNOON' | 'NIGHT') => void;
}

const AUTH_STORAGE_KEY = 'campuspass_staff_session';
const SESSION_DURATION_HOURS = 8;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<SecurityUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);

  // In production builds, Demo Mode is strictly prohibited
  const isProduction = import.meta.env.PROD;
  const isDemoMode = !isFirebaseConfigured && !isProduction;

  // Active session expiration background timer
  useEffect(() => {
    if (!sessionExpiresAt) return;

    const interval = setInterval(() => {
      if (Date.now() > sessionExpiresAt) {
        console.warn('[CampusPass] Staff shift session expired. Forcing sign-out.');
        logout();
      }
    }, 30000); // Check every 30 seconds

    return () => clearInterval(interval);
  }, [sessionExpiresAt]);

  // Restore session or listen to Firebase Auth state on mount
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        if (isFirebaseConfigured && auth) {
          // Listen to Firebase Auth state
          const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
            if (fbUser) {
              setFirebaseUser(fbUser);
              try {
                // Force-refresh token to retrieve latest custom claims from server
                const tokenResult: IdTokenResult = await fbUser.getIdTokenResult(true);
                const serverRole = tokenResult.claims.role as SecurityRole | undefined;

                if (!serverRole) {
                  console.warn('[CampusPass] Access Denied: User has no server-verified custom role claim.');
                  if (auth) await firebaseSignOut(auth);
                  setUser(null);
                  setFirebaseUser(null);
                  setIsLoading(false);
                  return;
                }

                // Fetch staff profile from Firestore /securityUsers/{uid}
                let staffProfile: SecurityUser | null = null;
                if (db) {
                  const userDoc = await getDoc(doc(db, 'securityUsers', fbUser.uid));
                  if (userDoc.exists()) {
                    staffProfile = userDoc.data() as SecurityUser;
                  }
                }

                if (!staffProfile) {
                  staffProfile = {
                    userId: fbUser.uid,
                    fullName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Authorized Staff',
                    badgeNumber: 'BDG-FB',
                    role: serverRole, // Authoritative server claim
                    assignedGateId: 'gate-01',
                    assignedGateName: 'North Main Gate',
                    activeShift: 'MORNING',
                    isActive: true,
                  };
                } else {
                  // Strictly override any client/document role with server custom claim
                  staffProfile.role = serverRole;
                }

                if (!staffProfile.isActive) {
                  console.warn('[CampusPass] Deactivated staff account blocked.');
                  if (auth) await firebaseSignOut(auth);
                  setUser(null);
                  setFirebaseUser(null);
                  setIsLoading(false);
                  return;
                }

                const expires = Date.now() + SESSION_DURATION_HOURS * 60 * 60 * 1000;
                setSessionExpiresAt(expires);
                setUser(staffProfile);
                setIsLoading(false);
                return;
              } catch (e) {
                console.warn('[CampusPass] Error verifying Firebase custom claims:', e);
              }
            } else {
              setFirebaseUser(null);
            }

            // In production, NEVER fall back to local storage roles
            if (!isProduction) {
              restoreLocalSession();
            } else {
              setUser(null);
            }
            setIsLoading(false);
          });

          return () => unsubscribe();
        } else {
          // Pure local development demo mode (strictly disabled in production)
          if (!isProduction) {
            restoreLocalSession();
          } else {
            console.error('[CampusPass] Critical: Firebase credentials missing in production environment.');
            setUser(null);
          }
          setIsLoading(false);
        }
      } catch (err) {
        console.error('[CampusPass] Auth initialization failure:', err);
        setIsLoading(false);
      }
    };

    initializeAuth();
  }, [isFirebaseConfigured, isProduction]);

  const restoreLocalSession = () => {
    // Never trust local storage in production
    if (isProduction) {
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem(AUTH_STORAGE_KEY);
      setUser(null);
      return;
    }

    try {
      const raw = sessionStorage.getItem(AUTH_STORAGE_KEY) || localStorage.getItem(AUTH_STORAGE_KEY);
      if (!raw) {
        setUser(null);
        return;
      }

      const session: AuthSession = JSON.parse(raw);
      if (Date.now() > session.expiresAt) {
        sessionStorage.removeItem(AUTH_STORAGE_KEY);
        localStorage.removeItem(AUTH_STORAGE_KEY);
        setUser(null);
        return;
      }

      // Check if user is still active in staff roster
      const freshUser = StorageService.getSecurityUsers().find((u) => u.userId === session.user.userId);
      if (freshUser && !freshUser.isActive) {
        sessionStorage.removeItem(AUTH_STORAGE_KEY);
        localStorage.removeItem(AUTH_STORAGE_KEY);
        setUser(null);
        return;
      }

      setSessionExpiresAt(session.expiresAt);
      setUser(freshUser || session.user);
    } catch {
      setUser(null);
    }
  };

  const persistSession = (staffUser: SecurityUser) => {
    const expires = Date.now() + SESSION_DURATION_HOURS * 60 * 60 * 1000;
    setSessionExpiresAt(expires);

    // Only persist to localStorage in development demo mode
    if (!isProduction) {
      const session: AuthSession = {
        user: staffUser,
        token: `CP-DEV-STAFF-${Date.now().toString(36)}`,
        expiresAt: expires,
      };
      sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    }
    setUser(staffUser);
  };

  /**
   * Refreshes the user's ID token from Firebase Auth and updates role state.
   */
  const refreshToken = async () => {
    if (auth?.currentUser) {
      try {
        const tokenResult = await auth.currentUser.getIdTokenResult(true);
        const serverRole = tokenResult.claims.role as SecurityRole | undefined;

        if (serverRole && user) {
          setUser({ ...user, role: serverRole });
        } else if (!serverRole) {
          console.warn('[CampusPass] Token refreshed with no valid role claim. Logging out.');
          await logout();
        }
      } catch (err) {
        console.error('[CampusPass] Failed to refresh ID token:', err);
      }
    }
  };

  /**
   * Unified Staff Login
   */
  const login = async (identifier: string, secret: string): Promise<{ success: boolean; message: string }> => {
    setIsLoading(true);
    const cleanId = identifier.trim().toLowerCase();
    const cleanSecret = secret.trim();

    try {
      // 1. Production / Firebase Authentication flow
      if (isFirebaseConfigured && auth && cleanId.includes('@')) {
        try {
          const cred = await signInWithEmailAndPassword(auth, cleanId, cleanSecret);
          setFirebaseUser(cred.user);

          // Force-refresh token to retrieve server custom claims
          const tokenResult = await cred.user.getIdTokenResult(true);
          const serverRole = tokenResult.claims.role as SecurityRole | undefined;

          if (!serverRole) {
            if (auth) await firebaseSignOut(auth);
            setIsLoading(false);
            return {
              success: false,
              message: 'Access Denied: Your account does not have a server-assigned role claim. Contact Administrator.',
            };
          }

          // Retrieve profile from Firestore
          let staffProfile: SecurityUser | null = null;
          if (db) {
            const userDoc = await getDoc(doc(db, 'securityUsers', cred.user.uid));
            if (userDoc.exists()) {
              staffProfile = userDoc.data() as SecurityUser;
            }
          }

          if (!staffProfile) {
            staffProfile = {
              userId: cred.user.uid,
              fullName: cred.user.displayName || cred.user.email?.split('@')[0] || 'Staff Member',
              badgeNumber: 'BDG-FB',
              role: serverRole,
              assignedGateId: 'gate-01',
              assignedGateName: 'North Main Gate',
              activeShift: 'MORNING',
              isActive: true,
            };
          } else {
            staffProfile.role = serverRole;
          }

          if (!staffProfile.isActive) {
            if (auth) await firebaseSignOut(auth);
            setIsLoading(false);
            return { success: false, message: 'This staff account has been deactivated by administration.' };
          }

          persistSession(staffProfile);
          setIsLoading(false);
          return { success: true, message: `Welcome, ${staffProfile.fullName} (${staffProfile.role}).` };
        } catch (firebaseErr: any) {
          setIsLoading(false);
          return { success: false, message: firebaseErr.message || 'Firebase authentication failed.' };
        }
      }

      // 2. Reject demo login attempts in production
      if (isProduction) {
        setIsLoading(false);
        return {
          success: false,
          message: 'Demo credentials and offline mode are permanently disabled in production builds.',
        };
      }

      // 3. Development / Demo Mode Verification (DEV only)
      const staffUsers = StorageService.getSecurityUsers();
      const matched = staffUsers.find(
        (u) =>
          u.userId.toLowerCase() === cleanId ||
          u.badgeNumber.toLowerCase() === cleanId ||
          (u.fullName.toLowerCase().includes(cleanId) && cleanId.length > 3) ||
          (u.role === 'ADMIN' && cleanId === 'admin') ||
          (u.role !== 'ADMIN' && cleanId === 'guard')
      );

      if (!matched) {
        setIsLoading(false);
        return { success: false, message: 'Invalid staff credentials or badge number.' };
      }

      if (!matched.isActive) {
        setIsLoading(false);
        return { success: false, message: 'This staff account has been disabled. Contact Campus Administration.' };
      }

      if (cleanSecret && cleanSecret !== '123456' && cleanSecret !== 'admin123' && cleanSecret !== 'pass123') {
        setIsLoading(false);
        return { success: false, message: 'Incorrect PIN/password. (Demo PIN: 123456)' };
      }

      StorageService.updateSecurityUser(matched.userId, {
        lastLoginAt: new Date().toISOString(),
      });

      persistSession(matched);
      setIsLoading(false);
      return { success: true, message: `Authenticated as ${matched.fullName} (${matched.role}).` };
    } catch (err: unknown) {
      setIsLoading(false);
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      return { success: false, message: msg };
    }
  };

  const logout = async () => {
    try {
      if (isFirebaseConfigured && auth) {
        await firebaseSignOut(auth);
      }
    } catch (e) {
      console.warn('[CampusPass] Sign out error:', e);
    } finally {
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem(AUTH_STORAGE_KEY);
      setUser(null);
      setFirebaseUser(null);
      setSessionExpiresAt(null);
    }
  };

  const role = user?.role || null;
  const isAuthenticated = Boolean(user && user.isActive);
  const isAdmin = role === 'ADMIN';
  const isSecurity = role === 'GUARD' || role === 'HEAD_SECURITY' || role === 'SECURITY';

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        role,
        isAuthenticated,
        isAdmin,
        isSecurity,
        isLoading,
        isDemoMode,
        login,
        logout,
        refreshToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
