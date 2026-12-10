import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_ACCOMMODATIONS,
  getUnitPhotoSet,
  mergeLiveAccommodations,
  resolveUnitSlug,
  sortAccommodationsCanonical,
  type AccommodationItem
} from '../data/accommodations';
import { API_BASE } from '../utils/api';
import { DateTimeAvailabilitySelector } from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import {
  TimedAccommodationCards,
  type UnitAvailabilityStatus
} from '../components/rooms/TimedAccommodationCards';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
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
  const [accommodationFilter, setAccommodationFilter] = useState<AccommodationPreference>(
    initialFilters.accommodationType
  );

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

  // Preserve non-personal filters in sessionStorage AND query params across reload & Back nav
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
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.data) && data.data.length > 0) {
          setAccommodations(mergeLiveAccommodations(data.data as AccommodationItem[]));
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
    const sorted = sortAccommodationsCanonical(accommodations);
    if (accommodationFilter === 'ALL') return sorted;
    return sorted.filter((a) => a.type === accommodationFilter);
  }, [accommodations, accommodationFilter]);

  const hasSelectedStayWindow = Boolean(checkInDate && checkInTime);

  const getUnitStatus = (acc: AccommodationItem): UnitAvailabilityStatus => {
    const defaultHallBeds =
      DEFAULT_ACCOMMODATIONS.find((a) => a.type === 'HALL')?.beds || [];

    if (!hasSelectedStayWindow) {
      return {
        state: 'PROMPT',
        label: 'Select Check-in Date & Time Above',
        color: 'var(--text-muted)',
        bg: 'var(--bg-sandstone-light)',
        border: 'var(--border-color)',
        beds: acc.beds || defaultHallBeds
      };
    }

    if (availabilityState.loading) {
      return {
        state: 'LOADING',
        label: 'Checking availability...',
        color: 'var(--color-primary)',
        bg: 'var(--bg-sandstone-light)',
        border: 'var(--border-color)',
        beds: acc.beds || []
      };
    }

    if (availabilityState.error) {
      return {
        state: 'ERROR',
        label: 'Availability Check Failed — Retry Above',
        color: 'var(--status-rejected)',
        bg: '#FFF5F5',
        border: 'rgba(140, 59, 55, 0.35)',
        beds: []
      };
    }

    if (liveAvailability) {
      const matchedUnit = liveAvailability.accommodations?.find(
        (item) =>
          item._id === acc._id ||
          getCanonicalAccommodationSlug(item) === getCanonicalAccommodationSlug(acc)
      );

      if (acc.type === 'PRIVATE_ROOM') {
        const isAvailable = matchedUnit
          ? matchedUnit.available !== false
          : Array.isArray(liveAvailability.privateRooms?.availableIds)
            ? liveAvailability.privateRooms.availableIds.includes(acc._id)
            : true;
        return isAvailable
          ? {
              state: 'AVAILABLE',
              label: `Available for Selected Stay (${durationHours}h IST)`,
              color: 'var(--status-confirmed)',
              bg: '#F0FDF4',
              border: 'rgba(74, 107, 82, 0.35)',
              beds: []
            }
          : {
              state: 'UNAVAILABLE',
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
          : defaultHallBeds.map((b, idx) => ({
              ...b,
              available: idx < liveAvailability.hall.available
            }));

      const freeCount = beds.filter((b) => b.available).length;
      return freeCount > 0
        ? {
            state: 'AVAILABLE',
            label: `Available — ${freeCount} of ${beds.length} Beds Open`,
            color: 'var(--status-confirmed)',
            bg: '#F0FDF4',
            border: 'rgba(74, 107, 82, 0.35)',
            beds
          }
        : {
            state: 'UNAVAILABLE',
            label: 'Unavailable — All 5 Hall Beds Booked',
            color: 'var(--status-rejected)',
            bg: '#FFF5F5',
            border: 'rgba(140, 59, 55, 0.35)',
            beds
          };
    }

    return {
      state: 'PROMPT',
      label: 'Select Check-in Date & Time Above',
      color: 'var(--text-muted)',
      bg: 'var(--bg-sandstone-light)',
      border: 'var(--border-color)',
      beds: acc.beds || []
    };
  };

  return (
    <section
      className="animate-fade-in"
      style={{ padding: '4.5rem 1.5rem 6rem 1.5rem', maxWidth: '1240px', margin: '0 auto' }}
    >
      <div style={{ textAlign: 'center', marginBottom: '3.5rem' }}>
        <span className="editorial-eyebrow">The Residences</span>
        <h1
          style={{
            fontSize: 'clamp(2.2rem, 4vw, 3.2rem)',
            color: 'var(--color-primary)',
            margin: '0.4rem 0 1rem 0',
            fontWeight: 500
          }}
        >
          Vadapalli Rooms &amp; Sanctuary Accommodations
        </h1>
        <div className="luxury-divider">
          <span>❖</span>
        </div>
        <p
          style={{
            fontSize: '1.05rem',
            color: 'var(--text-muted)',
            maxWidth: '700px',
            margin: '0 auto',
            lineHeight: 1.75,
            fontWeight: 300
          }}
        >
          Authentic Vadapalli accommodation 200 meters from Sri Venkateswara Swamy Temple. Compare live availability for Room 1, Room 2, Room 3 (Mini), and the 5-Bed Devotee Community Hall in Asia/Kolkata time.
        </p>
      </div>

      {/* Availability & Stay Filter Panel (Preserved on reload & Back nav) */}
      <div
        className="card"
        style={{
          padding: 'clamp(1rem, 3.2vw, 2rem)',
          marginBottom: '3.25rem',
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border-color)'
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            marginBottom: '1.25rem'
          }}
        >
          <div>
            <span className="editorial-eyebrow">Live Stay Filter</span>
            <h2
              style={{
                fontSize: '1.35rem',
                color: 'var(--color-primary)',
                margin: '0.25rem 0 0 0',
                fontWeight: 500
              }}
            >
              Check Stay Availability (Asia/Kolkata)
            </h2>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            {(
              [
                { key: 'ALL', label: `All Units (${accommodations.length})` },
                { key: 'PRIVATE_ROOM', label: 'Private Rooms (₹700–₹1,000)' },
                { key: 'HALL', label: 'Community Hall (₹300/bed)' }
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setAccommodationFilter(tab.key)}
                className={
                  accommodationFilter === tab.key ? 'btn btn-primary' : 'btn btn-secondary'
                }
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

      {/* Full-Section Room Photo Reveal Showcase */}
      <TimedAccommodationCards
        accommodations={displayedAccommodations}
        activeFilters={activeFilters}
        getUnitStatus={getUnitStatus}
        showAvailabilityStatus
        hasSelectedStayWindow={hasSelectedStayWindow}
        hasLiveAvailability={Boolean(liveAvailability)}
        variant="contained"
      />

      {/* Side-by-Side Unit Cards with Price, Free Prasadam & Booking CTAs */}
      <div style={{ marginTop: '3.25rem' }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <span className="editorial-eyebrow">Compare All Units</span>
          <h2
            style={{
              fontSize: 'clamp(1.6rem, 2.8vw, 2.15rem)',
              color: 'var(--color-primary)',
              margin: '0.3rem 0 0 0',
              fontWeight: 500
            }}
          >
            Rooms &amp; Hall Overview
          </h2>
        </div>

        <div
          data-testid="rooms-overview-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))',
            gap: '1.5rem',
            alignItems: 'stretch'
          }}
        >
          {displayedAccommodations.map((acc) => {
            const slug = resolveUnitSlug(acc);
            const photo = getUnitPhotoSet(acc).primary;
            const unitStatus = getUnitStatus(acc);
            const isHall = acc.type === 'HALL';
            const isMini = slug === 'room-3';
            const isUnavailable = unitStatus.state === 'UNAVAILABLE';
            const bookingHref = getCanonicalBookingPath(acc, activeFilters);

            const capacityText = isHall
              ? 'Up to 5 Individual Beds'
              : isMini
                ? `Max ${acc.capacity.adults} Adults`
                : `Max ${acc.capacity.adults} Adults + ${acc.capacity.children} Children (<15)`;

            return (
              <article
                key={acc._id}
                data-testid={`room-card-${slug}`}
                className="card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden'
                }}
              >
                <div style={{ position: 'relative', aspectRatio: '16 / 10', overflow: 'hidden', backgroundColor: '#161310' }}>
                  <img
                    src={photo.src640}
                    srcSet={`${photo.src640} 640w, ${photo.src1200} 1200w`}
                    sizes="(max-width: 768px) 100vw, 480px"
                    alt={photo.alt}
                    loading="lazy"
                    decoding="async"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      top: '0.75rem',
                      left: '0.75rem',
                      padding: '0.24rem 0.55rem',
                      borderRadius: '4px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      backgroundColor: '#161310',
                      color: '#E2B857',
                      border: '1px solid rgba(226, 184, 87, 0.5)'
                    }}
                  >
                    {isHall ? 'Community Hall' : isMini ? 'Compact Private Room' : 'Private Suite'}
                  </span>
                </div>

                <div style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', flex: 1, gap: '0.85rem' }}>
                  <div>
                    <h3
                      style={{
                        fontFamily: 'var(--font-serif)',
                        fontSize: '1.55rem',
                        color: 'var(--color-primary)',
                        margin: '0 0 0.35rem 0',
                        fontWeight: 600
                      }}
                    >
                      {acc.name}
                    </h3>

                    {/* Room Tariff */}
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: '1.45rem',
                          fontWeight: 700,
                          color: 'var(--color-primary)'
                        }}
                      >
                        ₹{acc.pricePerDay.toLocaleString('en-IN')}
                      </span>
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        {isHall ? '/ bed / 12 hours' : '/ 12 hours'}
                      </span>
                    </div>
                  </div>

                  {/* Highlighted Free Prasadam directly below price and above booking button */}
                  <PrasadamHighlight unit={acc} mode="card" compact />

                  <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.55, margin: 0 }}>
                    {acc.description}
                  </p>

                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        padding: '0.22rem 0.55rem',
                        backgroundColor: 'var(--bg-sandstone-light)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--text-main)'
                      }}
                    >
                      {capacityText}
                    </span>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        padding: '0.22rem 0.55rem',
                        backgroundColor: 'var(--bg-sandstone-light)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--text-main)'
                      }}
                    >
                      {acc.bathroomType}
                    </span>
                    {Array.isArray(acc.amenities) &&
                      acc.amenities.slice(0, 6).map((amenity, idx) => (
                        <span
                          key={`${amenity}-${idx}`}
                          style={{
                            fontSize: '0.72rem',
                            padding: '0.22rem 0.55rem',
                            backgroundColor: '#FAF6EE',
                            border: '1px solid rgba(165, 138, 92, 0.35)',
                            borderRadius: 'var(--radius-sm)',
                            color: 'var(--color-primary)'
                          }}
                        >
                          {amenity}
                        </span>
                      ))}
                  </div>

                  <div
                    role="status"
                    style={{
                      padding: '0.45rem 0.65rem',
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: unitStatus.bg,
                      color: unitStatus.color,
                      border: `1px solid ${unitStatus.border}`,
                      fontSize: '0.76rem',
                      fontWeight: 700
                    }}
                  >
                    {unitStatus.label}
                  </div>

                  <div
                    style={{
                      marginTop: 'auto',
                      display: 'flex',
                      gap: '0.65rem',
                      alignItems: 'stretch',
                      flexWrap: 'wrap',
                      paddingTop: '0.35rem'
                    }}
                  >
                    <Link
                      to={bookingHref}
                      className={`btn ${isHall ? 'btn-gold' : 'btn-primary'}`}
                      style={{
                        flex: '1 1 170px',
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                        padding: '0.72rem 0.95rem',
                        fontSize: '0.8rem',
                        opacity: isUnavailable ? 0.72 : 1
                      }}
                    >
                      {isUnavailable
                        ? `Check ${acc.name}`
                        : isHall
                          ? 'Select Hall Beds'
                          : `Book ${acc.name}`}
                    </Link>
                    <Link
                      to={`/rooms/${slug}`}
                      className="btn btn-secondary"
                      style={{
                        flex: '0 0 auto',
                        padding: '0.72rem 0.9rem',
                        fontSize: '0.76rem',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      Details
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Verified Inventory Notice */}
      <div
        style={{
          marginTop: '3.5rem',
          padding: '1.5rem',
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-sm)',
          textAlign: 'center',
          fontSize: '0.84rem',
          color: 'var(--text-muted)'
        }}
      >
        <strong>Authentic Property Capacity:</strong> Venkata Durga Rooms (VDR) offers 3 private rooms (Room 1 &amp; Room 2 at ₹1,000/12h; Room 3 Mini at ₹700/12h) and 1 community hall with 5 individually bookable beds (₹300/bed/12h), 200 meters from Sri Venkateswara Swamy Temple.
      </div>
    </section>
  );
};

export default Rooms;
