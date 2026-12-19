import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { fetchGatewayStatus } from '../lib/apiClient';
import {
  getAgentProfile,
  getPlatformConfig,
  getSellerProfile,
  getUserProfile,
} from '../lib/firestoreService';
import { DEFAULT_PLATFORM_CONFIG } from '../shared/businessRules';
import type {
  AgentProfile,
  GatewayStatus,
  PlatformConfig,
  SellerProfile,
  UserProfile,
} from '../shared/types';

const BOOTSTRAP_ADMIN_EMAIL = 'gyanandmanorajjan@gmail.com';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  sellerProfile: SellerProfile | null;
  agentProfile: AgentProfile | null;
  isAdmin: boolean;
  platformConfig: Omit<PlatformConfig, 'updatedBy' | 'updatedAt'>;
  gatewayStatus: GatewayStatus | null;
  profileLoading: boolean;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
  refreshProfiles: () => Promise<void>;
  refreshGatewayStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [sellerProfile, setSellerProfile] = useState<SellerProfile | null>(null);
  const [agentProfile, setAgentProfile] = useState<AgentProfile | null>(null);
  const [platformConfig, setPlatformConfig] = useState<Omit<PlatformConfig, 'updatedBy' | 'updatedAt'>>(
    DEFAULT_PLATFORM_CONFIG,
  );
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatus | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const refreshGatewayStatus = useCallback(async () => {
    try {
      const status = await fetchGatewayStatus();
      setGatewayStatus(status);
    } catch {
      setGatewayStatus({
        configured: false,
        provider: 'cashfree',
        activeProviders: [],
        keyIdPresent: false,
        keySecretPresent: false,
        webhookSecretPresent: false,
        mode: 'unconfigured',
        missingEnvVars: ['CASHFREE_APP_ID', 'CASHFREE_SECRET_KEY', 'CASHFREE_WEBHOOK_SECRET'],
        providers: {
          cashfree: {
            provider: 'cashfree',
            configured: false,
            checkoutReady: false,
            webhookReady: false,
            mode: 'unconfigured',
            missingEnvVars: ['CASHFREE_APP_ID', 'CASHFREE_SECRET_KEY', 'CASHFREE_WEBHOOK_SECRET'],
            webhookPath: '/api/webhooks/cashfree',
          },
        },
      });
    }
  }, []);

  const loadUserScopedData = useCallback(async (user: User | null) => {
    if (!user) {
      setUserProfile(null);
      setSellerProfile(null);
      setAgentProfile(null);
      return;
    }

    setProfileLoading(true);
    try {
      const [uProf, cfg] = await Promise.all([
        getUserProfile(user.uid),
        getPlatformConfig().catch(() => null),
      ]);
      setUserProfile(uProf);
      if (cfg) {
        setPlatformConfig({
          totalCommissionPct: cfg.totalCommissionPct,
          agentCommissionPct: cfg.agentCommissionPct,
          platformCommissionPct: cfg.platformCommissionPct,
          sellerMembershipFeeInr: cfg.sellerMembershipFeeInr,
          sellerMembershipMonths: cfg.sellerMembershipMonths,
          referralBonusTotalInr: cfg.referralBonusTotalInr,
          referrerShareInr: cfg.referrerShareInr,
          newAgentShareInr: cfg.newAgentShareInr,
          referralMinOrderInr: cfg.referralMinOrderInr,
          referralPayoutDelayDays: cfg.referralPayoutDelayDays,
        });
      }

      if (uProf?.role === 'seller') {
        const sProf = await getSellerProfile(user.uid);
        setSellerProfile(sProf);
        setAgentProfile(null);
      } else if (uProf?.role === 'agent') {
        const aProf = await getAgentProfile(user.uid);
        setAgentProfile(aProf);
        setSellerProfile(null);
      } else {
        setSellerProfile(null);
        setAgentProfile(null);
      }
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshGatewayStatus();
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      void loadUserScopedData(user);
    });
    return unsub;
  }, [loadUserScopedData, refreshGatewayStatus]);

  const signInWithGoogle = useCallback(async () => {
    const res = await signInWithPopup(auth, googleProvider);
    await loadUserScopedData(res.user);
    return res.user;
  }, [loadUserScopedData]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    setUserProfile(null);
    setSellerProfile(null);
    setAgentProfile(null);
  }, []);

  const refreshProfiles = useCallback(async () => {
    await loadUserScopedData(auth.currentUser);
  }, [loadUserScopedData]);

  const isAdmin = Boolean(
    firebaseUser?.emailVerified &&
      (firebaseUser.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL ||
        userProfile?.role === 'admin'),
  );

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        userProfile,
        sellerProfile,
        agentProfile,
        isAdmin,
        platformConfig,
        gatewayStatus,
        profileLoading,
        signInWithGoogle,
        signOutUser,
        refreshProfiles,
        refreshGatewayStatus,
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
