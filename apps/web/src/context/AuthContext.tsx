import React, { useState, useEffect, useCallback } from 'react';
import { API_BASE } from '../utils/api';
import { AuthContext, type OwnerInfo, type LoginResult } from './authContextStore';

const OWNER_TOKEN_KEY = 'ownerToken';
const OWNER_INFO_KEY = 'ownerInfo';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [owner, setOwner] = useState<OwnerInfo | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const saved = window.sessionStorage.getItem(OWNER_INFO_KEY);
      return saved ? (JSON.parse(saved) as OwnerInfo) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.sessionStorage.getItem(OWNER_TOKEN_KEY);
    } catch {
      return null;
    }
  });

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDashboardActive, setIsDashboardActive] = useState<boolean>(false);

  const persistSession = useCallback((nextToken: string | null, nextOwner: OwnerInfo | null) => {
    setToken(nextToken);
    setOwner(nextOwner);
    if (typeof window === 'undefined') return;
    try {
      if (nextToken && nextOwner) {
        window.sessionStorage.setItem(OWNER_TOKEN_KEY, nextToken);
        window.sessionStorage.setItem(OWNER_INFO_KEY, JSON.stringify(nextOwner));
      } else {
        window.sessionStorage.removeItem(OWNER_TOKEN_KEY);
        window.sessionStorage.removeItem(OWNER_INFO_KEY);
      }
    } catch {
      // Ignore storage failures
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const savedToken =
      typeof window !== 'undefined' ? window.sessionStorage.getItem(OWNER_TOKEN_KEY) : null;
    try {
      const res = await fetch(`${API_BASE}/admin/me`, {
        method: 'GET',
        headers: savedToken ? { Authorization: `Bearer ${savedToken}` } : {},
        credentials: 'include'
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && data.owner) {
          const effectiveToken = savedToken || 'cookie-session';
          persistSession(effectiveToken, data.owner as OwnerInfo);
          return;
        }
      }

      if (res.status === 401 || res.status === 403) {
        persistSession(null, null);
      }
    } catch {
      // Keep current in-memory session state on transient network failure
    } finally {
      setIsLoading(false);
    }
  }, [persistSession]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshSession();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshSession]);

  const login = async (username: string, password: string): Promise<LoginResult> => {
    try {
      const res = await fetch(`${API_BASE}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password })
      });

      const data = await res.json();
      if (data.mfaRequired && data.mfaChallengeToken) {
        return {
          success: false,
          mfaRequired: true,
          mfaChallengeToken: String(data.mfaChallengeToken),
          message: data.message || 'Enter your 6-digit authenticator code.'
        };
      }

      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || 'Invalid credentials.'
        };
      }

      const issuedToken = typeof data.token === 'string' && data.token ? data.token : 'cookie-session';
      persistSession(issuedToken, data.owner as OwnerInfo);
      return { success: true };
    } catch {
      return {
        success: false,
        message: 'Unable to reach authentication server.'
      };
    }
  };

  const verifyMfaLogin = async (
    mfaChallengeToken: string,
    totpCode: string
  ): Promise<{ success: boolean; message?: string }> => {
    try {
      const res = await fetch(`${API_BASE}/admin/login/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mfaChallengeToken, totpCode })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        return {
          success: false,
          message: data.message || 'Invalid MFA verification code.'
        };
      }

      const issuedToken = typeof data.token === 'string' && data.token ? data.token : 'cookie-session';
      persistSession(issuedToken, data.owner as OwnerInfo);
      return { success: true };
    } catch {
      return {
        success: false,
        message: 'Network error during MFA verification.'
      };
    }
  };

  const logout = async () => {
    try {
      await fetch(`${API_BASE}/admin/logout`, {
        method: 'POST',
        headers: token && token !== 'cookie-session' ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include'
      });
    } catch {
      // Proceed with local session clearance even if network logout call fails
    }
    persistSession(null, null);
    setIsDashboardActive(false);
  };

  const requestPasswordReset = async (email: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      return { success: Boolean(data.success), message: data.message || 'Password reset email processed.' };
    } catch {
      return { success: false, message: 'Failed to send password reset request.' };
    }
  };

  const resetPassword = async (resetToken: string, newPassword: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: resetToken, newPassword })
      });
      const data = await res.json();
      return { success: Boolean(data.success), message: data.message || 'Password reset complete.' };
    } catch {
      return { success: false, message: 'Failed to reset password.' };
    }
  };

  const verifyEmail = async (verificationToken: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ token: verificationToken })
      });
      const data = await res.json();
      if (data.success && owner) {
        persistSession(token, { ...owner, isEmailVerified: true });
      }
      return { success: Boolean(data.success), message: data.message || 'Email verification complete.' };
    } catch {
      return { success: false, message: 'Failed to verify email.' };
    }
  };

  const resendVerification = async () => {
    if (!token) return { success: false, message: 'Authentication required.' };
    try {
      const res = await fetch(`${API_BASE}/admin/resend-verification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token !== 'cookie-session' ? { Authorization: `Bearer ${token}` } : {})
        },
        credentials: 'include'
      });
      const data = await res.json();
      return { success: Boolean(data.success), message: data.message || 'Verification email sent.' };
    } catch {
      return { success: false, message: 'Failed to resend verification email.' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        owner,
        token,
        isAuthenticated: !!owner,
        isLoading,
        isDashboardActive,
        setIsDashboardActive,
        login,
        verifyMfaLogin,
        logout,
        refreshSession,
        requestPasswordReset,
        resetPassword,
        verifyEmail,
        resendVerification
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
