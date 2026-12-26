import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { API_BASE } from '../utils/api';
import {
  getWhatsappUrl,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_WHATSAPP_DISPLAY
} from '../config/siteConfig';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
import { SiteFooter } from '../components/common/SiteFooter';

interface VerifiedPublicPayload {
  valid: boolean;
  status: 'VALID' | 'CANCELLED' | 'PENDING_CONFIRMATION' | 'NOT_VALID' | 'INVALID';
  statusLabel: string;
  message?: string;
  data?: {
    bookingId: string;
    bookingStatus: string;
    accommodationName: string;
    accommodationType: 'PRIVATE_ROOM' | 'HALL';
    bedNumbers: number[];
    checkIn: string;
    checkOut: string;
    prasadamHeading: string;
    prasadamText: string;
  };
}

const formatIst = (iso: string): string => {
  try {
    return (
      new Date(iso).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }) + ' IST'
    );
  } catch {
    return iso;
  }
};

const VerifyReservation: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const cleanToken = (token || '').trim();
  const [loading, setLoading] = useState<boolean>(() => Boolean(cleanToken));
  const [result, setResult] = useState<VerifiedPublicPayload | null>(() =>
    cleanToken
      ? null
      : {
          valid: false,
          status: 'INVALID',
          statusLabel: 'Missing Verification Token',
          message: 'No verification token was provided in this scan URL.'
        }
  );
  const [networkError, setNetworkError] = useState('');

  useEffect(() => {
    if (!cleanToken) return;

    const controller = new AbortController();
    fetch(`${API_BASE}/bookings/verify/${encodeURIComponent(cleanToken)}`, {
      signal: controller.signal,
      cache: 'no-store'
    })
      .then(async (res) => {
        const json = await res.json();
        setResult({
          valid: Boolean(json?.valid),
          status: json?.status || (res.ok ? 'NOT_VALID' : 'INVALID'),
          statusLabel: json?.statusLabel || 'Reservation Pass Invalid',
          message: json?.message,
          data: json?.data
        });
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setNetworkError('Unable to reach server to check verification status right now.');
      })
      .finally(() => {
        setLoading(false);
      });

    return () => controller.abort();
  }, [cleanToken]);

  const isValid = Boolean(result?.valid && result?.status === 'VALID');
  const isPendingConfirm = result?.status === 'PENDING_CONFIRMATION';

  return (
    <div className="vdr-ed-scope" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <div className="vdr-ed-page vdr-ed-page--compact">
      <div
        className="vdr-ed-panel"
        style={{
          border: `1.5px solid ${
            loading
              ? 'var(--vdr-sand)'
              : isValid
                ? '#86EFAC'
                : isPendingConfirm
                  ? '#93C5FD'
                  : '#FCA5A5'
          }`
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '1.75rem' }}>
          <span
            style={{
              display: 'block',
              fontSize: '0.72rem',
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: 'var(--color-secondary)',
              fontWeight: 700,
              marginBottom: '0.4rem'
            }}
          >
            VDR Reservation Pass Check
          </span>

          {loading ? (
            <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.9rem', color: 'var(--color-primary)', margin: 0 }}>
              Verifying Sanctuary Pass...
            </h1>
          ) : networkError ? (
            <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.8rem', color: '#B91C1C', margin: 0 }}>
              Verification Unavailable
            </h1>
          ) : (
            <>
              <div
                style={{
                  display: 'inline-block',
                  padding: '0.45rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  marginBottom: '0.75rem',
                  backgroundColor: isValid ? '#F0FDF4' : isPendingConfirm ? '#EFF6FF' : '#FEF2F2',
                  color: isValid ? '#15803D' : isPendingConfirm ? '#1E40AF' : '#B91C1C',
                  border: `1px solid ${isValid ? '#BBF7D0' : isPendingConfirm ? '#BFDBFE' : '#FECACA'}`
                }}
              >
                {isValid
                  ? '✓ Valid Confirmed Reservation'
                  : result?.statusLabel || 'Reservation Not Valid'}
              </div>

              <h1
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '1.85rem',
                  color: isValid ? '#15803D' : isPendingConfirm ? '#1E40AF' : '#991B1B',
                  margin: 0
                }}
              >
                {isValid
                  ? `Booking ${result?.data?.bookingId}`
                  : isPendingConfirm
                    ? 'Paid — awaiting owner confirmation'
                    : 'Pass Not Valid for Check-In'}
              </h1>
            </>
          )}
        </div>

        {networkError && (
          <div role="alert" style={{ padding: '1rem', backgroundColor: '#FEF2F2', color: '#B91C1C', borderRadius: 'var(--radius-sm)', marginBottom: '1.25rem' }}>
            {networkError}
          </div>
        )}

        {!loading && !networkError && result?.data && (
          <div
            style={{
              backgroundColor: 'var(--bg-sandstone-light)',
              padding: '1.25rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              display: 'grid',
              gap: '0.7rem',
              fontSize: '0.9rem',
              marginBottom: '1.5rem'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Booking Reference:</span>
              <strong style={{ color: 'var(--color-primary)' }}>{result.data.bookingId}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Current Status:</span>
              <strong style={{ color: isValid ? '#15803D' : '#991B1B' }}>{result.statusLabel}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Allocated Unit:</span>
              <strong style={{ color: 'var(--color-primary)' }}>
                {result.data.accommodationName}
                {result.data.bedNumbers.length > 0
                  ? ` (Bed #${result.data.bedNumbers.join(', #')})`
                  : ''}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Check-In (IST):</span>
              <strong>{formatIst(result.data.checkIn)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Check-Out (IST):</span>
              <strong>{formatIst(result.data.checkOut)}</strong>
            </div>
            {isValid && result.data.prasadamText && (
              <div style={{ marginTop: '0.25rem' }}>
                <PrasadamHighlight
                  unit={result.data.accommodationName || result.data.accommodationType}
                  mode="review"
                  bookedBedCount={Math.max(1, result.data.bedNumbers.length)}
                  compact
                />
              </div>
            )}
          </div>
        )}

        {!loading && !networkError && !result?.data && (
          <div style={{ padding: '1rem', backgroundColor: '#FEF2F2', color: '#991B1B', borderRadius: 'var(--radius-sm)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
            {result?.message || 'This QR verification link is invalid, expired, or cancelled.'}
          </div>
        )}

        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.55, margin: '0 0 1.25rem' }}>
          Privacy notice: Personal guest details are excluded from public QR verification scans. Guests can download their full confirmed voucher PDF from the{' '}
          <Link to="/status" style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
            Reservation Status portal
          </Link>
          .
        </p>

        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem', display: 'flex', flexWrap: 'wrap', gap: '0.85rem', justifyContent: 'space-between', fontSize: '0.82rem' }}>
          <div>
            <strong>Call for directions:</strong>{' '}
            {PROPERTY_CONTACT_PHONES.map((ph, idx) => (
              <React.Fragment key={ph.e164}>
                {idx > 0 ? ' / ' : ''}
                <a href={ph.telHref} style={{ color: 'var(--color-primary)', fontWeight: 600 }}>
                  {ph.display}
                </a>
              </React.Fragment>
            ))}
          </div>
          <a
            href={getWhatsappUrl()}
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--status-confirmed)', fontWeight: 600 }}
          >
            WhatsApp ({PROPERTY_WHATSAPP_DISPLAY})
          </a>
        </div>
      </div>
      </div>
      <SiteFooter />
    </div>
  );
};

export default VerifyReservation;
