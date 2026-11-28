import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';

const PaymentStatus = () => {
  const [searchParams] = useSearchParams();
  const id = searchParams.get('id');
  const tokenParam = searchParams.get('token');
  const [status, setStatus] = useState<'LOADING' | 'SUCCESS' | 'FAILED'>('LOADING');

  useEffect(() => {
    const token = tokenParam || (id ? sessionStorage.getItem(`booking_token_${id}`) : '') || '';

    // Proactively verify status with backend server-to-server gateway check
    const verifyWithServer = async () => {
      try {
        const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
        const headers: Record<string, string> = {
          'Content-Type': 'application/json'
        };
        if (token) headers['X-Booking-Token'] = token;

        // 1. Proactively ask backend to verify order status with PhonePe
        const verifyRes = await fetch(`${API_BASE}/payments/verify-status`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ bookingId: id, token })
        });
        const verifyData = await verifyRes.json();

        if (verifyData.success) {
          if (verifyData.bookingStatus === 'CONFIRMED') {
            setStatus('SUCCESS');
            return;
          } else if (verifyData.bookingStatus === 'REJECTED') {
            setStatus('FAILED');
            return;
          }
        }

        // 2. If still pending webhook delivery, poll booking status endpoint
        const pollStatus = async (attemptsLeft = 5) => {
          if (attemptsLeft <= 0) {
            setStatus('FAILED');
            return;
          }

          try {
            const res = await fetch(
              `${API_BASE}/bookings/status/${id}${token ? `?token=${encodeURIComponent(token)}` : ''}`,
              { headers }
            );
            const data = await res.json();

            if (data.success) {
              if (data.data.bookingStatus === 'CONFIRMED') {
                setStatus('SUCCESS');
                return;
              } else if (data.data.bookingStatus === 'REJECTED') {
                setStatus('FAILED');
                return;
              }
            }
          } catch {
            // continue polling
          }

          setTimeout(() => pollStatus(attemptsLeft - 1), 2000);
        };

        pollStatus();

      } catch (err) {
        setStatus('FAILED');
      }
    };

    if (id) {
      verifyWithServer();
    } else {
      setStatus('FAILED');
    }
  }, [id, tokenParam]);

  return (
    <div className="animate-fade-in" style={{ padding: '6rem 1.5rem', maxWidth: '620px', margin: '0 auto', textAlign: 'center' }}>
      
      {status === 'LOADING' && (
        <div className="card" style={{ padding: '3.5rem 2.5rem', backgroundColor: '#FFFFFF' }}>
          <div style={{ fontSize: '2.5rem', marginBottom: '1.25rem' }}>⏳</div>
          <h2 style={{ fontSize: '1.8rem', color: 'var(--color-primary)', marginBottom: '0.75rem', fontWeight: 500 }}>
            Verifying Payment Status
          </h2>
          <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, fontSize: '0.92rem', margin: 0 }}>
            Connecting securely with PhonePe payment gateway. Please keep this window open while verification completes.
          </p>
        </div>
      )}

      {status === 'SUCCESS' && (
        <div className="card" style={{ padding: '3.5rem 2.5rem', borderTop: '3px solid var(--status-confirmed)', backgroundColor: '#FFFFFF' }}>
          <div style={{ fontSize: '3rem', marginBottom: '1rem', color: 'var(--status-confirmed)' }}>✓</div>
          <span className="editorial-eyebrow" style={{ color: 'var(--status-confirmed)' }}>Payment Confirmed</span>
          <h1 style={{ color: 'var(--color-primary)', fontSize: '2.2rem', margin: '0.4rem 0 1rem 0', fontWeight: 500 }}>
            Reservation Confirmed
          </h1>
          <div className="luxury-divider"><span>❖</span></div>
          <p style={{ color: 'var(--text-muted)', marginBottom: '2rem', lineHeight: 1.65, fontSize: '0.95rem' }}>
            Your reservation <strong>{id}</strong> has been verified and confirmed. We look forward to hosting your pilgrimage stay at Vadapalli.
          </p>
          <Link
            to={`/status?id=${id}${tokenParam ? `&token=${encodeURIComponent(tokenParam)}` : ''}`}
            className="btn btn-primary"
            style={{ padding: '0.75rem 2rem' }}
          >
            View Reservation Details →
          </Link>
        </div>
      )}

      {status === 'FAILED' && (
        <div className="card" style={{ padding: '3.5rem 2.5rem', borderTop: '3px solid var(--status-rejected)', backgroundColor: '#FFFFFF' }}>
          <div style={{ fontSize: '3rem', marginBottom: '1rem', color: 'var(--status-rejected)' }}>✕</div>
          <span className="editorial-eyebrow" style={{ color: 'var(--status-rejected)' }}>Verification Status</span>
          <h1 style={{ color: 'var(--color-primary)', fontSize: '2.2rem', margin: '0.4rem 0 1rem 0', fontWeight: 500 }}>
            Payment Verification Pending
          </h1>
          <div className="luxury-divider"><span>❖</span></div>
          <p style={{ color: 'var(--text-muted)', marginBottom: '2rem', lineHeight: 1.65, fontSize: '0.95rem' }}>
            We could not immediately verify payment for reservation <strong>{id}</strong>. If the amount was deducted from your account, our administration will verify your UTR and confirm your room.
          </p>
          <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to={`/status?id=${id}`} className="btn btn-secondary">
              Check Status
            </Link>
            <Link to="/" className="btn btn-primary">
              Return Home
            </Link>
          </div>
        </div>
      )}

    </div>
  );
};

export default PaymentStatus;
