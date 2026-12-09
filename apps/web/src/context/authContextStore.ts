import { createContext, useContext } from 'react';

export interface OwnerInfo {
  id: string;
  username: string;
  name: string;
  email?: string;
  isEmailVerified?: boolean;
  mfaEnabled?: boolean;
  role?: string;
  lastLoginAt?: string;
}

export interface LoginResult {
  success: boolean;
  message?: string;
  mfaRequired?: boolean;
  mfaChallengeToken?: string;
}

export interface AuthContextType {
  owner: OwnerInfo | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isDashboardActive: boolean;
  setIsDashboardActive: (active: boolean) => void;
  login: (username: string, password: string) => Promise<LoginResult>;
  verifyMfaLogin: (mfaChallengeToken: string, totpCode: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;
  resetPassword: (resetToken: string, newPassword: string) => Promise<{ success: boolean; message: string }>;
  verifyEmail: (verificationToken: string) => Promise<{ success: boolean; message: string }>;
  resendVerification: () => Promise<{ success: boolean; message: string }>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
