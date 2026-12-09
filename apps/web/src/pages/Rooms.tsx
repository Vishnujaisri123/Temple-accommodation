import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DEFAULT_ACCOMMODATIONS } from '../data/accommodations';
import type { AccommodationItem } from '../data/accommodations';
import { API_BASE } from '../utils/api';
import {
  DateTimeAvailabilitySelector
} from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import {
  parseFiltersFromSearchParams,
  saveNonPersonalFilters,
  buildFilterQueryString,
  getCanonicalAccommodationSlug,
  getCanonicalBookingPath
} from '../utils/bookingFilters';
import type { AccommodationPreference, BookingSearchFilters } from '../utils/bookingFilters';

const Rooms: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilters = useMemo(() => parseFiltersFromSearchParams(searchParams), [searchParams]);

  const [accommodations, setAccommodations] = useState<AccommodationItem[]>(DEFAULT_ACCOMMODATIONS);
  const [checkInDate, setCheckInDate] = useState<string>(initialFilters.checkInDate);
  const [checkInTime, setCheckInTime] = useState<string>(initialFilters.checkInTime);
  const [durationHours, setDurationHours] = useState<number>(initialFilters.durationHours);
  const [accommodationFilter, setAccommodationFilter] = useState<AccommodationPreference>(initialFilters.accommodationType);

  const [liveAvailability, setLiveAvailability] = useState<AvailabilityData | null>(null);
  const [availabilityState, setAvailabilityState] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null
  });

  const activeFilters: BookingSearchFilters = useMemo(
    () => ({
      checkInDate,
      checkInTime,
      durationHours,
      accommodationType: accommodationFilter
    }),
    [checkInDate, checkInTime, durationHours, accommodationFilter]
  );

  // Preserve non-personal filters in sessionStorage AND query params across reload & back navigation
  useEffect(() => {
    saveNonPersonalFilters(activeFilters);
    const nextQs = buildFilterQueryString(activeFilters);
    const currentQs = searchParams.toString() ? `?${searchParams.toString()}` : '';
    if (nextQs !== currentQs) {
      setSearchParams(new URLSearchParams(nextQs.replace(/^\?/, '')), { replace: true });
    }
  }, [activeFilters, searchParams, setSearchParams]);

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);

    fetch(`${API_BASE}/accommodations`, { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (data.success && Array.isArray(data.data) && data.data.length > 0) {
          setAccommodations(data.data);
        }
      })
      .catch(() => {
        // Keep baseline accommodations seamlessly rendered
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
      });

    return () => {
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, []);

  const displayedAccommodations = useMemo(() => {
    if (accommodationFilter === 'ALL') return accommodations;
    return accommodations.filter(a => a.type === accommodationFilter);
  }, [accommodations, accommodationFilter]);

  const hasSelectedStayWindow = Boolean(checkInDate && checkInTime);

  const getUnitStatus = (acc: AccommodationItem) => {
    if (!hasSelectedStayWindow) {
      return {
        state: 'PROMPT' as const,
        label: 'Select Check-in Date & Time Above',
        color: 'var(--text-muted)',
        bg: 'var(--bg-sandstone-light)',
        border: 'var(--border-color)',
        beds: acc.beds || DEFAULT_ACCOMMODATIONS[2].beds || []
      };
    }

    if (availabilityState.loading) {
      return {
        state: 'LOADING' as const,
        label: 'Checking availability...',
        color: 'var(--color-primary)',
        bg: 'var(--bg-sandstone-light)',
        border: 'var(--border-color)',
        beds: acc.beds || []
      };
    }

    if (availabilityState.error) {
      return {
        state: 'ERROR' as const,
        label: 'Availability Check Failed — Retry Above',
        color: 'var(--status-rejected)',
        bg: '#FFF5F5',
        border: 'rgba(140, 59, 55, 0.35)',
        beds: []
      };
    }

    if (liveAvailability) {
      const matchedUnit = liveAvailability.accommodations?.find(
        item =>
          item._id === acc._id ||
          getCanonicalAccommodationSlug(item) === getCanonicalAccommodationSlug(acc)
      );

      if (acc.type === 'PRIVATE_ROOM') {
        const isAvailable = matchedUnit
          ? matchedUnit.available !== false
          : liveAvailability.privateRooms.availableIds.includes(acc._id);
        return isAvailable
          ? {
              state: 'AVAILABLE' as const,
              label: `Available for Selected Stay (${durationHours}h IST)`,
              color: 'var(--status-confirmed)',
              bg: '#F0FDF4',
              border: 'rgba(74, 107, 82, 0.35)',
              beds: []
            }
          : {
              state: 'UNAVAILABLE' as const,
              label: 'Unavailable for Selected Dates',
              color: 'var(--status-rejected)',
              bg: '#FFF5F5',
              border: 'rgba(140, 59, 55, 0.35)',
              beds: []
            };
      }

      // Community Hall: account for each individually bookable bed
      const beds =
        matchedUnit?.beds && matchedUnit.beds.length > 0
          ? matchedUnit.beds
          : (DEFAULT_ACCOMMODATIONS[2].beds || []).map((b, idx) => ({
              ...b,
              available: idx < liveAvailability.hall.available
            }));

      const freeCount = beds.filter(b => b.available).length;
      return freeCount > 0
        ? {
            state: 'AVAILABLE' as const,
            label: `Available — ${freeCount} of ${beds.length} Beds Open`,
            color: 'var(--status-confirmed)',
            bg: '#F0FDF4',
            border: 'rgba(74, 107, 82, 0.35)',
            beds
          }
        : {
            state: 'UNAVAILABLE' as const,
            label: 'Unavailable — All 5 Hall Beds Booked',
            color: 'var(--status-rejected)',
            bg: '#FFF5F5',
            border: 'rgba(140, 59, 55, 0.35)',
            beds
          };
    }

    return {
      state: 'PROMPT' as const,
      label: 'Select Check-in Date & Time Above',
      color: 'var(--text-muted)',
      bg: 'var(--bg-sandstone-light)',
      border: 'var(--border-color)',
      beds: acc.beds || []
    };
  };

  return (
    <section className="animate-fade-in" style={{ padding: '4.5rem 1.5rem 6rem 1.5rem', maxWidth: '1240px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '3.5rem' }}>
        <span className="editorial-eyebrow">The Residences</span>
        <h1 style={{ fontSize: 'clamp(2.2rem, 4vw, 3.2rem)', color: 'var(--color-primary)', margin: '0.4rem 0 1rem 0', fontWeight: 500 }}>
          Vadapalli Rooms &amp; Sanctuary Accommodations
        </h1>
        <div className="luxury-divider"><span>❖</span></div>
        <p style={{ fontSize: '1.05rem', color: 'var(--text-muted)', maxWidth: '680px', margin: '0 auto', lineHeight: 1.75, fontWeight: 300 }}>
          Authentic Vadapalli accommodation located 200 meters from Sri Venkateswara Swamy Temple. Compare verified Room 1, Room 2, and Devotee Community Hall availability for your exact 12-hour darshan stay in Asia/Kolkata time.
        </p>
      </div>

      {/* Availability & Stay Filter Panel (Preserved on reload & Back nav) */}
      <div
        className="card"
        style={{
          padding: '2rem',
          marginBottom: '3.25rem',
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border-color)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
          <div>
            <span className="editorial-eyebrow">Live Stay Filter</span>
            <h2 style={{ fontSize: '1.35rem', color: 'var(--color-primary)', margin: '0.25rem 0 0 0', fontWeight: 500 }}>
              Check Stay Availability (Asia/Kolkata)
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {(
              [
                { key: 'ALL', label: 'All Units (3)' },
                { key: 'PRIVATE_ROOM', label: 'Private Rooms (₹1,000)' },
                { key: 'HALL', label: 'Community Hall (₹300/bed)' }
              ] as const
            ).map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setAccommodationFilter(tab.key)}
                className={accommodationFilter === tab.key ? 'btn btn-primary' : 'btn btn-secondary'}
                style={{ padding: '0.42rem 0.9rem', fontSize: '0.74rem' }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <DateTimeAvailabilitySelector
          checkInDate={checkInDate}
          onCheckInDateChange={setCheckInDate}
          checkInTime={checkInTime}
          onCheckInTimeChange={setCheckInTime}
          durationHours={durationHours}
          onDurationHoursChange={setDurationHours}
          accommodationTypeFilter={accommodationFilter}
          onAvailabilityChange={setLiveAvailability}
          onAvailabilityStateChange={setAvailabilityState}
        />
      </div>

      {/* Accommodation Result Cards */}
      <div className="grid-auto-fit">
        {displayedAccommodations.map((acc) => {
          const isHall = acc.type === 'HALL';
          const canonicalSlug = getCanonicalAccommodationSlug(acc);
          const bookingHref = getCanonicalBookingPath(acc, activeFilters);
          const unitStatus = getUnitStatus(acc);
          const photoSrc = acc.images?.[0] || (canonicalSlug === 'room-2' ? '/venkateshwara_bg.png' : '/hero-bg.jpg');

          return (
            <article
              key={acc._id}
              className={`card ${isHall ? 'card-gold-accent' : 'card-primary-accent'}`}
              style={{ display: 'flex', flexDirection: 'column' }}
            >
              <img
                src={photoSrc}
                alt={`${acc.name} — Vadapalli temple accommodation 200m from Sri Venkateswara Swamy Temple`}
                loading="lazy"
                style={{
                  width: '100%',
                  height: '200px',
                  objectFit: 'cover',
                  borderBottom: '1px solid var(--border-color)'
                }}
              />

              <div style={{ padding: '2rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.85rem', gap: '0.75rem' }}>
                  <div>
                    <span style={{ fontSize: '0.72rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: isHall ? 'var(--color-secondary)' : 'var(--color-olive)', fontWeight: 500 }}>
                      {isHall ? 'Community Lodging' : 'Private Suite'}
                    </span>
                    <h2 style={{ margin: '0.2rem 0 0 0', fontSize: '1.5rem', color: 'var(--color-primary)', fontWeight: 500 }}>
                      {acc.name}
                    </h2>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-primary)', fontFamily: 'var(--font-serif)' }}>
                      ₹{acc.pricePerDay}
                    </span>
                    <small style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block', letterSpacing: '0.04em' }}>
                      {isHall ? 'per bed / 12h' : '/ 12 hours'}
                    </small>
                  </div>
                </div>

                {/* Result Availability Status Banner */}
                <div
                  role="status"
                  style={{
                    marginBottom: '1rem',
                    padding: '0.55rem 0.85rem',
                    backgroundColor: unitStatus.bg,
                    border: `1px solid ${unitStatus.border}`,
                    borderRadius: 'var(--radius-sm)',
                    color: unitStatus.color,
                    fontSize: '0.8rem',
                    fontWeight: 600
                  }}
                >
                  {unitStatus.label}
                </div>

                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', lineHeight: 1.65, marginBottom: '1.25rem', flex: 1 }}>
                  {acc.description}
                </p>

                {/* Individual Hall Beds Breakdown */}
                {isHall && unitStatus.beds.length > 0 && (
                  <div style={{ marginBottom: '1.25rem' }}>
                    <div style={{ fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginBottom: '0.45rem', fontWeight: 600 }}>
                      Individual Bed Availability
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {unitStatus.beds.map(bed => (
                        <span
                          key={bed._id}
                          style={{
                            fontSize: '0.74rem',
                            padding: '0.22rem 0.55rem',
                            borderRadius: 'var(--radius-sm)',
                            border: `1px solid ${bed.available ? 'rgba(74, 107, 82, 0.35)' : 'rgba(140, 59, 55, 0.35)'}`,
                            backgroundColor: bed.available ? '#F0FDF4' : '#FFF5F5',
                            color: bed.available ? 'var(--status-confirmed)' : 'var(--status-rejected)',
                            fontWeight: 600
                          }}
                        >
                          Bed #{bed.bedNumber}: {hasSelectedStayWindow && liveAvailability ? (bed.available ? 'Open' : 'Booked') : '₹300'}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.5rem', fontSize: '0.84rem', lineHeight: 1.6 }}>
                  {!isHall ? (
                    <>
                      <div style={{ margin: '0.25rem 0' }}><strong>Capacity:</strong> Max {acc.capacity.adults} Adults &amp; up to {acc.capacity.children} children (&lt;15)</div>
                      <div style={{ margin: '0.25rem 0' }}><strong>Bathroom:</strong> Attached private {acc.bathroomType.toLowerCase()} bathroom with geyser</div>
                      <div style={{ margin: '0.25rem 0' }}><strong>Amenities:</strong> Power backup, ceiling fan, purified RO water</div>
                    </>
                  ) : (
                    <>
                      <div style={{ margin: '0.25rem 0' }}><strong>Beds:</strong> 5 Individual single cots (Bed #1 to Bed #5)</div>
                      <div style={{ margin: '0.25rem 0' }}><strong>Bathroom:</strong> Clean shared bathroom facility</div>
                      <div style={{ margin: '0.25rem 0' }}><strong>Amenities:</strong> Personal charging points, ceiling fans, RO water</div>
                    </>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <Link
                    to={bookingHref}
                    className={`btn ${isHall ? 'btn-gold' : 'btn-primary'}`}
                    style={{
                      width: '100%',
                      opacity: unitStatus.state === 'UNAVAILABLE' ? 0.6 : 1
                    }}
                  >
                    {unitStatus.state === 'UNAVAILABLE'
                      ? `Check Other Slots for ${acc.name}`
                      : isHall
                      ? 'Select Hall Beds & Reserve'
                      : `Reserve ${acc.name}`}
                  </Link>
                  <Link
                    to={`/rooms/${canonicalSlug}`}
                    style={{
                      textAlign: 'center',
                      fontSize: '0.78rem',
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: 'var(--color-primary)',
                      padding: '0.3rem'
                    }}
                  >
                    View Unit Details →
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Verified Inventory Notice */}
      <div style={{ marginTop: '3.5rem', padding: '1.5rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
        <strong>Authentic Property Capacity:</strong> Venkata Durga Rooms (VDR) offers exactly 2 private suites (Room 1 and Room 2 at ₹1,000/12h) and 1 community hall with 5 individually bookable beds (₹300/bed/12h), 200 meters from Sri Venkateswara Swamy Temple.
      </div>
    </section>
  );
};

export default Rooms;
