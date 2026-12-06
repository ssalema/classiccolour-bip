import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isSessionRejected, setSessionExpiredHandler, takeSessionRestore, tokenStore } from '../api/http';
import { authApi } from '../api/services';
import { clearPersistedQueries } from '../api/queryPersistence';
import { clearSessionHint, readSessionHint, saveSessionHint } from '../api/sessionHint';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  // Last signed-in user in this tab, so the layout renders while the session is checked.
  const [user, setUser] = useState(readSessionHint);
  // loading | authenticated | guest | unreachable (server could not confirm the session)
  const [status, setStatus] = useState('loading');
  const [sessionError, setSessionError] = useState(null);
  const [retrying, setRetrying] = useState(false);

  const clearSession = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setStatus('guest');
    // Drop cached private data; keep public settings for the login screen.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'settings' });
    clearPersistedQueries();
    clearSessionHint();
  }, [queryClient]);

  useEffect(() => {
    if (status === 'authenticated' && user) saveSessionHint(user);
  }, [status, user]);

  /** Restores the session from the refresh cookie; only a server rejection signs out. */
  const restoreSession = useCallback(() => {
    setRetrying(true);
    // The first call picks up the refresh main.jsx started before rendering.
    return takeSessionRestore()
      .then((data) => {
        setUser(data.user);
        setSessionError(null);
        setStatus('authenticated');
      })
      .catch((error) => {
        setSessionError(error);
        // A rejected session also drops the data restored from this tab's cache.
        if (isSessionRejected(error)) clearSession();
        else setStatus('unreachable');
      })
      .finally(() => setRetrying(false));
  }, [clearSession]);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  // Retry automatically when the device is back online.
  useEffect(() => {
    if (status !== 'unreachable') return undefined;
    const retry = () => restoreSession();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [status, restoreSession]);

  useEffect(() => {
    setSessionExpiredHandler(clearSession);
  }, [clearSession]);

  const login = useCallback(async (credentials) => {
    const { data } = await authApi.login(credentials);
    tokenStore.set(data.accessToken);
    setUser(data.user);
    setStatus('authenticated');
    return data.user;
  }, []);

  /** Signs out only after the server revokes the cookie, or a reload would sign back in. */
  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch (error) {
      // The server no longer knows this session: it is already over.
      if (!isSessionRejected(error)) throw error;
    }
    clearSession();
  }, [clearSession]);

  const applySession = useCallback(({ user: nextUser, accessToken }) => {
    if (accessToken) tokenStore.set(accessToken);
    if (nextUser) setUser(nextUser);
  }, []);

  const value = useMemo(
    () => ({
      user, status, isAuthenticated: status === 'authenticated', login, logout, applySession, restoreSession, sessionError, retrying,
    }),
    [user, status, login, logout, applySession, restoreSession, sessionError, retrying],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
