import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';

interface OwnerInfo {
  id: string;
  username: string;
  email: string;
  role: string;
  isEmailVerified?: boolean;
  lastLogin?: string;
}

interface AuthContextType {
  owner: OwnerInfo | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isDashboardActive: boolean;
  setIsDashboardActive: (active: boolean) => void;
  login: (username: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  refreshSession: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;
  resetPassword: (token: string, newPassword: string) => Promise<{ success: boolean; message: string }>;
  verifyEmail: (token: string) => Promise<{ success: boolean; message: string }>;
  resendVerification: () => Promise<{ success: boolean; message: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [owner, setOwner] = useState<OwnerInfo | null>(() => {
    const saved = localStorage.getItem('vadapalli_owner_data');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('vadapalli_owner_token'));
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isDashboardActive, setIsDashboardActive] = useState<boolean>(false);

  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const logout = useCallback(() => {
    localStorage.removeItem('vadapalli_owner_token');
    localStorage.removeItem('vadapalli_owner_data');
    setOwner(null);
    setToken(null);
    setIsDashboardActive(false);

    try {
      fetch(`${API_BASE}/admin/logout`, { method: 'POST' }).catch(() => {});
    } catch {}
  }, []);

  // Inactivity auto-logout handler
  const resetInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    if (token) {
      inactivityTimerRef.current = setTimeout(() => {
        alert('You have been logged out due to 30 minutes of inactivity.');
        logout();
      }, INACTIVITY_TIMEOUT_MS);
    }
  }, [token, logout]);

  // Set up user activity listeners for inactivity tracking
  useEffect(() => {
    if (!token) return;

    const activityEvents = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    const handleActivity = () => resetInactivityTimer();

    activityEvents.forEach(evt => window.addEventListener(evt, handleActivity));
    resetInactivityTimer();

    return () => {
      activityEvents.forEach(evt => window.removeEventListener(evt, handleActivity));
      if (inactivityTimerRef.current) clearTimeout(inactivityTimerRef.current);
    };
  }, [token, resetInactivityTimer]);

  // Validate session on initial load
  const refreshSession = useCallback(async () => {
    const storedToken = localStorage.getItem('vadapalli_owner_token');
    if (!storedToken) {
      setIsLoading(false);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/admin/me`, {
        headers: { Authorization: `Bearer ${storedToken}` }
      });
      const data = await res.json();

      if (data.success && data.owner) {
        setOwner(data.owner);
        setToken(storedToken);
      } else {
        logout();
      }
    } catch {
      // If offline or server error, retain token if still valid
    } finally {
      setIsLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = async (username: string, password: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ username, password })
      });

      const data = await res.json();
      if (data.success && data.token) {
        localStorage.setItem('vadapalli_owner_token', data.token);
        localStorage.setItem('vadapalli_owner_data', JSON.stringify(data.owner));
        setToken(data.token);
        setOwner(data.owner);
        setIsDashboardActive(true);
        return { success: true };
      } else {
        return { success: false, message: data.message || 'Authentication failed.' };
      }
    } catch (err: any) {
      console.error('Owner login connection error:', err);
      const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
      const message = isLocal
        ? 'Unable to connect to the backend server (http://localhost:5000). Please ensure the backend server is running.'
        : 'Unable to connect to the authentication service. Please check your internet connection.';
      return { success: false, message };
    }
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
      return { success: data.success, message: data.message || 'Password reset request processed.' };
    } catch {
      return { success: false, message: 'Failed to connect to the password reset service.' };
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
      return { success: data.success, message: data.message || 'Password reset complete.' };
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
        setOwner({ ...owner, isEmailVerified: true });
      }
      return { success: data.success, message: data.message || 'Email verification complete.' };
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
          Authorization: `Bearer ${token}`
        },
        credentials: 'include'
      });
      const data = await res.json();
      return { success: data.success, message: data.message || 'Verification email sent.' };
    } catch {
      return { success: false, message: 'Failed to resend verification email.' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        owner,
        token,
        isAuthenticated: !!token,
        isLoading,
        isDashboardActive,
        setIsDashboardActive,
        login,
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

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
