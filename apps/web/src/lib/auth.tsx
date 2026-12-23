'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthSessionResponse, AuthUser, MembershipSummary } from '@queueless/shared';
import { api, getStoredOrgId, getStoredToken, setStoredOrgId, setStoredToken } from './api';

interface AuthContextValue {
  user: AuthUser | null;
  memberships: MembershipSummary[];
  activeOrgId: string | null;
  activeMembership: MembershipSummary | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthSessionResponse>;
  applySession: (session: AuthSessionResponse) => void;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setActiveOrgId: (orgId: string) => void;
  setUser: (user: AuthUser | null) => void;
  can: (permission: string) => boolean;
  isOwner: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function pickOrgId(memberships: MembershipSummary[]): string | null {
  if (memberships.length === 0) return null;
  const stored = getStoredOrgId();
  if (stored && memberships.some((m) => m.organizationId === stored)) return stored;
  const active = memberships.find((m) => m.organizationStatus === 'ACTIVE');
  return (active ?? memberships[0]).organizationId;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const applySession = useCallback((session: AuthSessionResponse) => {
    setStoredToken(session.accessToken);
    setUser(session.user);
    setMemberships(session.memberships);
    const orgId = pickOrgId(session.memberships);
    setActiveOrgIdState(orgId);
    setStoredOrgId(orgId);
  }, []);

  const clear = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setMemberships([]);
    setActiveOrgIdState(null);
    setStoredOrgId(null);
  }, []);

  const refresh = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const me = await api<{ user: AuthUser; memberships: MembershipSummary[] }>('/auth/me', { org: false });
      setUser(me.user);
      setMemberships(me.memberships);
      const orgId = pickOrgId(me.memberships);
      setActiveOrgIdState(orgId);
      setStoredOrgId(orgId);
    } catch {
      clear();
    } finally {
      setLoading(false);
    }
  }, [clear]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const session = await api<AuthSessionResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
        auth: false,
        org: false,
      });
      applySession(session);
      return session;
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST', body: {}, org: false, retry: false });
    } catch {
      // session may already be expired; clear locally either way
    }
    clear();
  }, [clear]);

  const setActiveOrgId = useCallback((orgId: string) => {
    setActiveOrgIdState(orgId);
    setStoredOrgId(orgId);
  }, []);

  const activeMembership = useMemo(
    () => memberships.find((m) => m.organizationId === activeOrgId) ?? memberships[0] ?? null,
    [memberships, activeOrgId],
  );

  const can = useCallback(
    (permission: string) => {
      if (!activeMembership) return false;
      if (activeMembership.role === 'OWNER') return true;
      return activeMembership.permissions.includes(permission);
    },
    [activeMembership],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      memberships,
      activeOrgId,
      activeMembership,
      loading,
      login,
      applySession,
      logout,
      refresh,
      setActiveOrgId,
      setUser,
      can,
      isOwner: activeMembership?.role === 'OWNER',
    }),
    [user, memberships, activeOrgId, activeMembership, loading, login, applySession, logout, refresh, setActiveOrgId, can],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
