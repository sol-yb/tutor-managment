import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { accessToken, api, setAccessToken } from '../services/api';

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  role: 'SYSTEM_ADMIN' | 'TUTOR' | 'FAMILY';
  emailVerifiedAt: string | null;
  applicationStatus: string | null;
  applicationOnly?: boolean;
};

type AuthContextValue = {
  user: AuthUser | null;
  ready: boolean;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
  refreshUser: () => Promise<AuthUser>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const applicationToken = sessionStorage.getItem('tutor-application-token');
    if (applicationToken) setAccessToken(applicationToken);
    const startupToken = accessToken();
    api<AuthUser>('/auth/me')
      .then((response) => {
        if (active && accessToken() === startupToken) setUser(response.data);
      })
      .catch(() => {
        if (active && accessToken() === startupToken) {
          setUser(null);
          if (applicationToken) {
            sessionStorage.removeItem('tutor-application-token');
            setAccessToken(null);
          }
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user || user.applicationOnly) return;
    let active = true;
    const timer = window.setInterval(() => {
      api<AuthUser>('/auth/me')
        .then((response) => {
          if (active) setUser(response.data);
        })
        .catch((error: unknown) => {
          console.error('Could not refresh account approval status', error);
        });
    }, 30000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user?.id]);

  const login = (token: string, nextUser: AuthUser) => {
    setAccessToken(token);
    if (nextUser.applicationOnly) sessionStorage.setItem('tutor-application-token', token);
    else sessionStorage.removeItem('tutor-application-token');
    setUser(nextUser);
  };
  const logout = () => {
    void api('/auth/logout').catch((error: unknown) => {
      console.error('Could not revoke the server session during logout', error);
    });
    setAccessToken(null);
    sessionStorage.removeItem('tutor-application-token');
    setUser(null);
  };
  const refreshUser = async () => {
    const response = await api<AuthUser>('/auth/me');
    setUser(response.data);
    return response.data;
  };
  return <AuthContext.Provider value={{ user, ready, login, logout, refreshUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
