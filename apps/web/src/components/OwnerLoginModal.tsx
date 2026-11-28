import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';

interface OwnerLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalMode = 'LOGIN' | 'FORGOT_PASSWORD' | 'RESET_PASSWORD';

const OwnerLoginModal: React.FC<OwnerLoginModalProps> = ({ isOpen, onClose }) => {
  const { login, requestPasswordReset, resetPassword } = useAuth();
  const [mode, setMode] = useState<ModalMode>('LOGIN');

  // Form State
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  if (!isOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    setIsSubmitting(true);

    try {
      const result = await login(username, password);
      if (result.success) {
        onClose();
      } else {
        setErrorMessage(result.message || 'Login failed. Please verify your credentials.');
      }
    } catch {
      setErrorMessage('An unexpected error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    setIsSubmitting(true);

    try {
      const result = await requestPasswordReset(resetEmail);
      if (result.success) {
        setSuccessMessage(result.message || 'Password reset link has been dispatched to your email.');
      } else {
        setErrorMessage(result.message || 'Failed to dispatch reset link.');
      }
    } catch {
      setErrorMessage('An unexpected error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await resetPassword(resetToken, newPassword);
      if (result.success) {
        setSuccessMessage('Password reset successfully! You may now sign in with your new password.');
        setTimeout(() => {
          setMode('LOGIN');
          setPassword('');
          setSuccessMessage('');
        }, 2000);
      } else {
        setErrorMessage(result.message || 'Failed to reset password.');
      }
    } catch {
      setErrorMessage('An unexpected error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(26, 18, 16, 0.75)',
        backdropFilter: 'blur(6px)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{
          maxWidth: '440px',
          width: '100%',
          backgroundColor: '#FFFDF9',
          border: '1px solid #D4AF37',
          boxShadow: '0 20px 40px rgba(112, 26, 30, 0.25)',
          padding: '2.5rem 2rem',
          position: 'relative'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: '#718096',
            padding: '0.25rem'
          }}
          aria-label="Close dialog"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>

        {/* Modal Header */}
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div
            style={{
              width: '54px',
              height: '54px',
              borderRadius: '50%',
              backgroundColor: 'rgba(112, 26, 30, 0.08)',
              border: '1px solid #C5A059',
              color: '#701A1E',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1rem auto'
            }}
          >
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <h2 style={{ fontSize: '1.5rem', color: '#701A1E', margin: 0, fontWeight: 700 }}>
            {mode === 'LOGIN' && 'Owner Access'}
            {mode === 'FORGOT_PASSWORD' && 'Reset Password'}
            {mode === 'RESET_PASSWORD' && 'Set New Password'}
          </h2>
          <p style={{ color: '#6B5B52', fontSize: '0.9rem', marginTop: '0.5rem' }}>
            {mode === 'LOGIN' && 'Vadapalli Temple Accommodation Management Portal'}
            {mode === 'FORGOT_PASSWORD' && 'Enter your administrative email to receive a secure reset link'}
            {mode === 'RESET_PASSWORD' && 'Enter the reset token sent to your email and your new password'}
          </p>
        </div>

        {/* Alerts */}
        {errorMessage && (
          <div
            style={{
              backgroundColor: '#FEF2F2',
              color: '#991B1B',
              border: '1px solid #FCA5A5',
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              fontSize: '0.875rem',
              marginBottom: '1.5rem',
              lineHeight: 1.4
            }}
          >
            ⚠️ {errorMessage}
          </div>
        )}

        {successMessage && (
          <div
            style={{
              backgroundColor: '#F0FDF4',
              color: '#166534',
              border: '1px solid #BBF7D0',
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              fontSize: '0.875rem',
              marginBottom: '1.5rem',
              lineHeight: 1.4
            }}
          >
            ✅ {successMessage}
          </div>
        )}

        {/* ==================================================== */}
        {/* VIEW 1: LOGIN */}
        {/* ==================================================== */}
        {mode === 'LOGIN' && (
          <form onSubmit={handleLoginSubmit}>
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: '#231815', marginBottom: '0.35rem' }}>
                Owner Username or Email
              </label>
              <input
                type="text"
                required
                autoFocus
                className="input-field"
                placeholder="e.g. owner or owner@vadapallitemple.com"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                <label style={{ fontSize: '0.875rem', fontWeight: 600, color: '#231815' }}>
                  Secure Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{ background: 'none', border: 'none', color: '#701A1E', fontSize: '0.75rem', cursor: 'pointer', fontWeight: 600 }}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                className="input-field"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isSubmitting}
              />
              <div style={{ textAlign: 'right', marginTop: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage('');
                    setSuccessMessage('');
                    setMode('FORGOT_PASSWORD');
                  }}
                  style={{ background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                >
                  Forgot Password?
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting}
              style={{
                width: '100%',
                padding: '0.9rem',
                backgroundColor: '#701A1E',
                color: '#FFFFFF',
                border: 'none',
                boxShadow: '0 4px 15px rgba(112, 26, 30, 0.35)'
              }}
            >
              {isSubmitting ? 'Authenticating...' : 'Sign In to Management'}
            </button>
          </form>
        )}

        {/* ==================================================== */}
        {/* VIEW 2: FORGOT PASSWORD */}
        {/* ==================================================== */}
        {mode === 'FORGOT_PASSWORD' && (
          <form onSubmit={handleForgotSubmit}>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: '#231815', marginBottom: '0.35rem' }}>
                Registered Admin Email Address
              </label>
              <input
                type="email"
                required
                autoFocus
                className="input-field"
                placeholder="owner@vadapallitemple.com"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting}
              style={{ width: '100%', padding: '0.9rem', marginBottom: '1rem' }}
            >
              {isSubmitting ? 'Sending Reset Link...' : 'Send 15-Minute Reset Link'}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginTop: '1rem' }}>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage('');
                  setSuccessMessage('');
                  setMode('LOGIN');
                }}
                style={{ background: 'none', border: 'none', color: '#701A1E', cursor: 'pointer', fontWeight: 600 }}
              >
                ← Back to Login
              </button>

              <button
                type="button"
                onClick={() => {
                  setErrorMessage('');
                  setSuccessMessage('');
                  setMode('RESET_PASSWORD');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                Have a reset token?
              </button>
            </div>
          </form>
        )}

        {/* ==================================================== */}
        {/* VIEW 3: RESET PASSWORD WITH TOKEN */}
        {/* ==================================================== */}
        {mode === 'RESET_PASSWORD' && (
          <form onSubmit={handleResetSubmit}>
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: '#231815', marginBottom: '0.35rem' }}>
                Reset Token (from Email)
              </label>
              <input
                type="text"
                required
                autoFocus
                className="input-field"
                placeholder="Paste your 64-character reset token"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value.trim())}
                disabled={isSubmitting}
              />
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: '#231815', marginBottom: '0.35rem' }}>
                New Password (Min 8 chars, uppercase, lowercase, number, symbol)
              </label>
              <input
                type="password"
                required
                className="input-field"
                placeholder="••••••••••••"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: '#231815', marginBottom: '0.35rem' }}>
                Confirm New Password
              </label>
              <input
                type="password"
                required
                className="input-field"
                placeholder="••••••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isSubmitting}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmitting}
              style={{ width: '100%', padding: '0.9rem', marginBottom: '1rem' }}
            >
              {isSubmitting ? 'Updating Password...' : 'Reset and Update Password'}
            </button>

            <div style={{ textAlign: 'center', fontSize: '0.82rem', marginTop: '1rem' }}>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage('');
                  setSuccessMessage('');
                  setMode('LOGIN');
                }}
                style={{ background: 'none', border: 'none', color: '#701A1E', cursor: 'pointer', fontWeight: 600 }}
              >
                ← Back to Login
              </button>
            </div>
          </form>
        )}

        <p style={{ textAlign: 'center', fontSize: '0.75rem', color: '#A0AEC0', marginTop: '1.5rem', marginBottom: 0 }}>
          🔒 Protected with IP Rate Limiting & 15-Minute Lockout Defense
        </p>
      </div>
    </div>
  );
};

export default OwnerLoginModal;
