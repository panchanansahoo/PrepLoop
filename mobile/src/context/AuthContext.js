import React, {
    createContext,
    useContext,
    useState,
    useEffect,
    useRef,
    useCallback,
} from "react";
import { authApi } from "../api/authApi";
import { userApi } from "../api/userApi";
import { storage } from "../utils/storage";
import { cache } from "../utils/cache";
import { syncAccountReminders } from "../utils/preferences";
import apiClient, { authEvents } from "../api/apiClient";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const refreshingRef = useRef(false);

    // Initialize auth state from SecureStore on app launch
    useEffect(() => {
        let mounted = true;
        (async () => {
            try {
                const token = await storage.getToken();
                const storedUser = await storage.getUser();
                if (token && storedUser) {
                    apiClient.defaults.headers.common["Authorization"] =
                        `Bearer ${token}`;
                    if (mounted) setUser(storedUser);
                    // Re-sync profile from backend silently
                    try {
                        const profile = await userApi.getProfile();
                        const merged = { ...storedUser, ...profile };
                        await storage.saveUser(merged);
                        if (mounted) setUser(merged);
                    } catch {
                        // Use cached user if network fails
                    }
                }
            } catch (e) {
                console.warn("[AuthContext] init error", e);
            } finally {
                if (mounted) setLoading(false);
            }
        })();
        authEvents.onLogout = () => {
            storage.clearAuth();
            cache.clear().catch(() => {});
            delete apiClient.defaults.headers.common["Authorization"];
            setUser(null);
        };
        return () => {
            mounted = false;
            authEvents.onLogout = null;
        };
    }, []);

    const login = useCallback(async (email, password) => {
        const previousUser = await storage.getUser();
        const data = await authApi.login(email, password);
        const { token, refreshToken, user: userData } = data;
        if (previousUser?.id && previousUser.id !== userData?.id) {
            await cache.clearAccount(previousUser.id);
        } else if (!previousUser?.id) {
            await cache.clear();
        }
        await storage.saveToken(token);
        await storage.saveRefreshToken(refreshToken);
        await storage.saveUser(userData);
        apiClient.defaults.headers.common["Authorization"] = `Bearer ${token}`;
        setUser(userData);
        return userData;
    }, []);

    const signup = useCallback(async (email, password, fullName) => {
        const previousUser = await storage.getUser();
        const data = await authApi.signup(email, password, fullName);
        const { token, refreshToken, user: userData } = data;
        if (token) {
            if (previousUser?.id && previousUser.id !== userData?.id) {
                await cache.clearAccount(previousUser.id);
            } else if (!previousUser?.id) {
                await cache.clear();
            }
            await storage.saveToken(token);
            if (refreshToken) await storage.saveRefreshToken(refreshToken);
            await storage.saveUser(userData);
            apiClient.defaults.headers.common["Authorization"] =
                `Bearer ${token}`;
            setUser(userData);
        }
        return data;
    }, []);

    const logout = useCallback(async () => {
        try {
            await authApi.logout();
        } catch {
            /* best-effort */
        }
        await storage.clearAuth();
        await cache.clear();
        delete apiClient.defaults.headers.common["Authorization"];
        setUser(null);
    }, []);

    const refreshSession = useCallback(async () => {
        if (refreshingRef.current) return false;
        refreshingRef.current = true;
        try {
            const refreshToken = await storage.getRefreshToken();
            if (!refreshToken) return false;
            const data = await authApi.refreshToken(refreshToken);
            await storage.saveToken(data.token);
            await storage.saveRefreshToken(data.refreshToken);
            apiClient.defaults.headers.common["Authorization"] =
                `Bearer ${data.token}`;
            setUser((prev) =>
                prev ? { ...prev, access_token: data.token } : prev,
            );
            return true;
        } catch {
            await logout();
            return false;
        } finally {
            refreshingRef.current = false;
        }
    }, [logout]);

    const userId = user?.id || null;
    useEffect(() => {
        if (loading) return;
        syncAccountReminders(userId).catch(error => console.warn("Could not sync reminders", error.message));
    }, [loading, userId]);

    const updateUser = useCallback(async (patch) => {
        if (!patch || typeof patch !== "object") return null;
        let nextUser = null;
        setUser((prev) => {
            nextUser = prev ? { ...prev, ...patch } : { ...patch };
            return nextUser;
        });
        if (nextUser) {
            await storage.saveUser(nextUser).catch(() => {});
        }
        return nextUser;
    }, []);

    const isAdmin = user?.role === "admin";

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                login,
                signup,
                logout,
                refreshSession,
                updateUser,
                isAdmin,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error("useAuth must be used within AuthProvider");
    return ctx;
}
