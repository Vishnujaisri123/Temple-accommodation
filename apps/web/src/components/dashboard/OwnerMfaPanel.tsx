import React, { useState } from 'react';
import { API_BASE } from '../../utils/api';
import { useAuth } from '../../context/authContextStore';

interface OwnerMfaPanelProps {
  authHeaders: () => Record<string, string>;
}

const OwnerMfaPanel: React.FC<OwnerMfaPanelProps> = ({ authHeaders }) => {
  const { owner, refreshSession } = useAuth();
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUri: string;
    backupCodes: string[];
  } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleStartSetup = async () => {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/mfa/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Unable to start MFA setup.');
        return;
      }
      setSetupData({
        secret: data.secret,
        otpauthUri: data.otpauthUri,
        backupCodes: data.backupCodes || []
      });
    } catch {
      setError('Server error while starting MFA setup.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifySetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/mfa/verify-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        credentials: 'include',
        body: JSON.stringify({ totpCode: totpCode.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Invalid authenticator code.');
        return;
      }
      setSetupData(null);
      setTotpCode('');
      setMessage('Two-factor authentication (TOTP) is now active on your owner account.');
      await refreshSession();
    } catch {
      setError('Server error while activating MFA.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${API_BASE}/admin/mfa/disable`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        credentials: 'include',
        body: JSON.stringify({
          currentPassword: disablePassword,
          totpCode: disableCode.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Could not disable MFA.');
        return;
      }
      setDisablePassword('');
      setDisableCode('');
      setMessage('MFA disabled.');
      await refreshSession();
    } catch {
      setError('Server error while disabling MFA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="card"
      style={{
        marginTop: '1.5rem',
        padding: '1.5rem',
        backgroundColor: '#FFFFFF',
        border: '1px solid var(--border-color)',
        borderRadius: 'var(--radius-sm)'
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
        <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--color-primary)' }}>
          Owner Two-Factor Authentication (TOTP MFA)
        </h3>
        <span
          style={{
            padding: '0.25rem 0.7rem',
            borderRadius: '999px',
            fontSize: '0.75rem',
            fontWeight: 700,
            backgroundColor: owner?.mfaEnabled ? '#F0FDF4' : '#FEF3C7',
            color: owner?.mfaEnabled ? '#15803D' : '#92400E'
          }}
        >
          {owner?.mfaEnabled ? 'MFA Enabled' : 'MFA Not Enabled'}
        </span>
      </div>

      {error && (
        <div style={{ marginBottom: '0.85rem', padding: '0.75rem', backgroundColor: '#FEF2F2', color: '#B91C1C', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem' }}>
          {error}
        </div>
      )}
      {message && (
        <div style={{ marginBottom: '0.85rem', padding: '0.75rem', backgroundColor: '#F0FDF4', color: '#166534', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem' }}>
          {message}
        </div>
      )}

      {!owner?.mfaEnabled && !setupData && (
        <div>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginTop: 0 }}>
            Protect dashboard access and owner approvals with Google Authenticator, 1Password, or any RFC 6238 authenticator app.
          </p>
          <button type="button" onClick={handleStartSetup} disabled={loading} className="btn btn-primary">
            {loading ? 'Preparing Secret...' : 'Enable TOTP Authenticator MFA'}
          </button>
        </div>
      )}

      {setupData && (
        <form onSubmit={handleVerifySetup} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ padding: '0.9rem', backgroundColor: 'var(--bg-sandstone-light)', borderRadius: 'var(--radius-sm)', fontSize: '0.85rem' }}>
            <div><strong>Manual Authenticator Key:</strong> <code>{setupData.secret}</code></div>
            <div style={{ marginTop: '0.35rem', wordBreak: 'break-all' }}>
              <strong>Setup URI:</strong> <code>{setupData.otpauthUri}</code>
            </div>
            {setupData.backupCodes.length > 0 && (
              <div style={{ marginTop: '0.5rem' }}>
                <strong>One-Time Backup Codes (Save Offline):</strong>{' '}
                <code>{setupData.backupCodes.join('  ')}</code>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="mfa-verify-code" style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Enter 6-Digit Code From Authenticator App to Activate
            </label>
            <input
              id="mfa-verify-code"
              type="text"
              className="input-field"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="123456"
              required
            />
          </div>

          <button type="submit" disabled={loading} className="btn btn-primary">
            {loading ? 'Activating MFA...' : 'Verify Code & Enable MFA'}
          </button>
        </form>
      )}

      {owner?.mfaEnabled && (
        <form onSubmit={handleDisableMfa} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.75rem', alignItems: 'end' }}>
          <div>
            <label htmlFor="disable-mfa-pass" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.3rem' }}>
              Current Password
            </label>
            <input
              id="disable-mfa-pass"
              type="password"
              className="input-field"
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="disable-mfa-code" style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, marginBottom: '0.3rem' }}>
              Current TOTP / Backup Code
            </label>
            <input
              id="disable-mfa-code"
              type="text"
              className="input-field"
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
              required
            />
          </div>
          <button type="submit" disabled={loading} className="btn btn-secondary">
            Disable MFA
          </button>
        </form>
      )}
    </div>
  );
};

export default OwnerMfaPanel;
