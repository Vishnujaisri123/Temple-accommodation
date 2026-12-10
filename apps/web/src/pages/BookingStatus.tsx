import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { API_BASE } from '../utils/api';
import {
  getWhatsappUrl,
  PROPERTY_CONTACT_PHONES,
  PROPERTY_WHATSAPP_DISPLAY
} from '../config/siteConfig';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
import { downloadBookingPdf } from '../utils/bookingPdf';

interface BookingDetail {
  bookingId: string;
  customerName: string;
  phone: string;
  email?: string;
  checkIn?: string;
  checkOut?: string;
  checkInDate?: string;
  checkOutDate?: string;
  accommodationType?: 'PRIVATE_ROOM' | 'HALL';
  adults?: number;
  children?: number;
  bookingStatus: string;
  paymentStatus: string;
  paymentProvider?: string;
  reconciliationStatus?: string;
  reconciliationNotes?: string;
  totalAmount: number;
  guestsCount?: { adults: number; children: number };
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  phonepeTransactionId?: string;
  accommodationId?: {
    _id: string;
    name: string;
    type: string;
    pricePerDay: number;
  };
  bedIds?: Array<{
    _id: string;
    bedNumber: number;
  }>;
}

const getBookingStatusPresentation = (booking: BookingDetail): {
  label: string;
  bg: string;
  color: string;
  border: string;
} => {
  if (booking.bookingStatus === 'CONFIRMED') {
    return {
      label: 'Confirmed by Owner',
      bg: '#F0FDF4',
      color: '#15803D',
      border: '#BBF7D0'
    };
  }
  if (booking.bookingStatus === 'RECONCILIATION_REQUIRED') {
    return {
      label: 'Owner Reconciliation Required',
      bg: '#FFFBEB',
      color: '#B45309',
      border: '#FDE68A'
    };
  }
  if (booking.bookingStatus === 'CONFIRMATION_PENDING' && booking.paymentStatus === 'VERIFIED') {
    return {
      label: 'Paid — awaiting owner confirmation',
      bg: '#EFF6FF',
      color: '#1E40AF',
      border: '#BFDBFE'
    };
  }
  if (booking.bookingStatus === 'CONFIRMATION_PENDING') {
    return {
      label: 'Awaiting Owner Confirmation',
      bg: '#FFFBEB',
      color: '#B45309',
      border: '#FDE68A'
    };
  }
  if (booking.bookingStatus === 'PENDING_PAYMENT') {
    return {
      label: 'Temporary Hold — Payment Pending',
      bg: '#FEF3C7',
      color: '#92400E',
      border: '#FDE68A'
    };
  }
  if (booking.bookingStatus === 'CANCELLED' || booking.bookingStatus === 'REJECTED') {
    return {
      label: booking.bookingStatus === 'CANCELLED' ? 'Cancelled' : 'Hold Released / Rejected',
      bg: '#FEF2F2',
      color: '#B91C1C',
      border: '#FECACA'
    };
  }
  return {
    label: booking.bookingStatus.replace(/_/g, ' '),
    bg: '#F3F4F6',
    color: '#374151',
    border: '#D1D5DB'
  };
};

const BookingStatus: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialQueryId = searchParams.get('id')?.trim() || '';
  const initialTokenParam = searchParams.get('token')?.trim() || '';

  const [bookingIdInput, setBookingIdInput] = useState(initialQueryId);
  const [phoneInput, setPhoneInput] = useState('');
  const [activeToken, setActiveToken] = useState(() => {
    if (initialTokenParam) return initialTokenParam;
    if (initialQueryId) {
      try {
        return window.sessionStorage.getItem(`booking_token_${initialQueryId}`) || '';
      } catch {
        return '';
      }
    }
    return '';
  });

  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState('');
  const [verificationMessage, setVerificationMessage] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  const performLookup = useCallback(
    async (targetBookingId: string, verifiedPhone: string, tokenToUse: string) => {
      const cleanId = targetBookingId.trim().toUpperCase();
      if (!cleanId) {
        setError('Please enter your Booking ID (e.g. VAD-2026-00001).');
        return;
      }

      const cleanPhone = verifiedPhone.replace(/\D/g, '');
      if (!tokenToUse && cleanPhone.length < 10) {
        setBooking(null);
        setVerificationMessage(
          'Enter both your Booking ID and your registered 10-digit mobile number to verify ownership.'
        );
        return;
      }

      setLoading(true);
      setError('');
      setVerificationMessage('');
      setActionMessage('');

      try {
        const query = new URLSearchParams();
        if (cleanPhone.length >= 10) {
          query.set('phone', cleanPhone);
        }
        if (tokenToUse) {
          query.set('token', tokenToUse);
        }

        const headers: Record<string, string> = {};
        if (tokenToUse) headers['X-Booking-Token'] = tokenToUse;
        if (cleanPhone.length >= 10) headers['X-Booking-Phone'] = cleanPhone;

        const res = await fetch(
          `${API_BASE}/bookings/status/${encodeURIComponent(cleanId)}?${query.toString()}`,
          { headers }
        );
        const data = await res.json();

        if (res.status === 403 && data.requiresVerification) {
          setBooking(null);
          setVerificationMessage(
            data.message ||
              'Access verification required: Enter the 10-digit registered mobile number matching this Booking ID.'
          );
          return;
        }

        if (!res.ok || !data.success || !data.data) {
          setBooking(null);
          setError(data.message || 'No matching reservation was found.');
          return;
        }

        setBooking(data.data as BookingDetail);
        if (tokenToUse) {
          setActiveToken(tokenToUse);
        }
      } catch {
        setError('Unable to reach server right now. Please try again shortly.');
        setBooking(null);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!initialQueryId) return;
    const resolvedToken = initialTokenParam || activeToken;
    if (!resolvedToken) return;
    const timer = window.setTimeout(() => {
      performLookup(initialQueryId, '', resolvedToken);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialQueryId, initialTokenParam, activeToken, performLookup]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = phoneInput.replace(/\D/g, '');
    // If the user explicitly typed a phone number, verify with that credentials combination
    performLookup(bookingIdInput, cleanPhone, cleanPhone.length >= 10 ? '' : activeToken);
  };

  const handleCancelBooking = async () => {
    if (!booking) return;
    const cleanPhone = phoneInput.replace(/\D/g, '');
    const confirmed = window.confirm(
      booking.paymentStatus === 'VERIFIED'
        ? 'Cancel this unconfirmed reservation and flag your verified payment for refund review?'
        : 'Cancel this reservation and release the inventory hold?'
    );
    if (!confirmed) return;

    setCancelling(true);
    setError('');
    setActionMessage('');

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (activeToken) headers['X-Booking-Token'] = activeToken;
      if (cleanPhone.length >= 10) headers['X-Booking-Phone'] = cleanPhone;

      const res = await fetch(`${API_BASE}/bookings/${encodeURIComponent(booking.bookingId)}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token: activeToken || undefined,
          phone: cleanPhone.length >= 10 ? cleanPhone : undefined
        })
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        setError(data.message || 'Unable to cancel this reservation.');
        return;
      }

      setActionMessage(data.message || 'Reservation cancelled.');
      if (data.data) {
        setBooking(data.data as BookingDetail);
      } else {
        setBooking({ ...booking, bookingStatus: 'REJECTED' });
      }
    } catch {
      setError('Server error while cancelling reservation. Please contact support.');
    } finally {
      setCancelling(false);
    }
  };

  const formatIstDateTime = (isoString: string | undefined): string => {
    if (!isoString) return 'N/A';
    try {
      return new Date(isoString).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return isoString;
    }
  };

  const handleDownloadPdf = async () => {
    if (!booking) return;
    setDownloadingPdf(true);
    setError('');
    try {
      await downloadBookingPdf({
        bookingId: booking.bookingId,
        token: activeToken || undefined,
        phone: phoneInput.replace(/\D/g, '')
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to download confirmed booking PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const statusBadge = booking ? getBookingStatusPresentation(booking) : null;
  const canDownloadConfirmedPdf =
    Boolean(booking && booking.bookingStatus === 'CONFIRMED' && booking.paymentStatus === 'VERIFIED');
  const canGuestCancel =
    booking &&
    (booking.bookingStatus === 'PENDING_PAYMENT' || booking.bookingStatus === 'CONFIRMATION_PENDING');

  return (
    <div style={{ padding: '7.5rem 1.5rem 5rem', maxWidth: '720px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
        <span
          style={{
            display: 'block',
            fontSize: '0.75rem',
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: 'var(--color-secondary)',
            fontWeight: 600,
            marginBottom: '0.5rem'
          }}
        >
          Verified Guest Portal
        </span>
        <h1
          style={{
            fontFamily: 'Cormorant Garamond, serif',
            fontSize: 'clamp(2rem, 4vw, 2.75rem)',
            fontWeight: 500,
            color: 'var(--color-primary)',
            margin: '0 0 0.5rem'
          }}
        >
          Check Reservation Status
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', margin: 0 }}>
          Enter your Booking Reference ID and registered mobile number to securely view your stay status.
        </p>
      </div>

      {/* Verified Lookup Form */}
      <form
        onSubmit={handleSubmit}
        style={{
          backgroundColor: '#FFFFFF',
          padding: '1.75rem',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-color)',
          marginBottom: '2rem'
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '1rem',
            marginBottom: '1rem'
          }}
        >
          <div>
            <label
              htmlFor="status-booking-id"
              style={{
                display: 'block',
                fontSize: '0.78rem',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: 'var(--color-primary)',
                marginBottom: '0.4rem'
              }}
            >
              Booking ID
            </label>
            <input
              id="status-booking-id"
              type="text"
              className="input-field"
              placeholder="e.g. VAD-2026-00001"
              value={bookingIdInput}
              onChange={(e) => setBookingIdInput(e.target.value)}
              required
            />
          </div>

          <div>
            <label
              htmlFor="status-phone"
              style={{
                display: 'block',
                fontSize: '0.78rem',
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: 'var(--color-primary)',
                marginBottom: '0.4rem'
              }}
            >
              Registered Mobile Number {activeToken ? '(Optional with link)' : '*'}
            </label>
            <input
              id="status-phone"
              type="tel"
              className="input-field"
              placeholder="10-digit registered mobile"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              required={!activeToken}
            />
          </div>
        </div>

        <button
          type="submit"
          className="btn-primary"
          disabled={loading}
          style={{ width: '100%', padding: '0.85rem 1.5rem' }}
        >
          {loading ? 'Verifying Reservation...' : 'Verify & View Reservation'}
        </button>
      </form>

      {verificationMessage && (
        <div
          role="status"
          style={{
            padding: '1rem 1.25rem',
            backgroundColor: '#FFFBEB',
            border: '1px solid #FDE68A',
            color: '#92400E',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '1.5rem',
            fontSize: '0.9rem'
          }}
        >
          {verificationMessage}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            padding: '1rem 1.25rem',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#B91C1C',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '1.5rem',
            fontSize: '0.9rem'
          }}
        >
          {error}
        </div>
      )}

      {actionMessage && (
        <div
          role="status"
          style={{
            padding: '1rem 1.25rem',
            backgroundColor: '#F0FDF4',
            border: '1px solid #BBF7D0',
            color: '#15803D',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '1.5rem',
            fontSize: '0.9rem'
          }}
        >
          {actionMessage}
        </div>
      )}

      {/* Verified Booking Card */}
      {booking && statusBadge && (
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-sm)',
            padding: '2rem'
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
              borderBottom: '1px solid var(--border-color)',
              paddingBottom: '1rem',
              marginBottom: '1.25rem'
            }}
          >
            <div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                Booking Reference
              </span>
              <h2 style={{ margin: '0.2rem 0 0', fontFamily: 'Cinzel, Georgia, serif', fontSize: '1.35rem', color: 'var(--color-primary)' }}>
                {booking.bookingId}
              </h2>
            </div>

            <span
              style={{
                padding: '0.4rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: statusBadge.bg,
                color: statusBadge.color,
                border: `1px solid ${statusBadge.border}`,
                fontWeight: 700,
                fontSize: '0.82rem'
              }}
            >
              {statusBadge.label}
            </span>
          </div>

          <div style={{ display: 'grid', gap: '0.8rem', fontSize: '0.92rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Primary Devotee:</span>
              <span style={{ fontWeight: 600 }}>{booking.customerName}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Accommodation:</span>
              <span style={{ fontWeight: 600, color: 'var(--color-primary)' }}>
                {booking.accommodationId?.name || 'Sanctuary Stay'}
                {booking.bedIds && booking.bedIds.length > 0
                  ? ` (Bed #${booking.bedIds.map((b) => b.bedNumber).join(', #')})`
                  : ''}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Check-In (IST):</span>
              <span style={{ fontWeight: 600 }}>{formatIstDateTime(booking.checkIn || booking.checkInDate)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Check-Out (IST):</span>
              <span style={{ fontWeight: 600 }}>{formatIstDateTime(booking.checkOut || booking.checkOutDate)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Payment Status:</span>
              <span style={{ fontWeight: 600 }}>{booking.paymentStatus}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Total Paid / Tariff:</span>
              <span style={{ fontWeight: 700, fontFamily: 'Cinzel, Georgia, serif', color: 'var(--color-primary)' }}>
                ₹{booking.totalAmount?.toLocaleString('en-IN')}
              </span>
            </div>
            <div style={{ marginTop: '0.25rem' }}>
              <PrasadamHighlight
                unit={booking.accommodationId?.name || booking.accommodationType || 'room-1'}
                mode="review"
                bookedBedCount={booking.bedIds?.length || 1}
                compact
              />
            </div>
          </div>

          {canDownloadConfirmedPdf && (
            <div style={{ marginBottom: '1.25rem' }}>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={downloadingPdf}
                className="btn-primary"
                style={{ width: '100%', padding: '0.9rem 1.4rem', fontSize: '0.9rem' }}
              >
                {downloadingPdf ? 'Preparing Booking PDF...' : 'Download Booking PDF'}
              </button>
            </div>
          )}

          {/* Aligned Cancellation & Status Explanation */}
          {booking.bookingStatus === 'CONFIRMED' && (
            <div
              style={{
                padding: '1rem',
                backgroundColor: '#F0FDF4',
                border: '1px solid #BBF7D0',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.86rem',
                color: '#166534',
                lineHeight: 1.55,
                marginBottom: '1.25rem'
              }}
            >
              <strong>Booking Locked &amp; Confirmed:</strong> Your stay has been approved by the owner. Per sanctuary policy, confirmed stays cannot be cancelled, transferred, or refunded.
            </div>
          )}

          {booking.bookingStatus === 'CONFIRMATION_PENDING' && booking.paymentStatus === 'VERIFIED' && (
            <div
              style={{
                padding: '1rem',
                backgroundColor: '#EFF6FF',
                border: '1px solid #BFDBFE',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.86rem',
                color: '#1E3A8A',
                lineHeight: 1.55,
                marginBottom: '1.25rem'
              }}
            >
              <strong>Paid — awaiting owner confirmation.</strong> Your Razorpay payment is verified and your inventory slot is reserved. Your downloadable Booking PDF with QR verification will be issued once the owner confirms your stay. You may cancel prior to owner approval for a refund review.
            </div>
          )}

          {booking.bookingStatus === 'RECONCILIATION_REQUIRED' && (
            <div
              style={{
                padding: '1rem',
                backgroundColor: '#FFFBEB',
                border: '1px solid #FDE68A',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.86rem',
                color: '#92400E',
                lineHeight: 1.55,
                marginBottom: '1.25rem'
              }}
            >
              <strong>Owner Reconciliation Required:</strong> Your payment settled after the 15-minute inventory hold expired. The sanctuary caretaker is reviewing availability to either assign an equivalent unit or process a refund.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
            <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap', alignItems: 'center', fontSize: '0.84rem' }}>
              <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Call for directions:</span>
              {PROPERTY_CONTACT_PHONES.map((ph) => (
                <a
                  key={ph.e164}
                  href={ph.telHref}
                  style={{ fontWeight: 600, color: 'var(--color-primary)', textDecoration: 'none' }}
                >
                  {ph.display}
                </a>
              ))}
              <a
                href={getWhatsappUrl('Namaste, I have a question regarding my Venkata Durga Rooms reservation.')}
                target="_blank"
                rel="noreferrer"
                style={{ fontWeight: 600, color: 'var(--status-confirmed)', textDecoration: 'none' }}
              >
                WhatsApp ({PROPERTY_WHATSAPP_DISPLAY})
              </a>
              <Link to="/book" style={{ color: 'var(--color-secondary)', textDecoration: 'none', fontWeight: 600 }}>
                Book Another Stay
              </Link>
            </div>

            {canGuestCancel && (
              <button
                type="button"
                onClick={handleCancelBooking}
                disabled={cancelling}
                style={{
                  padding: '0.6rem 1.2rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid #DC2626',
                  backgroundColor: 'transparent',
                  color: '#DC2626',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: cancelling ? 'not-allowed' : 'pointer'
                }}
              >
                {cancelling
                  ? 'Cancelling...'
                  : booking.paymentStatus === 'VERIFIED'
                    ? 'Cancel & Request Refund Review'
                    : 'Cancel Hold'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default BookingStatus;
