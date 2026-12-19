import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  checkHasApprovedAdmin,
  completePasswordReset,
  createInitialAdminAccount,
  getCurrentUserProfile,
  requestInstructorAccount,
  sendPasswordResetEmail,
  signInWithPassword,
  signOutUser,
  updateUserPassword,
  type AdminAccountPayload,
  type AdminCreationResult,
  type InstructorRequestPayload,
  type InstructorRequestResult,
} from '../services/dataService';
import type { UserProfile } from '../types';

function detectRecoveryFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const searchParams = new URLSearchParams(window.location.search);
  return (
    hashParams.get('type') === 'recovery' ||
    searchParams.get('type') === 'recovery'
  );
}

function getRecoveryTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const searchParams = new URLSearchParams(window.location.search);
  const token = searchParams.get('token')?.trim();
  return token || null;
}

function clearRecoveryUrlParams(): void {
  if (typeof window === 'undefined') return;
  if (window.location.hash || window.location.search) {
    window.history.replaceState(null, '', window.location.pathname);
  }
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  isDemoMode: boolean;
  hasApprovedAdmin: boolean;
  isPasswordRecovery: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
  signIn: (email: string, password: string) => Promise<UserProfile>;
  requestInstructor: (payload: InstructorRequestPayload) => Promise<InstructorRequestResult>;
  bootstrapInitialAdmin: (payload: AdminAccountPayload) => Promise<AdminCreationResult>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  enterDemoRecovery: (email?: string) => void;
  cancelPasswordRecovery: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [hasApprovedAdmin, setHasApprovedAdmin] = useState<boolean>(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() =>
    detectRecoveryFromUrl()
  );
  const [recoveryToken, setRecoveryToken] = useState<string | null>(() =>
    getRecoveryTokenFromUrl()
  );
  const [demoRecoveryEmail, setDemoRecoveryEmail] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);

  const refreshProfile = useCallback(async () => {
    try {
      const [profile, adminExists] = await Promise.all([
        getCurrentUserProfile(),
        checkHasApprovedAdmin(),
      ]);
      setUser(profile);
      setHasApprovedAdmin(adminExists);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    setAuthNotice(null);
    const profile = await signInWithPassword(email, password);
    setUser(profile);
    if (profile.role === 'admin' && profile.approval_status === 'approved') {
      setHasApprovedAdmin(true);
    }
    return profile;
  }, []);

  const requestInstructor = useCallback(async (payload: InstructorRequestPayload) => {
    setAuthNotice(null);
    const res = await requestInstructorAccount(payload);
    if (res.profile) {
      setUser(res.profile);
    }
    return res;
  }, []);

  const bootstrapInitialAdmin = useCallback(async (payload: AdminAccountPayload) => {
    setAuthNotice(null);
    const res = await createInitialAdminAccount(payload);
    if (res.profile) {
      setUser(res.profile);
      setHasApprovedAdmin(true);
    } else {
      const adminExists = await checkHasApprovedAdmin();
      setHasApprovedAdmin(adminExists);
    }
    return res;
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(email);
  }, []);

  const enterDemoRecovery = useCallback((email?: string) => {
    setDemoRecoveryEmail(email?.trim().toLowerCase() || null);
    setIsPasswordRecovery(true);
  }, []);

  const updatePassword = useCallback(
    async (newPassword: string) => {
      if (recoveryToken) {
        await completePasswordReset(recoveryToken, newPassword);
        clearRecoveryUrlParams();
        setRecoveryToken(null);
        setDemoRecoveryEmail(null);
        setIsPasswordRecovery(false);
        setAuthNotice('Password updated successfully. You can now sign in.');
        return;
      }
      await updateUserPassword(newPassword, demoRecoveryEmail ?? user?.email);
      clearRecoveryUrlParams();
      setDemoRecoveryEmail(null);
      setIsPasswordRecovery(false);
      setAuthNotice('Password updated successfully.');
      await refreshProfile();
    },
    [recoveryToken, demoRecoveryEmail, user?.email, refreshProfile]
  );

  const cancelPasswordRecovery = useCallback(async () => {
    clearRecoveryUrlParams();
    setRecoveryToken(null);
    setDemoRecoveryEmail(null);
    setIsPasswordRecovery(false);
    await signOutUser();
    setUser(null);
  }, []);

  const signOut = useCallback(async () => {
    clearRecoveryUrlParams();
    setIsPasswordRecovery(false);
    setAuthNotice(null);
    await signOutUser();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isDemoMode: false,
        hasApprovedAdmin,
        isPasswordRecovery,
        authNotice,
        clearAuthNotice,
        signIn,
        requestInstructor,
        bootstrapInitialAdmin,
        sendPasswordReset,
        updatePassword,
        enterDemoRecovery,
        cancelPasswordRecovery,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
