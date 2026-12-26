import React, { useState } from 'react';
import { useAuth } from '../context/authContextStore';

interface OwnerLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalMode = 'LOGIN' | 'MFA_CHALLENGE' | 'FORGOT' | 'RESET' | 'VERIFY_EMAIL';

const getInitialTokenState = (): {
  mode: ModalMode;
  resetToken: string;
  verifyToken: string;
} => {
  if (typeof window === 'undefined') {
    return { mode: 'LOGIN', resetToken: '', verifyToken: '' };
  }
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname.toLowerCase();
  const tokenParam = params.get('token') || '';
  const resetToken = params.get('resetToken') || (path.startsWith('/reset-password') ? tokenParam : '');
  const verifyToken = params.get('verifyToken') || (path.startsWith('/verify-email') ? tokenParam : '');
  if (resetToken || path.startsWith('/reset-password')) return { mode: 'RESET', resetToken, verifyToken: '' };
  if (verifyToken || path.startsWith('/verify-email')) return { mode: 'VERIFY_EMAIL', resetToken: '', verifyToken };
  return { mode: 'LOGIN', resetToken: '', verifyToken: '' };
};

const OwnerLoginModal: React.FC<OwnerLoginModalProps> = ({ isOpen, onClose }) => {
  const {
    login,
    verifyMfaLogin,
    setIsDashboardActive,
    requestPasswordReset,
    resetPassword,
    verifyEmail
  } = useAuth();

  const [initialTokens] = useState(getInitialTokenState);
  const [mode, setMode] = useState<ModalMode>(initialTokens.mode);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallengeToken, setMfaChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');

  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState(initialTokens.resetToken);
  const [newPassword, setNewPassword] = useState('');
  const [verifyToken, setVerifyToken] = useState(initialTokens.verifyToken);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const result = await login(username.trim(), password);
      if (result.mfaRequired && result.mfaChallengeToken) {
        setMfaChallengeToken(result.mfaChallengeToken);
        setTotpCode('');
        setMode('MFA_CHALLENGE');
        setSuccessMsg(result.message || 'Enter the 6-digit code from your authenticator app.');
        return;
      }

      if (!result.success) {
        setError(result.message || 'Invalid credentials.');
        return;
      }

      setIsDashboardActive(true);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const result = await verifyMfaLogin(mfaChallengeToken, totpCode.trim());
      if (!result.success) {
        setError(result.message || 'Invalid verification code.');
        return;
      }

      setMfaChallengeToken('');
      setTotpCode('');
      setIsDashboardActive(true);
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const result = await requestPasswordReset(email.trim());
      if (result.success) {
        setSuccessMsg(result.message);
      } else {
        setError(result.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const result = await resetPassword(resetToken.trim(), newPassword);
      if (result.success) {
        setSuccessMsg(result.message);
        setMode('LOGIN');
      } else {
        setError(result.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      const result = await verifyEmail(verifyToken.trim());
      if (result.success) {
        setSuccessMsg(result.message);
        setMode('LOGIN');
      } else {
        setError(result.message);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-auth-title"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(28, 22, 18, 0.65)',
        backdropFilter: 'blur(4px)',
        zIndex: 2000,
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
          width: '100%',
          maxWidth: '420px',
          backgroundColor: '#FFFDF9',
          padding: '2.25rem 2rem',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-color)',
          position: 'relative',
          boxShadow: '0 24px 48px rgba(0, 0, 0, 0.2)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close login modal"
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            background: 'none',
            border: 'none',
            fontSize: '1.25rem',
            cursor: 'pointer',
            color: 'var(--text-muted)'
          }}
        >
          ✕
        </button>

        <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
          <span
            style={{
              display: 'block',
              fontSize: '0.7rem',
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              color: 'var(--color-secondary)',
              fontWeight: 700,
              marginBottom: '0.35rem'
            }}
          >
            Sanctuary Management
          </span>
          <h2
            id="owner-auth-title"
            style={{
              fontFamily: 'Cormorant Garamond, serif',
              fontSize: '1.75rem',
              margin: 0,
              color: 'var(--color-primary)'
            }}
          >
            {mode === 'LOGIN' && 'Owner Portal Sign In'}
            {mode === 'MFA_CHALLENGE' && 'Two-Factor Verification'}
            {mode === 'FORGOT' && 'Reset Owner Password'}
            {mode === 'RESET' && 'Set New Password'}
            {mode === 'VERIFY_EMAIL' && 'Verify Recovery Email'}
          </h2>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              marginBottom: '1rem',
              padding: '0.75rem 1rem',
              backgroundColor: '#FEF2F2',
              border: '1px solid #FECACA',
              color: '#B91C1C',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.85rem'
            }}
          >
            {error}
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            style={{
              marginBottom: '1rem',
              padding: '0.75rem 1rem',
              backgroundColor: '#F0FDF4',
              border: '1px solid #BBF7D0',
              color: '#166534',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.85rem'
            }}
          >
            {successMsg}
          </div>
        )}

        {mode === 'LOGIN' && (
          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="owner-username" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Username or Owner Email
              </label>
              <input
                id="owner-username"
                type="text"
                className="input-field"
                placeholder="Enter username / email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
              />
            </div>

            <div>
              <label htmlFor="owner-password" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Password
              </label>
              <input
                id="owner-password"
                type="password"
                className="input-field"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: '100%', padding: '0.8rem' }}>
              {loading ? 'Authenticating...' : 'Sign In'}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setSuccessMsg('');
                  setMode('FORGOT');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--color-secondary)', cursor: 'pointer', padding: 0 }}
              >
                Forgot password?
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setSuccessMsg('');
                  setMode('RESET');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
              >
                Have reset token?
              </button>
            </div>
          </form>
        )}

        {mode === 'MFA_CHALLENGE' && (
          <form onSubmit={handleMfaSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="owner-totp" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                6-Digit Authenticator Code or Backup Code
              </label>
              <input
                id="owner-totp"
                type="text"
                className="input-field"
                placeholder="123456"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                required
                autoFocus
                autoComplete="one-time-code"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: '100%', padding: '0.8rem' }}>
              {loading ? 'Verifying Code...' : 'Verify & Open Dashboard'}
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('LOGIN');
                setMfaChallengeToken('');
                setError('');
              }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.8rem', cursor: 'pointer' }}
            >
              ← Back to Username &amp; Password
            </button>
          </form>
        )}

        {mode === 'FORGOT' && (
          <form onSubmit={handleForgotSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="owner-recovery-email" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Registered Owner Email
              </label>
              <input
                id="owner-recovery-email"
                type="email"
                className="input-field"
                placeholder="Enter registered email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: '100%', padding: '0.8rem' }}>
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>

            <button
              type="button"
              onClick={() => setMode('LOGIN')}
              style={{ background: 'none', border: 'none', color: 'var(--color-secondary)', fontSize: '0.8rem', cursor: 'pointer' }}
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {mode === 'RESET' && (
          <form onSubmit={handleResetSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="owner-reset-token" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Reset Token
              </label>
              <input
                id="owner-reset-token"
                type="text"
                className="input-field"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                required
              />
            </div>

            <div>
              <label htmlFor="owner-new-password" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                New Password (min 8 chars)
              </label>
              <input
                id="owner-new-password"
                type="password"
                className="input-field"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: '100%', padding: '0.8rem' }}>
              {loading ? 'Updating Password...' : 'Reset Password'}
            </button>

            <button
              type="button"
              onClick={() => setMode('LOGIN')}
              style={{ background: 'none', border: 'none', color: 'var(--color-secondary)', fontSize: '0.8rem', cursor: 'pointer' }}
            >
              ← Back to Sign In
            </button>
          </form>
        )}

        {mode === 'VERIFY_EMAIL' && (
          <form onSubmit={handleVerifyEmailSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <label htmlFor="owner-verify-token" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Email Verification Token
              </label>
              <input
                id="owner-verify-token"
                type="text"
                className="input-field"
                value={verifyToken}
                onChange={(e) => setVerifyToken(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: '100%', padding: '0.8rem' }}>
              {loading ? 'Verifying...' : 'Confirm Email Verification'}
            </button>

            <button
              type="button"
              onClick={() => setMode('LOGIN')}
              style={{ background: 'none', border: 'none', color: 'var(--color-secondary)', fontSize: '0.8rem', cursor: 'pointer' }}
            >
              ← Back to Sign In
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default OwnerLoginModal;
