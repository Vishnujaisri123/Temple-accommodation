import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

const BookingStatus = () => {
  const [searchParams] = useSearchParams();
  const urlId = searchParams.get('id') || '';
  const urlToken = searchParams.get('token') || '';

  const [searchId, setSearchId] = useState(urlId);
  const [verifyPhone, setVerifyPhone] = useState('');
  const token = urlToken;
  const [statusResult, setStatusResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchStatus = async (id: string, tokenVal: string, phoneVal: string) => {
    if (!id.trim()) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const headers: Record<string, string> = {};
      if (tokenVal) headers['X-Booking-Token'] = tokenVal;
      if (phoneVal) headers['X-Booking-Phone'] = phoneVal;

      const queryParams = new URLSearchParams();
      if (tokenVal) queryParams.set('token', tokenVal);
      if (phoneVal) queryParams.set('phone', phoneVal);

      const queryStr = queryParams.toString() ? `?${queryParams.toString()}` : '';
      const res = await fetch(`${API_BASE}/bookings/status/${encodeURIComponent(id.trim())}${queryStr}`, {
        headers
      });
      const data = await res.json();

      if (data.success && data.data) {
        const acc = data.data.accommodationId;
        const accType = data.data.accommodationType || (acc && typeof acc === 'object' ? acc.type : null);
        let roomLabel = 'Private Room';
        if (accType === 'HALL') {
          if (Array.isArray(data.data.bedIds) && data.data.bedIds.length > 0) {
            const bedNums = data.data.bedIds
              .map((b: any) => typeof b === 'object' && b && 'bedNumber' in b ? `Bed #${b.bedNumber}` : 'Bed')
              .join(', ');
            roomLabel = `Shared Hall (${bedNums})`;
          } else {
            roomLabel = 'Shared Hall (Bed Booking)';
          }
        } else if (acc && typeof acc === 'object' && acc.name) {
          roomLabel = `Private Room (${acc.name})`;
        } else {
          roomLabel = 'Private AC Room';
        }

        setStatusResult({
          bookingId: data.data.bookingId,
          customerName: data.data.customerName,
          phone: data.data.phone,
          checkIn: new Date(data.data.checkIn).toLocaleDateString(),
          checkOut: new Date(data.data.checkOut).toLocaleDateString(),
          status: data.data.bookingStatus,
          amount: data.data.totalAmount,
          accommodation: roomLabel,
          isAuthorized: data.isAuthorized,
          isPIIMasked: data.data.isPIIMasked || false
        });
      } else {
        setErrorMsg(data.message || 'Booking not found or access error.');
        setStatusResult(null);
      }
    } catch {
      setErrorMsg('Error checking booking status. Please verify your connection.');
      setStatusResult(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (urlId) {
      fetchStatus(urlId, urlToken, '');
    }
  }, [urlId, urlToken]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchStatus(searchId, token, verifyPhone);
  };

  const handleVerifyOwnership = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyPhone) return;
    fetchStatus(statusResult?.bookingId || searchId, token, verifyPhone);
  };

  const handleCancelBooking = async () => {
    if (!statusResult?.bookingId) return;
    if (!confirm('Are you sure you want to cancel this pending booking?')) return;

    setCancelling(true);
    setErrorMsg(null);

    try {
      const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (token) headers['X-Booking-Token'] = token;
      if (verifyPhone) headers['X-Booking-Phone'] = verifyPhone;

      const res = await fetch(`${API_BASE}/bookings/${encodeURIComponent(statusResult.bookingId)}/cancel`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token,
          phone: verifyPhone
        })
      });

      const data = await res.json();
      if (data.success) {
        alert('Your booking has been cancelled.');
        setStatusResult({ ...statusResult, status: 'REJECTED' });
      } else {
        alert(data.message || 'Failed to cancel booking.');
      }
    } catch {
      alert('Error connecting to server to cancel booking.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="animate-fade-in" style={{ padding: '5rem 1.5rem 6rem 1.5rem', maxWidth: '680px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '3.5rem' }}>
        <span className="editorial-eyebrow">Reservation Records</span>
        <h1 style={{ fontSize: 'clamp(2.2rem, 3.5vw, 2.75rem)', color: 'var(--color-primary)', margin: '0.4rem 0 0.85rem 0', fontWeight: 500 }}>
          Check Reservation Status
        </h1>
        <div className="luxury-divider"><span>❖</span></div>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', margin: '0 auto', lineHeight: 1.6, fontWeight: 300 }}>
          Enter your Booking ID or registered mobile number to review verification status, room assignment, or arrival schedule.
        </p>
      </div>

      <div className="card" style={{ padding: '2.5rem', backgroundColor: '#FFFFFF' }}>
        <form onSubmit={handleSearch}>
          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem' }}>
              Booking ID (e.g. VAD-2026-00001) or Mobile Number
            </label>
            <input 
              type="text" 
              className="input-field" 
              placeholder="Enter Booking ID (e.g. VAD-2026-00001)" 
              required 
              value={searchId} 
              onChange={e => setSearchId(e.target.value)} 
            />
          </div>

          <div style={{ marginBottom: '1.5rem' }}>
            <label style={{ display: 'block', fontWeight: 600, marginBottom: '0.4rem', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
              Registered Mobile Number (Required for ownership verification & cancellation)
            </label>
            <input 
              type="tel" 
              className="input-field" 
              placeholder="Enter 10-digit mobile number" 
              value={verifyPhone} 
              onChange={e => setVerifyPhone(e.target.value)} 
            />
          </div>

          <button 
            type="submit" 
            disabled={loading} 
            className="btn btn-primary" 
            style={{ width: '100%', padding: '0.85rem' }}
          >
            {loading ? 'Checking...' : 'Check Status'}
          </button>
        </form>

        {errorMsg && (
          <div style={{ marginTop: '1.5rem', padding: '1rem', backgroundColor: '#FEF2F2', borderLeft: '4px solid #DC2626', borderRadius: '6px', color: '#991B1B', fontSize: '0.9rem' }}>
            {errorMsg}
          </div>
        )}

        {statusResult && (
          <div style={{ marginTop: '2rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
              <h3 style={{ margin: 0 }}>Booking Details</h3>
              {statusResult.isAuthorized ? (
                <span style={{ fontSize: '0.75rem', backgroundColor: '#DEF7EC', color: '#03543F', padding: '0.25rem 0.65rem', borderRadius: '12px', fontWeight: 700 }}>
                  🔒 Verified Guest
                </span>
              ) : (
                <span style={{ fontSize: '0.75rem', backgroundColor: '#FEF3C7', color: '#92400E', padding: '0.25rem 0.65rem', borderRadius: '12px', fontWeight: 700 }}>
                  🛡️ PII Masked (Privacy Protected)
                </span>
              )}
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.92rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Booking ID</span>
              <span style={{ fontWeight: 600 }}>{statusResult.bookingId}</span>
            </div>
            
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.92rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Devotee Name</span>
              <span style={{ fontWeight: 600 }}>{statusResult.customerName}</span>
            </div>

            {statusResult.phone && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.92rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Mobile Number</span>
                <span style={{ fontWeight: 600 }}>{statusResult.phone}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.92rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Room Booked</span>
              <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
                {statusResult.accommodation.includes('Hall') ? '🛌' : '🛏️'} {statusResult.accommodation}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.92rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Stay Dates</span>
              <span style={{ fontWeight: 600 }}>{statusResult.checkIn} to {statusResult.checkOut}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.92rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Total Amount</span>
              <span style={{ fontWeight: 700, color: 'var(--color-primary)' }}>₹{statusResult.amount}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '1.5rem', fontSize: '0.92rem' }}>
              <span style={{ color: 'var(--text-muted)' }}>Booking Status</span>
              <span style={{ 
                fontWeight: 700, 
                color: statusResult.status === 'CONFIRMED' ? 'var(--status-confirmed)' : statusResult.status === 'REJECTED' ? '#DC2626' : 'var(--status-submitted)'
              }}>
                {statusResult.status.replace(/_/g, ' ')}
              </span>
            </div>

            {/* Ownership Verification Banner if unauthenticated */}
            {!statusResult.isAuthorized && (
              <div style={{ padding: '1.25rem', backgroundColor: '#FFFBEB', border: '1px solid #FCD34D', borderRadius: '10px', marginBottom: '1.5rem' }}>
                <div style={{ fontWeight: 700, color: '#92400E', marginBottom: '0.35rem', fontSize: '0.9rem' }}>
                  🔑 Unlock Full Details & Management Options
                </div>
                <p style={{ fontSize: '0.82rem', color: '#78350F', margin: '0 0 0.85rem 0' }}>
                  Customer details are protected against unauthorized access. Enter the devotee's registered mobile number to verify ownership and unlock cancellation options.
                </p>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="tel"
                    className="input-field"
                    placeholder="Enter registered mobile number"
                    value={verifyPhone}
                    onChange={e => setVerifyPhone(e.target.value)}
                    style={{ flex: 1, padding: '0.55rem 0.75rem', fontSize: '0.85rem' }}
                  />
                  <button
                    type="button"
                    onClick={handleVerifyOwnership}
                    disabled={!verifyPhone}
                    className="btn btn-primary"
                    style={{ padding: '0.55rem 1rem', fontSize: '0.85rem' }}
                  >
                    Verify
                  </button>
                </div>
              </div>
            )}

            {/* Status alerts */}
            {statusResult.status === 'CONFIRMED' ? (
              <div style={{ padding: '1.25rem', backgroundColor: '#F0FFF4', borderLeft: '4px solid #38A169', borderRadius: 'var(--radius-sm)', color: '#276749', fontWeight: 500 }}>
                ✅ Your booking is confirmed. As per temple accommodation policy, confirmed bookings cannot be cancelled.
              </div>
            ) : statusResult.status === 'REJECTED' ? (
              <div style={{ padding: '1.25rem', backgroundColor: '#FEF2F2', borderLeft: '4px solid #DC2626', borderRadius: 'var(--radius-sm)', color: '#991B1B', fontWeight: 500 }}>
                ⛔ This booking was cancelled or rejected.
              </div>
            ) : (
              <div>
                <div style={{ padding: '1.25rem', backgroundColor: '#EFF6FF', borderLeft: '4px solid #2563EB', borderRadius: 'var(--radius-sm)', color: '#1E40AF', fontWeight: 500, marginBottom: '1rem' }}>
                  ⏳ Your booking is awaiting owner verification. The accommodation owner will call you shortly to verify and confirm.
                </div>

                {statusResult.isAuthorized ? (
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={handleCancelBooking}
                    className="btn"
                    style={{ width: '100%', backgroundColor: '#FEE2E2', color: '#991B1B', border: '1px solid #FECACA', fontSize: '0.88rem', fontWeight: 600, padding: '0.75rem' }}
                  >
                    {cancelling ? 'Cancelling...' : 'Cancel Pending Booking'}
                  </button>
                ) : (
                  <div style={{ textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Verify ownership above to enable booking cancellation.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default BookingStatus;
