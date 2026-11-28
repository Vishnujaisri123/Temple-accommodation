import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import {
  DateTimeAvailabilitySelector
} from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import {
  toKolkataIsoString,
  formatKolkataDate,
  formatKolkataTime
} from '../utils/dateTime';
import { DEFAULT_ACCOMMODATIONS } from '../data/accommodations';
import type { AccommodationItem } from '../data/accommodations';
import { API_BASE } from '../utils/api';

const Booking: React.FC = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [step, setStep] = useState(1);
  // Initialize immediately with authentic sanctuary accommodations for instant 0ms rendering
  const [accommodations, setAccommodations] = useState<AccommodationItem[]>(DEFAULT_ACCOMMODATIONS);
  const [loadingAccommodations, setLoadingAccommodations] = useState(false);

  // Date, Time & Duration State
  const [checkInDate, setCheckInDate] = useState<string>('');
  const [checkInTime, setCheckInTime] = useState<string>('');
  const [durationHours, setDurationHours] = useState<number>(12);

  // Selected Accommodation & Beds
  const [selectedAccId, setSelectedAccId] = useState<string>(DEFAULT_ACCOMMODATIONS[0]._id);
  const [selectedBedIds, setSelectedBedIds] = useState<string[]>([]);
  const [accommodationFilter, setAccommodationFilter] = useState<'ALL' | 'PRIVATE_ROOM' | 'HALL'>('ALL');
  const [liveAvailability, setLiveAvailability] = useState<AvailabilityData | null>(null);

  // Guest Details
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [honeypot, setHoneypot] = useState('');

  // Review & Payment
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [bookingResponse, setBookingResponse] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // 1. Fetch live accommodations from backend with graceful timeout fallback
  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    fetch(`${API_BASE}/accommodations`, { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data) && data.data.length > 0) {
          setAccommodations(data.data);
        }
      })
      .catch(err => {
        if (err.name !== 'AbortError') {
          console.warn("Using baseline accommodations for booking:", err.message);
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
        setLoadingAccommodations(false);
      });

    return () => {
      controller.abort();
      clearTimeout(timeoutId);
    };
  }, []);

  // 2. Initialize from URL parameter (e.g. /book/:id) or query params
  useEffect(() => {
    if (accommodations.length === 0) return;

    if (id) {
      const lower = id.toLowerCase();
      if (lower.includes('hall')) {
        const hall = accommodations.find(a => a.type === 'HALL');
        if (hall) setSelectedAccId(hall._id);
      } else if (lower.includes('room1') || lower.includes('room 1')) {
        const r1 = accommodations.find(a => a.name.toLowerCase().includes('room 1'));
        if (r1) setSelectedAccId(r1._id);
      } else if (lower.includes('room2') || lower.includes('room 2')) {
        const r2 = accommodations.find(a => a.name.toLowerCase().includes('room 2'));
        if (r2) setSelectedAccId(r2._id);
      } else {
        const match = accommodations.find(a => a._id === id);
        if (match) setSelectedAccId(match._id);
        else setSelectedAccId(accommodations[0]._id);
      }
    } else if (!selectedAccId && accommodations.length > 0) {
      setSelectedAccId(accommodations[0]._id);
    }
  }, [id, accommodations, selectedAccId]);

  // Prepopulate from URL search parameters if passed
  useEffect(() => {
    const qIn = searchParams.get('checkIn');
    const qOut = searchParams.get('checkOut');
    if (qIn) {
      const inDate = new Date(qIn);
      if (!isNaN(inDate.getTime())) {
        // extract YYYY-MM-DD
        const dStr = inDate.toISOString().slice(0, 10);
        const hStr = String(inDate.getHours()).padStart(2, '0');
        const mStr = inDate.getMinutes() < 30 ? '00' : '30';
        setCheckInDate(dStr);
        setCheckInTime(`${hStr}:${mStr}`);
        if (qOut) {
          const outDate = new Date(qOut);
          if (!isNaN(outDate.getTime())) {
            const diffHours = Math.round((outDate.getTime() - inDate.getTime()) / (1000 * 60 * 60));
            if (diffHours >= 12) {
              setDurationHours(diffHours);
            }
          }
        }
      }
    }
  }, [searchParams]);

  // Active accommodation object
  const activeAccommodation = useMemo(() => {
    return accommodations.find(a => a._id === selectedAccId) || null;
  }, [accommodations, selectedAccId]);

  // Filtered accommodations for selection view
  const displayedAccommodations = useMemo(() => {
    if (accommodationFilter === 'ALL') return accommodations;
    return accommodations.filter(a => a.type === accommodationFilter);
  }, [accommodations, accommodationFilter]);

  // Change or select accommodation with automatic validation adjustments
  const handleSelectAccommodation = (accId: string) => {
    setSelectedAccId(accId);
    setErrorMessage(null);

    const targetAcc = accommodations.find(a => a._id === accId);
    if (!targetAcc) return;

    if (targetAcc.type === 'HALL') {
      // For shared hall, default to bed-1 if nothing selected
      if (selectedBedIds.length === 0) {
        setSelectedBedIds(['bed-1']);
      }
    } else {
      // For private room, clear bed selection and enforce max 2 adults / max 2 children
      setSelectedBedIds([]);
      if (adults > 2) setAdults(2);
      if (children > 2) setChildren(2);
    }
  };

  // Real-time Bed list for Hall
  const hallBeds = useMemo(() => {
    if (!activeAccommodation || activeAccommodation.type !== 'HALL') return [];
    if (liveAvailability && liveAvailability.hall) {
      // Create bed numbers 1 to 5
      const availableSet = new Set(liveAvailability.hall.availableBedIds);
      return Array.from({ length: 5 }, (_, i) => {
        const bedNum = i + 1;
        const matchingId = liveAvailability.hall.availableBedIds[i] || `bed-id-${bedNum}`;
        return {
          id: matchingId,
          bedNumber: bedNum,
          pricePerDay: activeAccommodation.pricePerDay || 300,
          available: availableSet.has(matchingId) || (liveAvailability.hall.available >= bedNum)
        };
      });
    }
    return Array.from({ length: 5 }, (_, i) => ({
      id: `bed-${i + 1}`,
      bedNumber: i + 1,
      pricePerDay: 300,
      available: true
    }));
  }, [activeAccommodation, liveAvailability]);

  // Computed Check-in and Check-out ISO strings
  const { checkInIso, checkOutIso, numberOfSlots } = useMemo(() => {
    if (!checkInDate || !checkInTime) {
      return { checkInIso: '', checkOutIso: '', numberOfSlots: 1 };
    }
    const inIso = toKolkataIsoString(checkInDate, checkInTime);
    const inDate = new Date(inIso);
    const outDate = new Date(inDate.getTime() + durationHours * 60 * 60 * 1000);
    const outIso = outDate.toISOString();
    const slots = Math.max(1, Math.ceil(durationHours / 12));
    return { checkInIso: inIso, checkOutIso: outIso, numberOfSlots: slots };
  }, [checkInDate, checkInTime, durationHours]);

  // Pricing Calculation based on 12-hour billing slots
  const pricing = useMemo(() => {
    if (!activeAccommodation) return { baseAmount: 0, gstRate: 12, gstAmount: 0, totalAmount: 0 };
    let base = 0;
    if (activeAccommodation.type === 'PRIVATE_ROOM') {
      base = activeAccommodation.pricePerDay * numberOfSlots;
    } else {
      const bedsCount = Math.max(1, selectedBedIds.length);
      base = activeAccommodation.pricePerDay * bedsCount * numberOfSlots;
    }
    const gstRate = 12; // 12% standard GST
    const gst = Math.round(((base * gstRate) / 100) * 100) / 100;
    return {
      baseAmount: base,
      gstRate,
      gstAmount: gst,
      totalAmount: Math.round((base + gst) * 100) / 100
    };
  }, [activeAccommodation, numberOfSlots, selectedBedIds]);

  // Bed selection toggle for Hall
  const toggleBedSelection = (bedId: string) => {
    setSelectedBedIds(prev => {
      if (prev.includes(bedId)) {
        return prev.filter(id => id !== bedId);
      } else {
        return [...prev, bedId];
      }
    });
  };

  // Determine if proceeding should be disabled
  const isSelectionUnavailable = useMemo(() => {
    if (!liveAvailability) return false;
    if (activeAccommodation?.type === 'PRIVATE_ROOM') {
      return liveAvailability.privateRooms.available <= 0;
    }
    if (activeAccommodation?.type === 'HALL') {
      return liveAvailability.hall.available <= 0;
    }
    return liveAvailability.allUnavailable;
  }, [liveAvailability, activeAccommodation]);

  // Step 1: Proceed to Review
  const handleProceedToReview = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!checkInDate || !checkInTime) {
      setErrorMessage("Please select both check-in date and check-in time.");
      return;
    }

    if (!activeAccommodation) {
      setErrorMessage("Please select an accommodation option.");
      return;
    }

    if (isSelectionUnavailable) {
      setErrorMessage("Sorry, no accommodation is available for your selected date and time. Please choose another date or time.");
      return;
    }

    if (activeAccommodation.type === 'HALL' && selectedBedIds.length === 0) {
      setErrorMessage("Please select at least one bed in the shared hall.");
      return;
    }

    setStep(2);
  };

  // Step 2: Create Booking in Backend
  const handleCreateBooking = async () => {
    if (!acceptedPolicy) {
      setErrorMessage("You must read and agree to the booking and no-cancellation policy to proceed.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      // Ensure valid bed IDs for hall
      let resolvedBedIds = selectedBedIds;
      if (activeAccommodation?.type === 'HALL') {
        if (liveAvailability?.hall.availableBedIds && liveAvailability.hall.availableBedIds.length > 0) {
          resolvedBedIds = liveAvailability.hall.availableBedIds.slice(0, Math.max(1, selectedBedIds.length));
        }
      }

      // If private room, automatically assign an available room ID if current selection is booked
      let targetAccommodationId = activeAccommodation?._id;
      if (activeAccommodation?.type === 'PRIVATE_ROOM' && liveAvailability?.privateRooms.availableIds.length) {
        if (!liveAvailability.privateRooms.availableIds.includes(targetAccommodationId || '')) {
          targetAccommodationId = liveAvailability.privateRooms.availableIds[0];
        }
      }

      const payload = {
        customerName,
        phone,
        address,
        checkIn: checkInIso,
        checkOut: checkOutIso,
        adults,
        children,
        childrenAges: children > 0 ? Array(children).fill(8) : [],
        accommodationType: activeAccommodation?.type,
        accommodationId: targetAccommodationId,
        bedIds: activeAccommodation?.type === 'HALL' ? resolvedBedIds : undefined,
        policyAccepted: true,
        website_hp: honeypot || undefined
      };

      const res = await fetch(`${API_BASE}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (data.success && data.data) {
        setBookingResponse(data.data);
        setStep(3);
      } else {
        setErrorMessage(data.message || "Failed to initialize booking. Please try another time slot.");
      }
    } catch (err: any) {
      setErrorMessage("An unexpected network error occurred while creating your reservation.");
    } finally {
      setSubmitting(false);
    }
  };

  // Step 3: Initiate PhonePe Payment Gateway
  const handlePaymentSubmit = async () => {
    if (!bookingResponse?.bookingId) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`${API_BASE}/payments/initiate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Booking-Token': bookingResponse.bookingAccessToken || ''
        },
        body: JSON.stringify({
          bookingId: bookingResponse.bookingId,
          token: bookingResponse.bookingAccessToken
        })
      });
      const data = await res.json();

      if (data.success && data.url) {
        if (bookingResponse.bookingAccessToken) {
          sessionStorage.setItem(`booking_token_${bookingResponse.bookingId}`, bookingResponse.bookingAccessToken);
        }
        window.location.href = data.url;
      } else {
        setErrorMessage(data.message || "Payment initiation failed. Please select another slot if unavailable.");
      }
    } catch (err) {
      setErrorMessage("Failed to connect to PhonePe gateway.");
    } finally {
      setSubmitting(false);
    }
  };

  // Test Mode Skip Payment
  const handleMockPayment = async () => {
    if (!bookingResponse?.bookingId) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/bookings/${bookingResponse.bookingId}/payment`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Booking-Token': bookingResponse.bookingAccessToken || ''
        },
        body: JSON.stringify({
          paymentReference: `TEST-UTR-${Date.now()}`,
          token: bookingResponse.bookingAccessToken
        })
      });
      const data = await res.json();
      if (data.success) {
        const tokenQuery = bookingResponse.bookingAccessToken ? `&token=${encodeURIComponent(bookingResponse.bookingAccessToken)}` : '';
        navigate(`/status?id=${bookingResponse.bookingId}${tokenQuery}`);
      } else {
        setErrorMessage(data.message || "Mock payment failed.");
      }
    } catch (err) {
      setErrorMessage("Error submitting test payment.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingAccommodations) {
    return (
      <div style={{ padding: '6rem 2rem', textAlign: 'center', color: 'var(--color-primary)' }}>
        <h2>Loading temple accommodation options...</h2>
      </div>
    );
  }

  return (
    <section className="animate-fade-in" style={{ padding: '4rem 1.5rem 5rem', maxWidth: '860px', margin: '0 auto' }}>
      {/* Editorial Page Header */}
      <div style={{ textAlign: 'center', marginBottom: '2.75rem' }}>
        <span className="editorial-eyebrow" style={{ display: 'inline-block', marginBottom: '0.5rem' }}>
          Sanctuary Reservation &bull; 12-Hour Darshan Slots
        </span>
        <h1 className="heading-serif" style={{ fontSize: 'clamp(2rem, 4vw, 2.75rem)', color: 'var(--color-primary)', margin: '0.25rem 0 0.5rem' }}>
          Reserve Your Sacred Stay
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', maxWidth: '560px', margin: '0 auto', lineHeight: 1.6 }}>
          Located just 200 metres from Sri Venkateswara Swamy Temple. Stays are structured in tailored 12-hour slots for prayer and peaceful rest.
        </p>
      </div>

      {/* Editorial Progress Stepper */}
      <div 
        style={{ 
          display: 'flex', 
          justifyContent: 'center', 
          alignItems: 'center', 
          gap: 'clamp(0.75rem, 3vw, 2rem)', 
          marginBottom: '2.5rem',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '1.25rem',
          flexWrap: 'wrap'
        }}
        role="navigation"
        aria-label="Booking steps navigation"
      >
        {/* Step 1: Stay & Details */}
        <button
          type="button"
          onClick={() => {
            setErrorMessage(null);
            setStep(1);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: 'transparent',
            border: 'none',
            borderBottom: step === 1 ? '2px solid var(--color-primary)' : '2px solid transparent',
            padding: '0.5rem 0.25rem',
            color: step >= 1 ? 'var(--color-primary)' : 'var(--text-muted)',
            fontWeight: step === 1 ? 600 : 500,
            cursor: step > 1 ? 'pointer' : 'default',
            transition: 'all 0.2s ease'
          }}
          title={step > 1 ? "Click to go back and edit stay or devotee details" : "Current step: Stay & Details"}
        >
          <span style={{ 
            fontFamily: 'Cinzel, Georgia, serif', 
            fontSize: '0.75rem', 
            letterSpacing: '0.12em',
            color: step === 1 ? 'var(--color-primary)' : 'var(--color-secondary)'
          }}>
            01
          </span>
          <span style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Stay &amp; Details
          </span>
          {step > 1 && (
            <span style={{ fontSize: '0.7rem', color: 'var(--color-secondary)', marginLeft: '0.2rem' }}>&bull; Edit</span>
          )}
        </button>

        <span style={{ color: 'var(--border-color)', fontSize: '0.8rem', userSelect: 'none' }}>/</span>

        {/* Step 2: Review */}
        <button
          type="button"
          onClick={() => {
            if (step === 3) {
              setErrorMessage(null);
              setStep(2);
            } else if (step === 1) {
              if (!checkInDate || !checkInTime) {
                setErrorMessage("Please select both check-in date and check-in time first.");
                return;
              }
              if (!activeAccommodation) {
                setErrorMessage("Please select an accommodation option first.");
                return;
              }
              if (activeAccommodation.type === 'HALL' && selectedBedIds.length === 0) {
                setErrorMessage("Please select at least one bed in the shared hall.");
                return;
              }
              setErrorMessage(null);
              setStep(2);
            }
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: 'transparent',
            border: 'none',
            borderBottom: step === 2 ? '2px solid var(--color-primary)' : '2px solid transparent',
            padding: '0.5rem 0.25rem',
            color: step >= 2 ? 'var(--color-primary)' : 'var(--text-muted)',
            fontWeight: step === 2 ? 600 : 500,
            cursor: step === 3 || (step === 1 && Boolean(checkInDate && checkInTime && activeAccommodation)) ? 'pointer' : 'default',
            transition: 'all 0.2s ease'
          }}
          title={step === 3 ? "Click to go back and review booking details" : step === 1 ? "Click to proceed to Review" : "Current step: Review"}
        >
          <span style={{ 
            fontFamily: 'Cinzel, Georgia, serif', 
            fontSize: '0.75rem', 
            letterSpacing: '0.12em',
            color: step === 2 ? 'var(--color-primary)' : 'var(--color-secondary)'
          }}>
            02
          </span>
          <span style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Review &amp; Terms
          </span>
          {step === 3 && (
            <span style={{ fontSize: '0.7rem', color: 'var(--color-secondary)', marginLeft: '0.2rem' }}>&bull; Review</span>
          )}
        </button>

        <span style={{ color: 'var(--border-color)', fontSize: '0.8rem', userSelect: 'none' }}>/</span>

        {/* Step 3: Payment */}
        <button
          type="button"
          onClick={() => {
            if (step < 3 && bookingResponse) {
              setErrorMessage(null);
              setStep(3);
            }
          }}
          disabled={step === 3 || !bookingResponse}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            background: 'transparent',
            border: 'none',
            borderBottom: step === 3 ? '2px solid var(--color-primary)' : '2px solid transparent',
            padding: '0.5rem 0.25rem',
            color: step === 3 ? 'var(--color-primary)' : 'var(--text-muted)',
            fontWeight: step === 3 ? 600 : 500,
            cursor: step < 3 && bookingResponse ? 'pointer' : 'default',
            transition: 'all 0.2s ease'
          }}
          title={step === 3 ? "Current step: Payment" : bookingResponse ? "Return to active payment screen" : "Complete review to access payment"}
        >
          <span style={{ 
            fontFamily: 'Cinzel, Georgia, serif', 
            fontSize: '0.75rem', 
            letterSpacing: '0.12em',
            color: step === 3 ? 'var(--color-primary)' : 'var(--color-secondary)'
          }}>
            03
          </span>
          <span style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Confirmation &amp; Payment
          </span>
        </button>
      </div>

      {errorMessage && (
        <div style={{ marginBottom: '1.75rem', padding: '1rem 1.25rem', backgroundColor: '#FAF5F2', border: '1px solid #D97706', borderRadius: 'var(--radius-sm)', color: '#92400E', fontSize: '0.9rem', lineHeight: 1.5 }}>
          {errorMessage}
        </div>
      )}

      <div className="card" style={{ padding: '2.5rem 2.25rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)' }}>
        {/* ==================================================== */}
        {/* STEP 1: DATE, TIME, INVENTORY & GUEST DETAILS */}
        {/* ==================================================== */}
        {step === 1 && (
          <form onSubmit={handleProceedToReview}>
            {/* 1. Accommodation Selection */}
            <div id="accommodation-section" style={{ marginBottom: '2.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <div>
                  <label htmlFor="acc-type-select" style={{ display: 'block', fontSize: '1.05rem', fontFamily: 'Cormorant Garamond, serif', fontWeight: 600, color: 'var(--color-primary)', margin: 0 }}>
                    1. Select Accommodation Type
                  </label>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Choose between private suites (AC Deluxe) or individual shared hall beds.
                  </p>
                </div>

                {/* Filter Tabs */}
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setAccommodationFilter('ALL')}
                    style={{
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${accommodationFilter === 'ALL' ? 'var(--color-primary)' : 'var(--border-color)'}`,
                      backgroundColor: accommodationFilter === 'ALL' ? 'var(--color-primary)' : '#FFFFFF',
                      color: accommodationFilter === 'ALL' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    All ({accommodations.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccommodationFilter('PRIVATE_ROOM')}
                    style={{
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${accommodationFilter === 'PRIVATE_ROOM' ? 'var(--color-primary)' : 'var(--border-color)'}`,
                      backgroundColor: accommodationFilter === 'PRIVATE_ROOM' ? 'var(--color-primary)' : '#FFFFFF',
                      color: accommodationFilter === 'PRIVATE_ROOM' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    Private Rooms (₹1,000)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccommodationFilter('HALL')}
                    style={{
                      padding: '0.35rem 0.75rem',
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: `1px solid ${accommodationFilter === 'HALL' ? 'var(--color-primary)' : 'var(--border-color)'}`,
                      backgroundColor: accommodationFilter === 'HALL' ? 'var(--color-primary)' : '#FFFFFF',
                      color: accommodationFilter === 'HALL' ? '#FFFFFF' : 'var(--text-muted)',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    Shared Hall Beds (₹300)
                  </button>
                </div>
              </div>

              {/* Direct Dropdown Option Field */}
              <div style={{ marginBottom: '1.25rem', backgroundColor: 'var(--bg-sandstone-light)', padding: '0.85rem 1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
                <label htmlFor="acc-type-select" style={{ display: 'block', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600, color: 'var(--color-primary)', marginBottom: '0.4rem' }}>
                  Quick Accommodation Selector
                </label>
                <select
                  id="acc-type-select"
                  value={selectedAccId}
                  onChange={(e) => handleSelectAccommodation(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.65rem 0.85rem',
                    fontSize: '0.9rem',
                    fontFamily: 'inherit',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-color)',
                    backgroundColor: '#FFFFFF',
                    color: 'var(--text-main)',
                    cursor: 'pointer'
                  }}
                >
                  {accommodations.map(acc => (
                    <option key={acc._id} value={acc._id}>
                      {acc.type === 'PRIVATE_ROOM' ? 'Private Room' : 'Shared Hall'} — {acc.name} (₹{acc.pricePerDay} / 12h)
                    </option>
                  ))}
                </select>
              </div>

              {/* Interactive Accommodation Selection Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                {displayedAccommodations.map(acc => {
                  const isSelected = selectedAccId === acc._id;
                  const isPrivateRoom = acc.type === 'PRIVATE_ROOM';

                  // Live availability status badge for this card
                  let availabilityStatus: { text: string; color: string; bg: string } = {
                    text: 'Checking status...',
                    color: 'var(--text-muted)',
                    bg: 'var(--bg-sandstone-light)'
                  };

                  if (liveAvailability) {
                    if (isPrivateRoom) {
                      const isAvail = liveAvailability.privateRooms.availableIds.includes(acc._id);
                      if (isAvail) {
                        availabilityStatus = { text: 'Available for Selected Slot', color: '#15803D', bg: '#F0FDF4' };
                      } else {
                        availabilityStatus = { text: 'Reserved for Selected Slot', color: '#B45309', bg: '#FFFBEB' };
                      }
                    } else {
                      const availCount = liveAvailability.hall.available;
                      if (availCount > 0) {
                        availabilityStatus = { text: `${availCount} of 5 Beds Available`, color: '#15803D', bg: '#F0FDF4' };
                      } else {
                        availabilityStatus = { text: 'Hall Fully Booked', color: '#B45309', bg: '#FFFBEB' };
                      }
                    }
                  }

                  return (
                    <div
                      key={acc._id}
                      onClick={() => handleSelectAccommodation(acc._id)}
                      style={{
                        padding: '1.25rem',
                        borderRadius: 'var(--radius-sm)',
                        border: isSelected ? '1px solid var(--color-primary)' : '1px solid var(--border-color)',
                        backgroundColor: isSelected ? 'var(--bg-sandstone-light)' : '#FFFFFF',
                        cursor: 'pointer',
                        transition: 'all 0.25s ease',
                        position: 'relative'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                        <div>
                          <h3 style={{ 
                            fontFamily: 'Cormorant Garamond, serif', 
                            fontSize: '1.2rem', 
                            fontWeight: 600, 
                            color: 'var(--color-primary)', 
                            margin: 0 
                          }}>
                            {acc.name}
                          </h3>
                          <span style={{
                            fontSize: '0.72rem',
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            fontWeight: 600,
                            color: 'var(--color-secondary)',
                            display: 'inline-block',
                            marginTop: '0.2rem'
                          }}>
                            {isPrivateRoom ? 'Private AC Suite' : 'Community Hall'}
                          </span>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <span style={{ fontFamily: 'Cinzel, Georgia, serif', fontWeight: 600, color: 'var(--color-primary)', fontSize: '1.15rem', display: 'block' }}>
                            ₹{acc.pricePerDay}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            per 12-hour slot
                          </span>
                        </div>
                      </div>

                      <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: '0.5rem 0 0.85rem', lineHeight: 1.5 }}>
                        {acc.description}
                      </p>

                      {/* Feature Tags */}
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                        <span style={{ fontSize: '0.72rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-main)', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-sm)' }}>
                          {isPrivateRoom ? 'Attached Western Bath' : 'Shared Bath & Toilets'}
                        </span>
                        <span style={{ fontSize: '0.72rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-main)', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-sm)' }}>
                          {isPrivateRoom ? 'Max 2 Adults + 2 Kids' : 'Up to 5 Individual Devotees'}
                        </span>
                        <span style={{ fontSize: '0.72rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', color: 'var(--text-main)', padding: '0.2rem 0.5rem', borderRadius: 'var(--radius-sm)' }}>
                          {isPrivateRoom ? 'Air Conditioned' : 'Ceiling Fans & Natural Air'}
                        </span>
                      </div>

                      {/* Footer with Select indicator and Live Availability */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-color)', paddingTop: '0.65rem' }}>
                        <span style={{
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          padding: '0.2rem 0.5rem',
                          borderRadius: 'var(--radius-sm)',
                          color: availabilityStatus.color,
                          backgroundColor: availabilityStatus.bg
                        }}>
                          {availabilityStatus.text}
                        </span>

                        <span style={{
                          fontSize: '0.78rem',
                          letterSpacing: '0.05em',
                          textTransform: 'uppercase',
                          fontWeight: 600,
                          color: isSelected ? 'var(--color-primary)' : 'var(--text-muted)'
                        }}>
                          {isSelected ? '✓ Selected' : 'Select'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 2. Date, Time & Live Availability Component */}
            <div style={{ marginBottom: '2.25rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.75rem' }}>
              <label style={{ display: 'block', fontSize: '1.05rem', fontFamily: 'Cormorant Garamond, serif', fontWeight: 600, color: 'var(--color-primary)', marginBottom: '1rem' }}>
                2. Select Stay Date &amp; Time (Asia/Kolkata)
              </label>

              <DateTimeAvailabilitySelector
                checkInDate={checkInDate}
                onCheckInDateChange={setCheckInDate}
                checkInTime={checkInTime}
                onCheckInTimeChange={setCheckInTime}
                durationHours={durationHours}
                onDurationHoursChange={setDurationHours}
                accommodationTypeFilter={activeAccommodation?.type}
                onAvailabilityChange={setLiveAvailability}
              />
            </div>

            {/* Hall Bed Selection (if Hall is active) */}
            {activeAccommodation?.type === 'HALL' && (
              <div style={{ marginBottom: '2.25rem', padding: '1.25rem', backgroundColor: 'var(--bg-sandstone-light)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600, color: 'var(--color-primary)', marginBottom: '0.5rem' }}>
                  Select Hall Bed(s) to Reserve ({selectedBedIds.length} of 5 selected)
                </label>
                <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
                  {hallBeds.map((bed, idx) => {
                    const isSelected = selectedBedIds.includes(bed.id);
                    return (
                      <button
                        key={bed.id || idx}
                        type="button"
                        disabled={!bed.available}
                        onClick={() => toggleBedSelection(bed.id)}
                        style={{
                          padding: '0.5rem 1rem',
                          borderRadius: 'var(--radius-sm)',
                          border: `1px solid ${!bed.available ? 'var(--border-color)' : isSelected ? 'var(--color-primary)' : 'var(--border-color)'}`,
                          backgroundColor: !bed.available ? '#E2E8F0' : isSelected ? 'var(--color-primary)' : '#FFFFFF',
                          color: !bed.available ? 'var(--text-muted)' : isSelected ? '#FFFFFF' : 'var(--text-main)',
                          fontWeight: 500,
                          fontSize: '0.85rem',
                          cursor: !bed.available ? 'not-allowed' : 'pointer',
                          transition: 'all 0.2s ease'
                        }}
                      >
                        Bed #{bed.bedNumber} {!bed.available ? '(Booked)' : isSelected ? '✓' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. Guest Information */}
            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1.75rem', marginBottom: '2rem' }}>
              <label style={{ display: 'block', fontSize: '1.05rem', fontFamily: 'Cormorant Garamond, serif', fontWeight: 600, color: 'var(--color-primary)', marginBottom: '1rem' }}>
                3. Devotee Details
              </label>

              {/* Anti-Bot Honeypot */}
              <div style={{ display: 'none', position: 'absolute', left: '-9999px', opacity: 0 }} aria-hidden="true">
                <label htmlFor="website_hp">Leave this field blank</label>
                <input
                  type="text"
                  id="website_hp"
                  name="website_hp"
                  value={honeypot}
                  onChange={e => setHoneypot(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.4rem' }}>
                  Full Name <span style={{ color: 'var(--color-secondary)' }}>*</span>
                </label>
                <input
                  type="text"
                  className="input-field"
                  required
                  placeholder="Primary guest / devotee name"
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.4rem' }}>
                  Mobile Number (For booking confirmation &amp; check-in) <span style={{ color: 'var(--color-secondary)' }}>*</span>
                </label>
                <input
                  type="tel"
                  className="input-field"
                  pattern="[0-9]{10}"
                  required
                  placeholder="10-digit Indian mobile number"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.4rem' }}>
                  Address / Native City <span style={{ color: 'var(--color-secondary)' }}>*</span>
                </label>
                <input
                  type="text"
                  className="input-field"
                  required
                  placeholder="City, State (e.g., Hyderabad, Telangana)"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.4rem' }}>
                    Adults {activeAccommodation?.type === 'PRIVATE_ROOM' ? '(Max 2 per room)' : ''}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={activeAccommodation?.type === 'PRIVATE_ROOM' ? 2 : 10}
                    className="input-field"
                    required
                    value={adults}
                    onChange={e => setAdults(parseInt(e.target.value, 10) || 1)}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', letterSpacing: '0.04em', textTransform: 'uppercase', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.4rem' }}>
                    Children (Under 15) {activeAccommodation?.type === 'PRIVATE_ROOM' ? '(Max 2)' : ''}
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={activeAccommodation?.type === 'PRIVATE_ROOM' ? 2 : 10}
                    className="input-field"
                    required
                    value={children}
                    onChange={e => setChildren(parseInt(e.target.value, 10) || 0)}
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSelectionUnavailable || !checkInDate || !checkInTime}
              className="btn btn-primary"
              style={{
                width: '100%',
                padding: '0.95rem',
                fontSize: '0.92rem',
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                opacity: isSelectionUnavailable || !checkInDate || !checkInTime ? 0.6 : 1,
                cursor: isSelectionUnavailable || !checkInDate || !checkInTime ? 'not-allowed' : 'pointer'
              }}
            >
              {isSelectionUnavailable ? 'Slot Unavailable &bull; Choose Another Time' : 'Review Stay &amp; Terms &rarr;'}
            </button>
          </form>
        )}

        {/* ==================================================== */}
        {/* STEP 2: REVIEW & PRICING */}
        {/* ==================================================== */}
        {step === 2 && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <span className="editorial-eyebrow" style={{ display: 'block', marginBottom: '0.25rem' }}>Verification</span>
                <h2 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '1.6rem', color: 'var(--color-primary)', margin: 0 }}>
                  Booking Summary &amp; Policies
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setStep(1);
                }}
                className="btn btn-secondary"
                style={{
                  padding: '0.45rem 0.9rem',
                  fontSize: '0.78rem',
                  letterSpacing: '0.05em',
                  textTransform: 'uppercase'
                }}
              >
                &larr; Edit Details
              </button>
            </div>

            {/* Summary Details */}
            <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)', marginBottom: '1.5rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', fontSize: '0.88rem' }}>
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', backgroundColor: '#FFFFFF', padding: '0.85rem 1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--color-secondary)', display: 'block', fontWeight: 600 }}>Selected Accommodation</span>
                    <span style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '1.15rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                      {activeAccommodation?.name} ({activeAccommodation?.type === 'PRIVATE_ROOM' ? 'Private AC Room' : 'Shared Hall Bed Booking'})
                    </span>
                    {activeAccommodation?.type === 'HALL' && selectedBedIds.length > 0 && (
                      <span style={{ marginLeft: '0.5rem', color: 'var(--color-secondary)', fontWeight: 600 }}>
                        [{selectedBedIds.length} Bed{selectedBedIds.length > 1 ? 's' : ''}]
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setStep(1);
                      setTimeout(() => {
                        const el = document.getElementById('accommodation-section');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }, 50);
                    }}
                    style={{
                      background: 'none',
                      border: '1px solid var(--border-color)',
                      color: 'var(--color-primary)',
                      fontWeight: 600,
                      fontSize: '0.75rem',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      padding: '0.4rem 0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      cursor: 'pointer'
                    }}
                  >
                    Change Unit
                  </button>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', textTransform: 'uppercase' }}>Duration</span>
                  <strong>{durationHours} Hours</strong> ({numberOfSlots} slot{numberOfSlots > 1 ? 's' : ''})
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', textTransform: 'uppercase' }}>Check-in</span>
                  <strong>{formatKolkataDate(checkInIso)}, {formatKolkataTime(checkInIso)}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', textTransform: 'uppercase' }}>Check-out</span>
                  <strong>{formatKolkataDate(checkOutIso)}, {formatKolkataTime(checkOutIso)}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', textTransform: 'uppercase' }}>Devotee</span>
                  <strong>{customerName}</strong> ({phone})
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', textTransform: 'uppercase' }}>Guests</span>
                  <strong>{adults} Adult{adults > 1 ? 's' : ''} {children > 0 ? `, ${children} Children` : ''}</strong>
                </div>
              </div>
            </div>

            {/* Price Breakdown */}
            <div style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', padding: '1.5rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.5rem' }}>
              <span className="editorial-eyebrow" style={{ display: 'block', marginBottom: '0.75rem' }}>Tariff Schedule</span>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.9rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>Room Rent ({numberOfSlots} &times; 12h slot{activeAccommodation?.type === 'HALL' ? ` &times; ${selectedBedIds.length} bed(s)` : ''}):</span>
                <span style={{ fontWeight: 500 }}>₹{pricing.baseAmount.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.9rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>GST (12% standard):</span>
                <span style={{ fontWeight: 500 }}>₹{pricing.gstAmount.toFixed(2)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color)', paddingTop: '0.85rem', marginTop: '0.5rem' }}>
                <span style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '1.25rem', color: 'var(--color-primary)' }}>Total Tariff</span>
                <span style={{ fontFamily: 'Cinzel, Georgia, serif', fontSize: '1.35rem', fontWeight: 600, color: 'var(--color-primary)' }}>₹{pricing.totalAmount.toFixed(2)}</span>
              </div>
            </div>

            {/* Policy Notice */}
            <div style={{ marginBottom: '1.5rem', padding: '1.25rem', backgroundColor: 'var(--bg-sandstone-light)', borderLeft: '3px solid var(--color-secondary)', borderRadius: 'var(--radius-sm)', fontSize: '0.86rem', color: 'var(--text-main)', lineHeight: 1.6 }}>
              <strong style={{ color: 'var(--color-primary)' }}>Sanctuary Guidelines &amp; No-Cancellation Policy:</strong> Accommodation is exclusively intended for devotees visiting Sri Venkateswara Swamy Temple. Due to limited inventory (2 suites and 5 hall beds), reservations are strictly non-cancellable and non-transferable once confirmed.
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '2rem', cursor: 'pointer', fontSize: '0.88rem', lineHeight: 1.5 }}>
              <input
                type="checkbox"
                checked={acceptedPolicy}
                onChange={e => setAcceptedPolicy(e.target.checked)}
                style={{ marginTop: '0.2rem', accentColor: 'var(--color-primary)' }}
              />
              <span>I confirm that all guest details are accurate and agree to the booking guidelines and strict no-cancellation policy.</span>
            </label>

            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setStep(1);
                }}
                className="btn btn-secondary"
                style={{ flex: '1 1 180px', padding: '0.9rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.82rem' }}
              >
                &larr; Edit Stay
              </button>
              <button
                type="button"
                onClick={handleCreateBooking}
                disabled={!acceptedPolicy || submitting}
                className="btn btn-primary"
                style={{ flex: '2 1 240px', padding: '0.9rem', opacity: !acceptedPolicy || submitting ? 0.6 : 1, textTransform: 'uppercase', letterSpacing: '0.08em', fontSize: '0.85rem' }}
              >
                {submitting ? 'Reserving...' : 'Proceed to PhonePe Payment &rarr;'}
              </button>
            </div>
          </div>
        )}

        {/* ==================================================== */}
        {/* STEP 3: PAYMENT GATEWAY */}
        {/* ==================================================== */}
        {step === 3 && (
          bookingResponse ? (
            <div>
              {/* Top Back & Edit Navigation */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', paddingBottom: '0.85rem', borderBottom: '1px solid var(--border-color)', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setStep(2);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--color-primary)',
                    fontWeight: 500,
                    fontSize: '0.82rem',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  &larr; Back to Review
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setStep(1);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontWeight: 500,
                    fontSize: '0.82rem',
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  Edit Details (Step 01)
                </button>
              </div>

              <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                <span className="editorial-eyebrow" style={{ display: 'block', marginBottom: '0.4rem' }}>Official Gateway</span>
                <h2 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '1.8rem', color: 'var(--color-primary)', margin: '0.2rem 0' }}>
                  Complete Payment via PhonePe
                </h2>
                <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                  Booking Identifier: <strong style={{ color: 'var(--text-main)', letterSpacing: '0.05em' }}>{bookingResponse.bookingId}</strong>
                </div>
                <div style={{ marginTop: '0.75rem', display: 'inline-block', backgroundColor: 'var(--bg-sandstone-light)', border: '1px solid var(--border-color)', padding: '0.35rem 0.85rem', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem', color: 'var(--color-primary)' }}>
                  {activeAccommodation?.name} &bull; {activeAccommodation?.type === 'HALL' && selectedBedIds.length > 0 ? `${selectedBedIds.length} Bed(s)` : 'Private Suite'}
                </div>
              </div>

              {/* Payment Section - Clear Room Rent + GST Breakdown */}
              {(() => {
                const payableBase = bookingResponse?.baseAmount ?? pricing.baseAmount;
                const payableGstRate = bookingResponse?.gstRate ?? pricing.gstRate ?? 12;
                const payableGst = bookingResponse?.gstAmount ?? (Math.round(((payableBase * payableGstRate) / 100) * 100) / 100);
                const payableTotal = bookingResponse?.totalAmount ?? (payableBase + payableGst);

                return (
                  <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1.75rem', borderRadius: 'var(--radius-sm)', marginBottom: '2rem', border: '1px solid var(--border-color)' }}>
                    <div style={{ textAlign: 'center', marginBottom: '1.5rem', paddingBottom: '1.25rem', borderBottom: '1px solid var(--border-color)' }}>
                      <span className="editorial-eyebrow" style={{ display: 'block', marginBottom: '0.25rem' }}>
                        Total Amount Payable
                      </span>
                      <div style={{ fontFamily: 'Cinzel, Georgia, serif', fontSize: '2.5rem', fontWeight: 600, color: 'var(--color-primary)', margin: '0.25rem 0' }}>
                        ₹{payableTotal.toFixed(2)}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        Inclusive of Room Rent and {payableGstRate}% standard GST
                      </div>
                    </div>

                    {/* Breakdown */}
                    <div style={{ backgroundColor: '#FFFFFF', borderRadius: 'var(--radius-sm)', padding: '1.25rem', border: '1px solid var(--border-color)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.88rem' }}>
                        <span style={{ color: 'var(--text-main)' }}>
                          Room Rent ({numberOfSlots} &times; 12h slot{activeAccommodation?.type === 'HALL' ? ` &times; ${selectedBedIds.length} bed(s)` : ''}):
                        </span>
                        <span style={{ fontWeight: 500 }}>₹{payableBase.toFixed(2)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.65rem', fontSize: '0.88rem' }}>
                        <span style={{ color: 'var(--text-main)' }}>
                          GST ({payableGstRate}%):
                        </span>
                        <span style={{ fontWeight: 500 }}>₹{payableGst.toFixed(2)}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem', marginTop: '0.5rem', fontSize: '1.05rem', fontWeight: 600 }}>
                        <span style={{ color: 'var(--color-primary)' }}>Total Tariff:</span>
                        <span style={{ fontFamily: 'Cinzel, Georgia, serif', color: 'var(--color-primary)' }}>₹{payableTotal.toFixed(2)}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <button
                  type="button"
                  onClick={handlePaymentSubmit}
                  disabled={submitting}
                  className="btn btn-primary"
                  style={{ width: '100%', padding: '1rem', fontSize: '0.95rem', letterSpacing: '0.06em', textTransform: 'uppercase', backgroundColor: '#5F259F', borderColor: '#5F259F' }}
                >
                  {submitting ? 'Connecting...' : 'Pay with PhonePe Secure Gateway'}
                </button>

                <button
                  type="button"
                  onClick={handleMockPayment}
                  disabled={submitting}
                  className="btn btn-secondary"
                  style={{ width: '100%', padding: '0.75rem', fontSize: '0.8rem', letterSpacing: '0.04em', textTransform: 'uppercase' }}
                >
                  Dev / Test Mode: Simulate Instant Confirmation
                </button>
              </div>

              {/* Bottom Edit & Back Options */}
              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1.5rem', marginTop: '2rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.85rem' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setStep(2);
                    }}
                    className="btn btn-secondary"
                    style={{
                      padding: '0.75rem 1rem',
                      fontSize: '0.82rem',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase'
                    }}
                  >
                    &larr; Back to Review
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setStep(1);
                    }}
                    className="btn btn-secondary"
                    style={{
                      padding: '0.75rem 1rem',
                      fontSize: '0.82rem',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase'
                    }}
                  >
                    Edit Stay Details
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '2.5rem 1rem' }}>
              <h3 style={{ fontFamily: 'Cormorant Garamond, serif', fontSize: '1.5rem', color: 'var(--color-primary)', marginBottom: '0.5rem' }}>No Active Booking Session</h3>
              <p style={{ color: 'var(--text-muted)', marginBottom: '1.5rem', fontSize: '0.92rem' }}>
                Please select your dates and devotee details first to proceed to payment.
              </p>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage(null);
                  setStep(1);
                }}
                className="btn btn-primary"
                style={{ padding: '0.75rem 1.5rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.82rem' }}
              >
                Go to Step 01: Stay &amp; Details
              </button>
            </div>
          )
        )}
      </div>
    </section>
  );
};

export default Booking;
