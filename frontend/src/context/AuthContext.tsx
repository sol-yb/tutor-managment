import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setAccessToken } from '../services/api';

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  role: 'SYSTEM_ADMIN' | 'TUTOR' | 'FAMILY';
};

type AuthContextValue = {
  user: AuthUser | null;
  ready: boolean;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    api<AuthUser>('/auth/me')
      .then((response) => {
        if (active) setUser(response.data);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const login = (token: string, nextUser: AuthUser) => {
    setAccessToken(token);
    setUser(nextUser);
  };
  const logout = () => {
    void api('/auth/logout').catch((error: unknown) => {
      console.error('Could not revoke the server session during logout', error);
    });
    setAccessToken(null);
    setUser(null);
  };
  return <AuthContext.Provider value={{ user, ready, login, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
