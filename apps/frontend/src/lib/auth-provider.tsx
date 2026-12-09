'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { api, getApiBaseUrl } from '@/lib/api-client';
import { onboardingTracker } from '@/lib/onboarding-tracker';
import { clearSubscriptionStatusCache } from '@/lib/subscription-status-cache';
import { safeLocalStorage } from '@/lib/storage';
import { PUBLIC_LEGAL_PATHS } from '@/lib/legal-config';
import { bumpAuthEpoch, refreshSessionTokens, TOKENS_UPDATED_EVENT } from '@/lib/refresh-coordinator';
import type { User } from '@reviewai/types';

interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  token_type: string;
}

interface AuthContextType {
  user: User | null;
  tokens: AuthTokens | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: RegisterData) => Promise<void>;
  logout: () => Promise<void>;
  refreshTokens: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateUser: (user: Partial<User>) => void;
}

interface RegisterData {
  email: string;
  password: string;
  full_name: string;
  business_name?: string;
  accepted_terms?: boolean;
  accepted_privacy?: boolean;
  accepted_aup?: boolean;
  policy_version?: string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [tokens, setTokens] = useState<AuthTokens | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();

  const isAuthenticated = !!user && !!tokens?.access_token;

  // Initialize auth state safely from safeLocalStorage
  useEffect(() => {
    const initAuth = async () => {
      // Public customer & marketing routes must NEVER block initial rendering or make auth network requests
      const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
      const isPublicPath = typeof window !== 'undefined' && (
        currentPath === '/' ||
        currentPath === '/pricing' ||
        currentPath.startsWith('/r/') ||
        currentPath.startsWith('/review/') ||
        PUBLIC_LEGAL_PATHS.some((legalPath) => currentPath === legalPath || currentPath.startsWith(`${legalPath}/`))
      );

      if (isPublicPath) {
        try {
          const storedTokens = safeLocalStorage.getItem('auth_tokens');
          const storedUser = safeLocalStorage.getItem('auth_user');
          if (storedTokens && storedUser) {
            setTokens(JSON.parse(storedTokens));
            setUser(JSON.parse(storedUser));
          }
        } catch {}
        setIsLoading(false);
        return;
      }

      try {
        const storedTokens = safeLocalStorage.getItem('auth_tokens');
        const storedUser = safeLocalStorage.getItem('auth_user');

        if (storedTokens && storedUser) {
          const parsedTokens = JSON.parse(storedTokens);
          const parsedUser = JSON.parse(storedUser);

          // Check if access token is expired
          const expiresAt = parsedTokens.expires_at || (parsedTokens.expires_in ? Date.now() + parsedTokens.expires_in * 1000 : 0);
          const isExpired = expiresAt > 0 && Date.now() >= expiresAt;

          if (isExpired && parsedTokens.refresh_token) {
            // Try to refresh tokens through the unified cross-tab coordinator
            try {
              const newTokens = await refreshSessionTokens(getApiBaseUrl()) as AuthTokens;
              setTokens(newTokens);
              setUser(parsedUser);
            } catch {
              // Refresh failed, clear auth safely
              clearAuth();
            }
          } else {
            setTokens(parsedTokens);
            setUser(parsedUser);
          }
        }
      } catch (error) {
        console.error('Auth initialization error:', error);
        clearAuth();
      } finally {
        setIsLoading(false);

        // Check onboarding only on non-public routes
        if (typeof window !== 'undefined') {
          checkOnboardingRedirect(window.location.pathname);
        }
      }
    };

    initAuth();
  }, []);

  // Keep React auth state synchronized across tabs and in-tab token refreshes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleTokensUpdated = (e: Event) => {
      const detail = (e as CustomEvent<AuthTokens>).detail;
      if (detail?.access_token) {
        setTokens(detail);
      }
    };
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'auth_tokens' || e.key === 'auth_user' || e.key === 'reviewai_auth_epoch') {
        try {
          const nextTokens = safeLocalStorage.getItem('auth_tokens');
          const nextUser = safeLocalStorage.getItem('auth_user');
          if (!nextTokens || !nextUser) {
            onboardingTracker.clearCache();
            clearSubscriptionStatusCache();
            setTokens(null);
            setUser(null);
          } else {
            const parsedUser = JSON.parse(nextUser);
            setTokens(JSON.parse(nextTokens));
            setUser((prev) => {
              if (prev?.id && parsedUser?.id && prev.id !== parsedUser.id) {
                onboardingTracker.clearCache();
                clearSubscriptionStatusCache();
              }
              return parsedUser;
            });
          }
        } catch {
          setTokens(null);
          setUser(null);
        }
      }
    };
    window.addEventListener(TOKENS_UPDATED_EVENT, handleTokensUpdated);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener(TOKENS_UPDATED_EVENT, handleTokensUpdated);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  // Listen for route changes to check onboarding
  useEffect(() => {
    const handleRouteChange = () => {
      checkOnboardingRedirect(window.location.pathname);
    };

    // Listen to popstate events
    window.addEventListener('popstate', handleRouteChange);

    return () => {
      window.removeEventListener('popstate', handleRouteChange);
    };
  }, [user, isLoading]);

  const clearAuth = () => {
    bumpAuthEpoch();
    try {
      safeLocalStorage.removeItem('auth_tokens');
      safeLocalStorage.removeItem('auth_user');
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('reviewai_onboarding_completed_user');
      }
    } catch {}
    onboardingTracker.clearCache();
    clearSubscriptionStatusCache();
    setTokens(null);
    setUser(null);
  };

  // Check onboarding status after auth is initialized
  const checkOnboardingRedirect = async (pathname: string) => {
    if (!user || isLoading) return;

    // Skip onboarding check for admin users and all public pages
    if (user.role === 'admin') return;
    const skipPaths = [
      '/',
      '/pricing',
      '/login',
      '/register',
      '/forgot-password',
      '/verify-email',
      '/reset-password',
      '/onboarding',
      '/r/',
      '/admin',
      ...PUBLIC_LEGAL_PATHS,
    ];
    if (skipPaths.some(p => p === pathname || (p.length > 1 && pathname.startsWith(p)))) return;

    try {
      const progress = await onboardingTracker.getProgress();

      // If onboarding not completed and not on onboarding page, redirect
      if (progress && progress.current_step !== 'completed') {
        if (!pathname.startsWith('/onboarding')) {
          window.location.href = '/onboarding';
        }
      }
      // If onboarding completed but on onboarding page, redirect to dashboard
      else if (progress?.current_step === 'completed' && pathname.startsWith('/onboarding')) {
        window.location.href = '/dashboard';
      }
    } catch (error) {
      console.error('Onboarding check failed:', error);
    }
  };

  const saveAuth = (newTokens: AuthTokens, newUser: User) => {
    bumpAuthEpoch();
    const tokensWithExpiry: AuthTokens = {
      ...newTokens,
      expires_at: newTokens.expires_at || (Date.now() + ((newTokens as any).expires_in || 900) * 1000),
    };
    onboardingTracker.clearCache();
    clearSubscriptionStatusCache();
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('reviewai_onboarding_completed_user');
      }
    } catch {}
    safeLocalStorage.setItem('auth_tokens', JSON.stringify(tokensWithExpiry));
    safeLocalStorage.setItem('auth_user', JSON.stringify(newUser));
    setTokens(tokensWithExpiry);
    setUser(newUser);
  };

  const login = async (email: string, password: string) => {
    const response = await api.post<{ success: boolean; data: { user: User; tokens: AuthTokens } }>('/auth/login', { email, password });
    const { user: newUser, tokens: newTokens } = response.data;
    saveAuth(newTokens, newUser);

    // Prefetch onboarding status immediately in parallel with route transition for non-admin users
    if (typeof window !== 'undefined' && newUser.role !== 'admin') {
      void onboardingTracker.getProgress().then((progress) => {
        if (progress?.current_step === 'completed') {
          try {
            sessionStorage.setItem('reviewai_onboarding_completed_user', newUser.id);
          } catch {}
        }
      });
    }
  };

  const register = async (data: RegisterData) => {
    const response = await api.post<{ success: boolean; data: { user: User; tokens: AuthTokens } }>('/auth/register', data);
    const { user: newUser, tokens: newTokens } = response.data;
    saveAuth(newTokens, newUser);

    // Check onboarding after register
    if (typeof window !== 'undefined') {
      checkOnboardingRedirect(window.location.pathname);
    }
  };

  const logout = async () => {
    const activeRefreshToken = tokens?.refresh_token;
    // Invalidate epoch immediately so any in-flight refresh discards its response
    bumpAuthEpoch();
    try {
      if (activeRefreshToken) {
        await api.post('/auth/logout', { refresh_token: activeRefreshToken });
      }
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      clearAuth();
    }
  };

  const refreshTokens = async () => {
    if (!tokens?.refresh_token) {
      throw new Error('No refresh token available');
    }

    const newTokens = await refreshSessionTokens(getApiBaseUrl()) as AuthTokens;
    setTokens(newTokens);
  };

  const refreshUser = async () => {
    if (!tokens?.access_token) {
      throw new Error('No access token available');
    }
    const response = await api.get<{ success: boolean; data: User }>('/auth/me');
    const newUser = response.data;
    safeLocalStorage.setItem('auth_user', JSON.stringify(newUser));
    setUser(newUser);
  };

  const updateUser = (updatedUser: Partial<User>) => {
    if (user) {
      const newUser = { ...user, ...updatedUser };
      safeLocalStorage.setItem('auth_user', JSON.stringify(newUser));
      setUser(newUser);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        tokens,
        isLoading,
        isAuthenticated,
        login,
        register,
        logout,
        refreshTokens,
        refreshUser,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}