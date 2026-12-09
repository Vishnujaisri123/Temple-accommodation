import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { API_BASE } from '../utils/api';
import { SITE_PHONE_DISPLAY, SITE_PHONE_TEL } from '../config/siteConfig';

interface PaymentBookingDetails {
  bookingId: string;
  customerName: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentProvider?: string;
  reconciliationStatus?: string;
  totalAmount: number;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  phonepeTransactionId?: string;
  accommodationId?: {
    name?: string;
    type?: string;
  };
}

type ViewState =
  | 'POLLING'
  | 'CONFIRMED'
  | 'CONFIRMATION_PENDING'
  | 'RECONCILIATION_REQUIRED'
  | 'PENDING'
  | 'FAILED';

const deriveViewState = (b: PaymentBookingDetails): ViewState => {
  if (b.bookingStatus === 'CONFIRMED') return 'CONFIRMED';
  if (b.bookingStatus === 'RECONCILIATION_REQUIRED') return 'RECONCILIATION_REQUIRED';
  if (b.bookingStatus === 'CONFIRMATION_PENDING' || b.paymentStatus === 'VERIFIED') {
    return 'CONFIRMATION_PENDING';
  }
  if (b.paymentStatus === 'FAILED' || b.bookingStatus === 'CANCELLED') {
    return 'FAILED';
  }
  return 'PENDING';
};

const PaymentStatus: React.FC = () => {
  const [searchParams] = useSearchParams();
  const bookingId = searchParams.get('id')?.trim() || '';
  const urlToken = searchParams.get('token')?.trim() || '';

  const [viewState, setViewState] = useState<ViewState>(() => (bookingId ? 'POLLING' : 'FAILED'));
  const [booking, setBooking] = useState<PaymentBookingDetails | null>(null);
  const [errorDetail, setErrorDetail] = useState<string>(() =>
    bookingId ? '' : 'Missing booking reference ID in verification URL.'
  );

  useEffect(() => {
    if (!bookingId) return;

    let storedToken = urlToken;
    if (!storedToken) {
      try {
        storedToken = window.sessionStorage.getItem(`booking_token_${bookingId}`) || '';
      } catch {
        storedToken = '';
      }
    }

    let isMounted = true;
    let attempts = 0;
    const maxAttempts = 8;
    let pollTimer: number | null = null;

    const verifyAndFetch = async () => {
      try {
        const headers: Record<string, string> = {};
        if (storedToken) {
          headers['X-Booking-Token'] = storedToken;
        }

        const statusUrl = `${API_BASE}/bookings/status/${encodeURIComponent(bookingId)}${
          storedToken ? `?token=${encodeURIComponent(storedToken)}` : ''
        }`;

        const bookingRes = await fetch(statusUrl, { headers });
        const bookingJson = await bookingRes.json();

        if (!isMounted) return;

        if (!bookingRes.ok || !bookingJson.success || !bookingJson.data) {
          setErrorDetail(
            bookingJson.message ||
              'Access verification is required to inspect this payment. Please verify with your Booking ID and registered mobile number.'
          );
          setViewState('FAILED');
          return;
        }

        let currentBooking = bookingJson.data as PaymentBookingDetails;

        // Legacy PhonePe server verification if provider is PHONEPE and still pending
        if (
          currentBooking.paymentProvider === 'PHONEPE' &&
          currentBooking.paymentStatus === 'PENDING'
        ) {
          const verifyRes = await fetch(`${API_BASE}/payments/verify-status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ bookingId, token: storedToken })
          });
          if (verifyRes.ok) {
            const refreshedRes = await fetch(statusUrl, { headers });
            const refreshedJson = await refreshedRes.json();
            if (refreshedRes.ok && refreshedJson.data) {
              currentBooking = refreshedJson.data as PaymentBookingDetails;
            }
          }
        }

        if (!isMounted) return;
        setBooking(currentBooking);
        const nextState = deriveViewState(currentBooking);
        setViewState(nextState);

        if (nextState === 'PENDING' && attempts < maxAttempts) {
          attempts += 1;
          pollTimer = window.setTimeout(verifyAndFetch, 3000);
        }
      } catch {
        if (!isMounted) return;
        setErrorDetail('Unable to reach server to verify payment status. Please check in Reservation Status.');
        setViewState('FAILED');
      }
    };

    verifyAndFetch();

    return () => {
      isMounted = false;
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
      }
    };
  }, [bookingId, urlToken]);

  const tokenQuery = urlToken ? `&token=${encodeURIComponent(urlToken)}` : '';

  return (
    <div style={{ padding: '7.5rem 1.5rem 5rem', maxWidth: '640px', margin: '0 auto', textAlign: 'center' }}>
      <div className="card" style={{ padding: '3rem 2rem', backgroundColor: '#FFFFFF', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
        {viewState === 'POLLING' && (
          <div>
            <div style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>⏳</div>
            <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '2rem', color: 'var(--color-primary)', margin: '0 0 0.75rem' }}>
              Verifying Payment Status...
            </h1>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.6 }}>
              Confirming payment receipt with server records. Please wait a moment.
            </p>
          </div>
        )}

        {viewState === 'CONFIRMED' && (
          <div>
            <div style={{ fontSize: '3rem', marginBottom: '1rem', color: '#15803D' }}>✓</div>
            <span style={{ display: 'inline-block', padding: '0.3rem 0.8rem', backgroundColor: '#F0FDF4', color: '#15803D', borderRadius: 'var(--radius-sm)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.85rem' }}>
              Confirmed • Owner Approved
            </span>
            <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '2.1rem', color: '#15803D', margin: '0 0 0.75rem' }}>
              Reservation Confirmed
            </h1>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1.75rem' }}>
              Your stay is confirmed under reference <strong>{booking?.bookingId || bookingId}</strong>. Please carry original Government Photo ID at check-in.
            </p>
          </div>
        )}

        {viewState === 'CONFIRMATION_PENDING' && (
          <div>
            <div style={{ fontSize: '2.8rem', marginBottom: '1rem', color: '#1E40AF' }}>✓</div>
            <span style={{ display: 'inline-block', padding: '0.35rem 0.9rem', backgroundColor: '#EFF6FF', color: '#1E40AF', border: '1px solid #BFDBFE', borderRadius: 'var(--radius-sm)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.85rem' }}>
              Payment Verified
            </span>
            <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '2.1rem', color: 'var(--color-primary)', margin: '0 0 0.75rem' }}>
              Paid — awaiting owner confirmation
            </h1>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.65, marginBottom: '1.5rem' }}>
              We have verified your payment for booking <strong>{booking?.bookingId || bookingId}</strong>
              {booking?.totalAmount ? ` (₹${booking.totalAmount.toLocaleString('en-IN')})` : ''}.
              Your unit hold is secured and awaits final approval from the sanctuary owner.
            </p>
            {booking?.razorpayPaymentId && (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontFamily: 'monospace', marginBottom: '1.5rem' }}>
                Payment Ref: {booking.razorpayPaymentId}
              </p>
            )}
          </div>
        )}

        {viewState === 'RECONCILIATION_REQUIRED' && (
          <div>
            <div style={{ fontSize: '2.6rem', marginBottom: '1rem', color: '#B45309' }}>⚠</div>
            <span style={{ display: 'inline-block', padding: '0.35rem 0.9rem', backgroundColor: '#FFFBEB', color: '#B45309', border: '1px solid #FDE68A', borderRadius: 'var(--radius-sm)', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.85rem' }}>
              Owner Reconciliation Required
            </span>
            <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '2rem', color: '#92400E', margin: '0 0 0.75rem' }}>
              Late Payment Received Safely
            </h1>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.65, marginBottom: '1.5rem' }}>
              Your payment for <strong>{booking?.bookingId || bookingId}</strong> succeeded after the 15-minute inventory hold expired. To prevent double-booking, the caretaker will either assign an available room/bed or initiate a refund review.
            </p>
            <a
              href={`tel:${SITE_PHONE_TEL}`}
              className="btn-primary"
              style={{ display: 'inline-block', textDecoration: 'none', marginBottom: '1.25rem' }}
            >
              Call for directions &amp; support ({SITE_PHONE_DISPLAY})
            </a>
          </div>
        )}

        {viewState === 'PENDING' && (
          <div>
            <div style={{ fontSize: '2.6rem', marginBottom: '1rem', color: '#D97706' }}>⏳</div>
            <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '2rem', color: '#D97706', margin: '0 0 0.75rem' }}>
              Payment Verification Pending
            </h1>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1.5rem' }}>
              Your transaction for <strong>{booking?.bookingId || bookingId}</strong> is still awaiting final gateway settlement. Check your status again in a few moments.
            </p>
          </div>
        )}

        {viewState === 'FAILED' && (
          <div>
            <div style={{ fontSize: '2.8rem', marginBottom: '1rem', color: '#DC2626' }}>✕</div>
            <h1 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '2rem', color: '#DC2626', margin: '0 0 0.75rem' }}>
              Payment Not Completed
            </h1>
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1.75rem' }}>
              {errorDetail || 'We could not confirm payment completion for this reservation.'}
            </p>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
          {bookingId && (
            <Link
              to={`/status?id=${encodeURIComponent(bookingId)}${tokenQuery}`}
              className="btn-primary"
              style={{ textDecoration: 'none' }}
            >
              View Reservation Status
            </Link>
          )}
          <Link
            to="/book"
            style={{
              padding: '0.8rem 1.5rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              color: 'var(--color-primary)',
              textDecoration: 'none',
              fontSize: '0.85rem',
              fontWeight: 600
            }}
          >
            Back to Booking
          </Link>
        </div>
      </div>
    </div>
  );
};

export default PaymentStatus;
