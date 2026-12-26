import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { API_BASE } from '../utils/api';
import {
  getWhatsappUrl,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_WHATSAPP_DISPLAY
} from '../config/siteConfig';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
import { SiteFooter } from '../components/common/SiteFooter';
import { downloadBookingPdf } from '../utils/bookingPdf';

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
  accommodationType?: 'PRIVATE_ROOM' | 'HALL';
  accommodationId?: {
    name?: string;
    type?: string;
  };
  bedIds?: Array<{
    _id: string;
    bedNumber: number;
  }>;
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
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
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

  const resolvedToken = (() => {
    if (urlToken) return urlToken;
    if (!bookingId || typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem(`booking_token_${bookingId}`) || '';
    } catch {
      return '';
    }
  })();

  const handleDownloadPdf = async () => {
    const idToUse = booking?.bookingId || bookingId;
    if (!idToUse) return;
    setDownloadingPdf(true);
    setPdfError('');
    try {
      await downloadBookingPdf({
        bookingId: idToUse,
        token: resolvedToken || undefined
      });
    } catch (err: unknown) {
      setPdfError(err instanceof Error ? err.message : 'Unable to download confirmed booking PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const tokenQuery = urlToken ? `&token=${encodeURIComponent(urlToken)}` : '';

  return (
    <div className="vdr-ed-scope" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <div className="vdr-ed-page vdr-ed-page--compact" style={{ textAlign: 'center' }}>
        <div className="vdr-ed-panel" style={{ padding: 'clamp(2rem, 4vw, 3rem) clamp(1.25rem, 3vw, 2.25rem)' }}>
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
            <p style={{ color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '1.25rem' }}>
              Your stay is confirmed under reference <strong>{booking?.bookingId || bookingId}</strong>. Please carry original Government Photo ID at check-in.
            </p>
            {booking && (
              <div style={{ margin: '0 auto 1.35rem', textAlign: 'left' }}>
                <PrasadamHighlight
                  unit={booking.accommodationId?.name || booking.accommodationType || 'room-1'}
                  mode="review"
                  bookedBedCount={booking.bedIds?.length || 1}
                  compact
                />
              </div>
            )}
            {pdfError && (
              <div role="alert" style={{ marginBottom: '1rem', padding: '0.65rem 0.85rem', backgroundColor: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', borderRadius: 'var(--radius-sm)', fontSize: '0.84rem' }}>
                {pdfError}
              </div>
            )}
            <div style={{ marginBottom: '1.5rem' }}>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloadingPdf}
                aria-busy={downloadingPdf}
                className="vdr-btn"
                style={{ width: '100%', fontSize: '0.9rem' }}
              >
                {downloadingPdf ? 'Preparing Booking PDF...' : 'Download Booking PDF'}
              </button>
            </div>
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginBottom: '1.25rem', alignItems: 'center' }}>
              {PROPERTY_CONTACT_PHONES.map((ph) => (
                <a
                  key={ph.e164}
                  href={ph.telHref}
                  className="btn-primary"
                  style={{ display: 'inline-block', textDecoration: 'none' }}
                >
                  Call for directions ({ph.display})
                </a>
              ))}
              <a
                href={getWhatsappUrl('Namaste, my payment settled late and I need assistance with my VDR booking.')}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--status-confirmed)', fontWeight: 600, fontSize: '0.88rem' }}
              >
                WhatsApp Support ({PROPERTY_WHATSAPP_DISPLAY})
              </a>
            </div>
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
      <SiteFooter />
    </div>
  );
};

export default PaymentStatus;
