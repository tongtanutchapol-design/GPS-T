import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, ApiError, setUnauthorizedHandler } from '../services/api';
import { resetConfig } from './config';
import { Loading } from '../components/ui';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User) => void;
}

const AuthContext = createContext<AuthState | null>(null);
export const useAuth = () => useContext(AuthContext)!;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    api.get<{ user: User }>('/auth/me').then(
      (r) => setUser(r.user),
      (err) => {
        // Offline at launch: keep the last known user so an active trip can keep recording.
        if (err instanceof ApiError && err.status === 0) {
          const cachedUser = localStorage.getItem('mt_user');
          if (cachedUser) setUser(JSON.parse(cachedUser) as User);
        }
      },
    ).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return; // before /auth/me settles, user is null only because it is unknown: keep the cache for the offline fallback
    if (user) localStorage.setItem('mt_user', JSON.stringify(user)); // name/role only, no token
    else localStorage.removeItem('mt_user');
  }, [user, ready]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api.post<{ user: User }>('/auth/login', { email, password });
    resetConfig();
    setUser(r.user);
  }, []);
  const register = useCallback(async (name: string, email: string, password: string) => {
    const r = await api.post<{ user: User }>('/auth/register', { name, email, password });
    resetConfig();
    setUser(r.user);
  }, []);
  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => {});
    setUser(null);
  }, []);

  return <AuthContext.Provider value={{ user, ready, login, register, logout, setUser }}>{children}</AuthContext.Provider>;
}

export function RequireAuth({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && user.role !== 'ADMIN') return <Navigate to="/" replace />;
  return <>{children}</>;
}
