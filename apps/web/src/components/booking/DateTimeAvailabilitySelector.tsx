import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  getKolkataTodayString,
  getAvailableTimeSlots,
  toKolkataIsoString,
  formatKolkataDate,
  formatKolkataTime
} from '../../utils/dateTime';
import type { TimeSlot } from '../../utils/dateTime';
import { API_BASE } from '../../utils/api';
import type { AccommodationItem } from '../../data/accommodations';

export interface AvailabilityData {
  selectedCheckIn: string;
  selectedCheckOut: string;
  formattedCheckIn: string;
  formattedCheckOut: string;
  durationHours: number;
  privateRooms: {
    total: number;
    booked: number;
    available: number;
    availableIds: string[];
    isFull: boolean;
  };
  hall: {
    total: number;
    booked: number;
    available: number;
    availableBedIds: string[];
    isFull: boolean;
  };
  hasAvailability: boolean;
  allUnavailable: boolean;
  accommodations?: AccommodationItem[];
}

interface DateTimeAvailabilitySelectorProps {
  checkInDate: string;
  onCheckInDateChange: (date: string) => void;
  checkInTime: string;
  onCheckInTimeChange: (time: string) => void;
  durationHours: number;
  onDurationHoursChange: (hours: number) => void;
  accommodationTypeFilter?: 'PRIVATE_ROOM' | 'HALL' | 'ALL';
  onAvailabilityChange?: (availability: AvailabilityData | null) => void;
  onAvailabilityStateChange?: (state: { loading: boolean; error: string | null }) => void;
}

export const DateTimeAvailabilitySelector: React.FC<DateTimeAvailabilitySelectorProps> = ({
  checkInDate,
  onCheckInDateChange,
  checkInTime,
  onCheckInTimeChange,
  durationHours,
  onDurationHoursChange,
  accommodationTypeFilter = 'ALL',
  onAvailabilityChange,
  onAvailabilityStateChange
}) => {
  const todayKolkata = useMemo(() => getKolkataTodayString(), []);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [availability, setAvailability] = useState<AvailabilityData | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  // 1. Dynamic Available Time Slots calculation in Asia/Kolkata
  const availableSlots: TimeSlot[] = useMemo(() => {
    if (!checkInDate) return [];
    return getAvailableTimeSlots(checkInDate);
  }, [checkInDate]);

  // Ensure selected time remains valid for selected date
  const effectiveCheckInTime = useMemo(() => {
    if (!checkInDate || !checkInTime) return '';
    return availableSlots.some(s => s.time === checkInTime) ? checkInTime : '';
  }, [checkInDate, checkInTime, availableSlots]);

  useEffect(() => {
    if (checkInDate && checkInTime && !effectiveCheckInTime) {
      onCheckInTimeChange('');
    }
  }, [checkInDate, checkInTime, effectiveCheckInTime, onCheckInTimeChange]);

  // 2. Computed Check-In and Check-Out ISO Dates in Asia/Kolkata
  const computedIso = useMemo(() => {
    if (!checkInDate || !effectiveCheckInTime) return null;
    const checkInIso = toKolkataIsoString(checkInDate, effectiveCheckInTime);
    const inDate = new Date(checkInIso);
    if (isNaN(inDate.getTime())) return null;

    const outDate = new Date(inDate.getTime() + durationHours * 60 * 60 * 1000);
    const checkOutIso = outDate.toISOString();

    return {
      checkInIso,
      checkOutIso,
      inDate,
      outDate
    };
  }, [checkInDate, effectiveCheckInTime, durationHours]);

  const checkInIso = computedIso?.checkInIso || '';
  const checkOutIso = computedIso?.checkOutIso || '';

  // 3. Live Availability Fetch whenever Date, Time, or Duration changes
  useEffect(() => {
    if (!checkInIso || !checkOutIso) {
      const clearTimer = window.setTimeout(() => {
        setAvailability(null);
        setAvailabilityError(null);
        setLoadingAvailability(false);
        onAvailabilityChange?.(null);
        onAvailabilityStateChange?.({ loading: false, error: null });
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }

    let isMounted = true;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);

    const fetchAvailability = async () => {
      if (!isMounted) return;
      setLoadingAvailability(true);
      setAvailabilityError(null);
      onAvailabilityStateChange?.({ loading: true, error: null });

      try {
        const query = `checkIn=${encodeURIComponent(checkInIso)}&checkOut=${encodeURIComponent(checkOutIso)}`;
        const res = await fetch(`${API_BASE}/bookings/availability?${query}`, {
          signal: controller.signal
        });
        const data = await res.json();

        if (!isMounted) return;

        if (res.ok && data.success && data.summary) {
          const combined: AvailabilityData = {
            ...data.summary,
            accommodations: Array.isArray(data.accommodations)
              ? data.accommodations
              : Array.isArray(data.data)
              ? data.data
              : undefined
          };
          setAvailability(combined);
          setAvailabilityError(null);
          onAvailabilityChange?.(combined);
          onAvailabilityStateChange?.({ loading: false, error: null });
        } else {
          const msg = data?.message || 'Unable to verify availability for this stay window.';
          setAvailability(null);
          setAvailabilityError(msg);
          onAvailabilityChange?.(null);
          onAvailabilityStateChange?.({ loading: false, error: msg });
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const msg = isAbort
          ? 'Availability check timed out. Please retry.'
          : 'Unable to reach booking server to check live availability. Please retry.';
        setAvailability(null);
        setAvailabilityError(msg);
        onAvailabilityChange?.(null);
        onAvailabilityStateChange?.({ loading: false, error: msg });
      } finally {
        window.clearTimeout(timeoutId);
        if (isMounted) setLoadingAvailability(false);
      }
    };

    const timer = window.setTimeout(fetchAvailability, 120);
    return () => {
      isMounted = false;
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(timeoutId);
    };
  }, [checkInIso, checkOutIso, retryCounter, onAvailabilityChange, onAvailabilityStateChange]);

  const handleRetry = useCallback(() => {
    setRetryCounter(c => c + 1);
  }, []);

  const isToday = checkInDate === todayKolkata;

  const isSelectedUnavailable = useMemo(() => {
    if (!availability) return false;
    if (accommodationTypeFilter === 'PRIVATE_ROOM') {
      return availability.privateRooms.isFull;
    }
    if (accommodationTypeFilter === 'HALL') {
      return availability.hall.isFull;
    }
    return availability.allUnavailable;
  }, [availability, accommodationTypeFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Date, Time & Duration Selection Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '1.25rem',
          alignItems: 'flex-start'
        }}
      >
        {/* 1. Date Picker (Blocks past dates dynamically) */}
        <div>
          <label
            htmlFor="stay-checkin-date"
            style={{
              display: 'block',
              fontSize: '0.8rem',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              fontWeight: 500,
              color: 'var(--text-main)',
              marginBottom: '0.45rem'
            }}
          >
            Check-in Date <span style={{ color: 'var(--status-rejected)' }}>*</span>
          </label>
          <input
            id="stay-checkin-date"
            type="date"
            min={todayKolkata}
            value={checkInDate}
            onChange={(e) => onCheckInDateChange(e.target.value)}
            className="input-field"
            required
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              fontSize: '0.92rem'
            }}
          />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.35rem' }}>
            {isToday ? 'Today (Asia/Kolkata)' : checkInDate ? formatKolkataDate(checkInDate) : 'Select today or future date'}
          </span>
        </div>

        {/* 2. Time Slot Dropdown (Starts 12:00 AM, filters past times for today) */}
        <div>
          <label
            htmlFor="stay-arrival-time"
            style={{
              display: 'block',
              fontSize: '0.8rem',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              fontWeight: 500,
              color: 'var(--text-main)',
              marginBottom: '0.45rem'
            }}
          >
            Arrival Time (IST) <span style={{ color: 'var(--status-rejected)' }}>*</span>
          </label>
          <select
            id="stay-arrival-time"
            value={effectiveCheckInTime}
            onChange={(e) => onCheckInTimeChange(e.target.value)}
            disabled={!checkInDate || availableSlots.length === 0}
            className="input-field"
            required
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              fontSize: '0.92rem',
              backgroundColor: !checkInDate || availableSlots.length === 0 ? 'var(--bg-sandstone-light)' : '#FFFFFF'
            }}
          >
            <option value="">
              {!checkInDate
                ? 'Select date first'
                : availableSlots.length === 0
                ? 'No future slots remaining today'
                : 'Select arrival time'}
            </option>
            {availableSlots.map((slot) => (
              <option key={slot.time} value={slot.time}>
                {slot.label}
              </option>
            ))}
          </select>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.35rem' }}>
            {isToday
              ? 'Showing upcoming Asia/Kolkata slots for today'
              : 'All 30-min arrival slots (12:00 AM – 11:30 PM IST)'}
          </span>
        </div>

        {/* 3. Duration Selector (12-hour intervals) */}
        <div>
          <label
            htmlFor="stay-duration"
            style={{
              display: 'block',
              fontSize: '0.8rem',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              fontWeight: 500,
              color: 'var(--text-main)',
              marginBottom: '0.45rem'
            }}
          >
            Stay Duration <span style={{ color: 'var(--status-rejected)' }}>*</span>
          </label>
          <select
            id="stay-duration"
            value={durationHours}
            onChange={(e) => onDurationHoursChange(parseInt(e.target.value, 10))}
            className="input-field"
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              fontSize: '0.92rem'
            }}
          >
            <option value={12}>12 Hours (Half Day Darshan)</option>
            <option value={24}>24 Hours (1 Full Day)</option>
            <option value={36}>36 Hours (1.5 Days)</option>
            <option value={48}>48 Hours (2 Full Days)</option>
            <option value={72}>72 Hours (3 Full Days)</option>
          </select>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.35rem' }}>
            Billed in 12-hour darshan intervals
          </span>
        </div>
      </div>

      {/* Calculated Check-Out Summary */}
      {computedIso && (
        <div
          style={{
            backgroundColor: 'var(--bg-sandstone-light)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-sm)',
            padding: '0.75rem 1.25rem',
            fontSize: '0.84rem',
            color: 'var(--text-main)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem'
          }}
        >
          <div>
            <strong>Check-in:</strong> {formatKolkataDate(computedIso.inDate)}, {formatKolkataTime(computedIso.inDate)} IST
          </div>
          <div>
            <strong>Check-out:</strong> {formatKolkataDate(computedIso.outDate)}, {formatKolkataTime(computedIso.outDate)} IST ({durationHours}h)
          </div>
        </div>
      )}

      {/* Availability Loading State */}
      {loadingAvailability && (
        <div
          role="status"
          aria-live="polite"
          style={{
            textAlign: 'center',
            padding: '1rem',
            backgroundColor: 'var(--bg-sandstone-light)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--color-primary)',
            fontSize: '0.86rem'
          }}
        >
          Checking live room and hall bed availability in Asia/Kolkata...
        </div>
      )}

      {/* Live Availability Display Card */}
      {availability && !loadingAvailability && !availabilityError && (
        <div
          role="status"
          aria-live="polite"
          style={{
            backgroundColor: isSelectedUnavailable ? '#FFF8F7' : 'var(--bg-sandstone-light)',
            border: `1px solid ${isSelectedUnavailable ? 'rgba(140, 59, 55, 0.3)' : 'var(--border-color)'}`,
            borderRadius: 'var(--radius-sm)',
            padding: '1.25rem 1.5rem'
          }}
        >
          <div style={{ marginBottom: '0.85rem' }}>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>
              <strong>Selected Check-in:</strong> {availability.formattedCheckIn} IST
            </div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              <strong>Selected Check-out:</strong> {availability.formattedCheckOut} IST ({availability.durationHours} Hours)
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '1rem',
              marginTop: '1rem',
              borderTop: '1px solid var(--border-color)',
              paddingTop: '1rem'
            }}
          >
            {/* Private Rooms Inventory */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.85rem 1rem',
                borderLeft: `3px solid ${availability.privateRooms.available > 0 ? 'var(--status-confirmed)' : 'var(--status-rejected)'}`
              }}
            >
              <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--color-primary)', marginBottom: '0.35rem' }}>
                Private Suites (Room 1 &amp; Room 2)
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                <div>Total: {availability.privateRooms.total} suites</div>
                <div>Reserved for stay: {availability.privateRooms.booked}</div>
                <div style={{ fontWeight: 600, color: availability.privateRooms.available > 0 ? 'var(--status-confirmed)' : 'var(--status-rejected)' }}>
                  {availability.privateRooms.available > 0
                    ? `Available (${availability.privateRooms.available} of ${availability.privateRooms.total})`
                    : 'Unavailable for selected stay'}
                </div>
              </div>
            </div>

            {/* Hall Beds Inventory */}
            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.85rem 1rem',
                borderLeft: `3px solid ${availability.hall.available > 0 ? 'var(--status-confirmed)' : 'var(--status-rejected)'}`
              }}
            >
              <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--color-primary)', marginBottom: '0.35rem' }}>
                Devotee Hall (Individual Beds)
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-main)', lineHeight: 1.5 }}>
                <div>Total: {availability.hall.total} beds</div>
                <div>Reserved for stay: {availability.hall.booked}</div>
                <div style={{ fontWeight: 600, color: availability.hall.available > 0 ? 'var(--status-confirmed)' : 'var(--status-rejected)' }}>
                  {availability.hall.available > 0
                    ? `Available (${availability.hall.available} of ${availability.hall.total} beds)`
                    : 'Hall full for selected stay'}
                </div>
              </div>
            </div>
          </div>

          {isSelectedUnavailable && (
            <div
              style={{
                marginTop: '1.25rem',
                padding: '0.85rem 1.15rem',
                backgroundColor: '#FFF5F5',
                border: '1px solid rgba(140, 59, 55, 0.4)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--status-rejected)',
                fontWeight: 500,
                fontSize: '0.88rem',
                textAlign: 'center'
              }}
            >
              Selected accommodation category is unavailable for this stay window. Please select another time or category.
            </div>
          )}
        </div>
      )}

      {/* Error State with explicit Retry */}
      {availabilityError && !loadingAvailability && (
        <div
          role="alert"
          style={{
            padding: '0.9rem 1.15rem',
            backgroundColor: '#FFF5F5',
            border: '1px solid rgba(140, 59, 55, 0.35)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--status-rejected)',
            fontSize: '0.86rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap'
          }}
        >
          <span>{availabilityError}</span>
          <button
            type="button"
            onClick={handleRetry}
            className="btn btn-secondary"
            style={{ padding: '0.4rem 0.9rem', fontSize: '0.78rem' }}
          >
            Retry Check
          </button>
        </div>
      )}
    </div>
  );
};
