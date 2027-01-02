import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import axios from 'axios';
import { supabase } from '../lib/supabase';
import { authFetch } from '../utils/authFetch';
import apiClient from '../utils/apiClient';
import { mergeAuthHeaders } from '../utils/authHeaders';
import { clearAccountStorage } from '../utils/accountStorage';

const AuthContext = createContext(null);

export function stripAuthToken(userObj) {
  if (!userObj || typeof userObj !== 'object') return null;
  const { access_token: _at, token: _t, ...safeUser } = userObj;
  return safeUser;
}

function isSafeRetryRequestUrl(requestUrl) {
  try {
    if (!requestUrl) return false;
    const raw = String(requestUrl).trim();
    if (!raw) return false;

    // Always allow relative API paths.
    if (raw.startsWith('/api/')) return true;

    // Allow absolute URLs only for configured API origin or current origin.
    const baseOrigin = window.location.origin;
    const resolved = new URL(raw, baseOrigin);
    const configuredApiOrigin = (() => {
      try {
        const fromEnv = import.meta.env.VITE_API_URL;
        return fromEnv ? new URL(fromEnv, baseOrigin).origin : null;
      } catch {
        return null;
      }
    })();

    if (resolved.origin === baseOrigin && resolved.pathname.startsWith('/api/')) return true;
    if (configuredApiOrigin && resolved.origin === configuredApiOrigin && resolved.pathname.startsWith('/api/')) return true;

    return false;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('user');
      const token = localStorage.getItem('token');
      if (token && stored) {
        axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
        return JSON.parse(stored);
      }
      return null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState(() => {
    try {
      const token = localStorage.getItem('token');
      const stored = localStorage.getItem('user');
      // If we already have a valid token and cached user, don't block the UI
      if (token && stored) {
        return false;
      }
      // If there is no token and no Supabase, user is definitely unauthenticated
      if (!token && !supabase) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  });

  axios.defaults.withCredentials = true;

  // Fix #9: use a ref so the interceptor always calls the latest refreshSession
  const refreshSessionRef = useRef(null);
  // Deduplicate in-flight token refresh requests across concurrent calls
  const refreshPromiseRef = useRef(null);

  useEffect(() => {
    let mounted = true;

    const initializeAuth = async () => {
      try {
        if (supabase) {
          // Timeout getSession so slow network or Supabase latency does not block startup
          const sessionPromise = supabase.auth.getSession();
          const timeoutPromise = new Promise((resolve) =>
            setTimeout(() => resolve({ data: { session: null }, timeout: true }), 2000)
          );

          const { data: { session } } = await Promise.race([sessionPromise, timeoutPromise]);

          if (session) {
            const token = session.access_token;
            localStorage.setItem('token', token);
            axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;

            const userMetadata = session.user.user_metadata || {};
            const initialUser = {
              id: session.user.id,
              email: session.user.email,
              fullName: userMetadata.full_name || session.user.email?.split('@')[0],
              role: session.user.app_metadata?.role || userMetadata.role || 'user',
              subscriptionTier: 'free',
              experienceLevel: 'beginner',
              ...userMetadata,
            };

            // Immediately unblock UI with session/cached user
            if (mounted) {
              setUser((prev) => prev || initialUser);
              setLoading(false);
            }

            // Sync full profile in the background without blocking app startup
            apiClient.get('/api/user/profile', { timeout: 5000 })
              .then((response) => {
                if (!mounted) return;
                const profileData = response?.user || response?.data?.user;
                if (profileData) {
                  const fullUser = {
                    ...initialUser,
                    ...profileData,
                    fullName: profileData.fullName || userMetadata.full_name,
                    subscriptionTier: profileData.subscriptionTier || 'free',
                    experienceLevel: profileData.experienceLevel || 'beginner',
                    role: profileData.role || session.user.app_metadata?.role || userMetadata.role || 'user',
                  };
                  setUser(fullUser);
                  localStorage.setItem('user', JSON.stringify(stripAuthToken(fullUser)));
                }
              })
              .catch((err) => {
                console.warn('Background profile sync note:', err?.message || err);
                if (mounted) {
                  localStorage.setItem('user', JSON.stringify(stripAuthToken(initialUser)));
                }
              });

            return;
          }
        }

        const token = localStorage.getItem('token');
        const userData = localStorage.getItem('user');

        if (token && userData && mounted) {
          try {
            setUser(JSON.parse(userData));
            axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
          } catch {}
        } else if (userData && mounted) {
          // Cookie-backed web session probe (no access token required in localStorage)
          try {
            const response = await apiClient.get('/api/user/profile', { skipAuthRefresh: true, timeout: 4000 });
            const profileData = response?.user || response?.data?.user;
            if (profileData && mounted) {
              setUser(profileData);
              localStorage.setItem('user', JSON.stringify(stripAuthToken(profileData)));
            }
          } catch {
            // Leave unauthenticated if cookie session is absent or expired
          }
        }

      } catch (error) {
        console.error('Auth initialization error:', error);
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('refreshToken');
        clearAccountStorage();
      } finally {
        if (mounted) setLoading(false);
      }
    };

    initializeAuth();

    let subscription = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (!mounted) return;

        if (event === 'SIGNED_IN' && session) {
          try {
            const prevRaw = localStorage.getItem('user');
            const prevUser = prevRaw ? JSON.parse(prevRaw) : null;
            if (prevUser?.id && prevUser.id !== session.user.id) {
              clearAccountStorage(prevUser.id);
            }
          } catch { /* ignore */ }
          const token = session.access_token;
          localStorage.setItem('token', token);
          axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;

          const userMetadata = session.user.user_metadata || {};
          const initialUser = {
            id: session.user.id,
            email: session.user.email,
            fullName: userMetadata.full_name || session.user.email?.split('@')[0],
            role: session.user.app_metadata?.role || userMetadata.role || 'user',
            subscriptionTier: 'free',
            experienceLevel: 'beginner',
            ...userMetadata,
          };

          if (mounted) {
            setUser((prev) => prev || initialUser);
            setLoading(false);
          }

          apiClient.get('/api/user/profile', { timeout: 5000 })
            .then((response) => {
              if (!mounted) return;
              const profileData = response?.user || response?.data?.user;
              if (profileData) {
                const fullUser = {
                  ...initialUser,
                  ...profileData,
                  fullName: profileData.fullName || userMetadata.full_name,
                  role: profileData.role || session.user.app_metadata?.role || userMetadata.role || 'user',
                };
                setUser(fullUser);
                localStorage.setItem('user', JSON.stringify(stripAuthToken(fullUser)));
              }
            })
            .catch((e) => {
              console.warn('Profile fetch note in background:', e?.message || e);
            });
        } else if (event === 'SIGNED_OUT') {
          let prevUserId = null;
          try {
            const prevRaw = localStorage.getItem('user');
            prevUserId = prevRaw ? JSON.parse(prevRaw)?.id : null;
          } catch { /* ignore */ }
          clearAccountStorage(prevUserId);
          if (mounted) {
            setUser(null);
            localStorage.removeItem('token');
            localStorage.removeItem('refreshToken');
            localStorage.removeItem('user');
          }
        }
      });
      subscription = data.subscription;
    }

    return () => {
      mounted = false;
      if (subscription) subscription.unsubscribe();
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const response = await apiClient.post(
      '/api/auth/login',
      { email: email.trim().toLowerCase(), password },
      { skipAuthRefresh: true, skipRetry: true }
    );
    const payload = response?.data ?? response ?? {};
    const token = payload?.token ?? response?.token;
    const user = payload?.user ?? response?.user;

    if (token) {
      try {
        const prevRaw = localStorage.getItem('user');
        const prevUser = prevRaw ? JSON.parse(prevRaw) : null;
        if (prevUser?.id && prevUser.id !== user?.id) {
          clearAccountStorage(prevUser.id);
        }
      } catch { /* ignore */ }
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(stripAuthToken(user)));
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      setUser(user);
    }

    return user;
  }, []);

  const loginWithGoogle = useCallback(async () => {
    if (!supabase) throw new Error('Supabase Authentication is not configured. Please check your .env file.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/dashboard' }
    });
    if (error) throw error;
  }, []);

  const loginWithGithub = useCallback(async () => {
    if (!supabase) throw new Error('Supabase Authentication is not configured.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'github',
      options: { redirectTo: window.location.origin + '/dashboard' }
    });
    if (error) throw error;
  }, []);

  const loginWithLinkedin = useCallback(async () => {
    if (!supabase) throw new Error('Supabase Authentication is not configured.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'linkedin_oidc',
      options: { redirectTo: window.location.origin + '/dashboard' }
    });
    if (error) throw error;
  }, []);

  // Fix #4: signup now returns the user object so callers can redirect to /check-email
  const signup = useCallback(async (email, password, fullName) => {
    const response = await apiClient.post(
      '/api/auth/signup',
      { email: email.trim().toLowerCase(), password, fullName: fullName.trim() },
      { skipAuthRefresh: true, skipRetry: true }
    );
    const payload = response?.data ?? response ?? {};
    const token = payload?.token ?? response?.token;
    const user = payload?.user ?? response?.user;

    if (token) {
      try {
        const prevRaw = localStorage.getItem('user');
        const prevUser = prevRaw ? JSON.parse(prevRaw) : null;
        if (prevUser?.id && prevUser.id !== user?.id) {
          clearAccountStorage(prevUser.id);
        }
      } catch { /* ignore */ }
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(stripAuthToken(user)));
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
      setUser(user);
    }

    return user || payload?.user || payload;
  }, []);

  const logout = useCallback(async () => {
    let prevUserId = null;
    try {
      const prevRaw = localStorage.getItem('user');
      prevUserId = prevRaw ? JSON.parse(prevRaw)?.id : null;
    } catch { /* ignore */ }
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
      const logoutResponse = await authFetch('/api/auth/logout', { method: 'POST' });
      if (!logoutResponse.ok) {
        console.warn('Session cookie cleanup failed:', logoutResponse.status);
      }
    } catch (err) {
      console.warn('Logout request failed:', err);
    } finally {
      clearAccountStorage(prevUserId);
      localStorage.removeItem('token');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('user');
      delete axios.defaults.headers.common['Authorization'];
      setUser(null);
    }
  }, []);

  const refreshSession = useCallback(() => {
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }

    refreshPromiseRef.current = (async () => {
      let data = { session: null };
      let error = null;

      try {
        if (supabase) {
          const result = await supabase.auth.refreshSession();
          data = result.data;
          error = result.error;
        }

        if (!error && data?.session) {
          const token = data.session.access_token;
          localStorage.setItem('token', token);
          axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
          return true;
        }

        try {
          const refreshToken = localStorage.getItem('refreshToken');
          const response = await apiClient.post(
            '/api/auth/refresh',
            refreshToken ? { refreshToken } : {},
            { skipAuthRefresh: true, skipRetry: true }
          );
          const payload = response?.data ?? response ?? {};
          const token = payload?.token;
          if (!token) {
            throw new Error('Refresh returned no token');
          }
          localStorage.setItem('token', token);
          axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
          return true;
        } catch {
          logout();
          return false;
        }
      } catch (err) {
        console.error('Refresh session failed:', err);
        logout();
        return false;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    return refreshPromiseRef.current;
  }, [logout]);

  // Fix #9: keep ref in sync so the interceptor always has the latest function
  refreshSessionRef.current = refreshSession;

  const isAdmin = user?.role === 'admin';

  const getAuthHeaders = useCallback((extraHeaders = {}) => {
    return mergeAuthHeaders(extraHeaders, user);
  }, [user]);

  // Fix #9: interceptor uses ref — no stale closure
  // Only retry 401 responses when refresh credentials exist and opt-out is not set
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      response => response,
      async error => {
        const originalRequest = error.config;

        if (!originalRequest || !isSafeRetryRequestUrl(originalRequest.url)) {
          return Promise.reject(error);
        }

        if (
          error.response?.status === 401 &&
          !originalRequest._retry &&
          !originalRequest.skipAuthRefresh &&
          (supabase || localStorage.getItem('refreshToken'))
        ) {
          originalRequest._retry = true;
          const refreshed = await refreshSessionRef.current();
          if (refreshed) {
            const freshToken = localStorage.getItem('token');
            if (freshToken) {
              originalRequest.headers = originalRequest.headers || {};
              originalRequest.headers['Authorization'] = `Bearer ${freshToken}`;
            }
            return axios(originalRequest);
          }
        }
        return Promise.reject(error);
      }
    );

    return () => axios.interceptors.response.eject(interceptor);
  }, []); // safe — uses ref, no stale closure

  const refreshSubscription = useCallback(async () => {
    const response = await authFetch('/api/user/profile');
    if (!response.ok) throw new Error('Could not refresh subscription');
    const { user: saved } = await response.json();
    const subscriptionTier = saved?.subscriptionTier ?? saved?.subscription_tier;
    if (typeof subscriptionTier === 'string') {
      setUser(current => {
        if (current?.id !== saved.id) return current;
        const updated = { ...current, subscriptionTier, subscription_tier: subscriptionTier, subscriptionExpiresAt: saved.subscriptionExpiresAt ?? null };
        try {
          localStorage.setItem('user', JSON.stringify(stripAuthToken(updated)));
        } catch {
          // Ignore storage quota/availability issues
        }
        return updated;
      });
    }
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    login,
    signup,
    logout,
    refreshSession,
    refreshSubscription,
    getAuthHeaders,
    loginWithGoogle,
    loginWithGithub,
    loginWithLinkedin,
    isAdmin,
  }), [
    user,
    loading,
    login,
    signup,
    logout,
    refreshSession,
    refreshSubscription,
    getAuthHeaders,
    loginWithGoogle,
    loginWithGithub,
    loginWithLinkedin,
    isAdmin,
  ]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}