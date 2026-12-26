import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_ACCOMMODATIONS,
  getPrasadamInclusion,
  mergeLiveAccommodations,
  resolveUnitSlug,
  sortAccommodationsCanonical,
  type AccommodationItem
} from '../data/accommodations';
import { API_BASE } from '../utils/api';
import { DateTimeAvailabilitySelector } from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import { FindYourStayGrid } from '../components/rooms/FindYourStayGrid';
import { type UnitAvailabilityStatus } from '../components/rooms/TimedAccommodationCards';
import { SiteFooter } from '../components/common/SiteFooter';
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

  const allSortedAccommodations = useMemo(
    () => sortAccommodationsCanonical(accommodations),
    [accommodations]
  );

  const displayedAccommodations = useMemo(() => {
    if (accommodationFilter === 'ALL') return allSortedAccommodations;
    return allSortedAccommodations.filter((a) => a.type === accommodationFilter);
  }, [allSortedAccommodations, accommodationFilter]);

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
    <div className="vdr-ed-scope" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <section className="vdr-ed-page animate-fade-in">
        <div className="vdr-ed-page-header">
          <span className="vdr-ed-eyebrow">The Residences</span>
          <h1>Vadapalli Rooms &amp; Sanctuary Accommodations</h1>
          <p>
            Authentic Vadapalli accommodation 200 meters from Sri Venkateswara Swamy Temple. Compare live availability for Room 1, Room 2, Room 3 (Mini), and the 5-Bed Devotee Community Hall in Asia/Kolkata time.
          </p>
        </div>

        {/* Availability & Stay Filter Panel (Preserved on reload & Back nav) */}
        <div className="vdr-ed-panel" style={{ marginBottom: '2.5rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '1rem',
              marginBottom: '1.35rem'
            }}
          >
            <div>
              <span className="vdr-ed-eyebrow">Live Stay Filter</span>
              <h2
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: '1.55rem',
                  color: 'var(--vdr-brown)',
                  margin: '0.35rem 0 0',
                  fontWeight: 500
                }}
              >
                Check Stay Availability (Asia/Kolkata)
              </h2>
            </div>

            <div className="vdr-ed-pill-tabs" role="tablist" aria-label="Filter accommodation category">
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
                  role="tab"
                  aria-selected={accommodationFilter === tab.key}
                  onClick={() => setAccommodationFilter(tab.key)}
                  className={`vdr-ed-pill-tab ${
                    accommodationFilter === tab.key ? 'vdr-ed-pill-tab--active' : ''
                  }`}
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

        {/* Photo-Led Catalog Grid */}
        <div style={{ marginBottom: '3.25rem' }}>
          <div className="vdr-ed-section-head" style={{ marginBottom: '1.5rem' }}>
            <div>
              <span className="vdr-ed-eyebrow">Browse Stays</span>
              <h2
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(1.7rem, 3vw, 2.35rem)',
                  color: 'var(--vdr-brown)',
                  margin: '0.35rem 0 0',
                  fontWeight: 500
                }}
              >
                Choose Your Room or Hall Bed
              </h2>
            </div>
            <a href="#compare-rooms" className="vdr-ed-text-link">
              Jump to comparison table ↓
            </a>
          </div>

          <FindYourStayGrid
            accommodations={displayedAccommodations}
            activeFilters={activeFilters}
            getUnitStatus={getUnitStatus}
            showAvailability
            eagerFirstImage
          />
        </div>

        {/* Side-by-Side Comparison Matrix */}
        <section id="compare-rooms" style={{ scrollMarginTop: '96px' }}>
          <div style={{ marginBottom: '1.25rem' }}>
            <span className="vdr-ed-eyebrow">Side-by-Side Comparison</span>
            <h2
              style={{
                fontFamily: 'var(--font-serif)',
                fontSize: 'clamp(1.65rem, 2.8vw, 2.25rem)',
                color: 'var(--vdr-brown)',
                margin: '0.35rem 0 0',
                fontWeight: 500
              }}
            >
              Compare Rooms &amp; Hall
            </h2>
          </div>

          <div className="vdr-ed-compare-wrap">
            <table className="vdr-ed-compare-table">
              <thead>
                <tr>
                  <th scope="col">Accommodation</th>
                  <th scope="col">Base Rate (12h)</th>
                  <th scope="col">Capacity</th>
                  <th scope="col">Bathroom</th>
                  <th scope="col">Free Prasadam</th>
                  <th scope="col">Availability</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {allSortedAccommodations.map((acc) => {
                  const slug = resolveUnitSlug(acc);
                  const isHall = acc.type === 'HALL';
                  const isMini = slug === 'room-3';
                  const status = getUnitStatus(acc);
                  const prasadam = getPrasadamInclusion(acc, 1);
                  const filterQs = buildFilterQueryString(activeFilters);

                  return (
                    <tr key={acc._id}>
                      <td>
                        <Link
                          to={`/rooms/${slug}${filterQs}`}
                          style={{ fontWeight: 600, color: 'var(--vdr-brown)', textDecoration: 'none' }}
                        >
                          {acc.name}
                        </Link>
                        <div style={{ fontSize: '0.75rem', color: 'var(--vdr-muted)' }}>
                          {isHall ? 'Community Lodging' : isMini ? 'Compact Private Room' : 'Private Suite'}
                        </div>
                      </td>
                      <td>
                        <strong style={{ fontFamily: 'var(--font-display)', color: 'var(--vdr-brown)' }}>
                          ₹{acc.pricePerDay.toLocaleString('en-IN')}
                        </strong>{' '}
                        <span style={{ fontSize: '0.78rem', color: 'var(--vdr-muted)' }}>
                          {isHall ? '/ bed' : '/ room'}
                        </span>
                      </td>
                      <td>
                        {isHall
                          ? '5 individual beds'
                          : acc.capacity.children > 0
                            ? `${acc.capacity.adults} adults + ${acc.capacity.children} kids (<15)`
                            : `${acc.capacity.adults} adults`}
                      </td>
                      <td>{acc.bathroomType}</td>
                      <td>{prasadam.cardText}</td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '0.26rem 0.6rem',
                            borderRadius: '999px',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            backgroundColor: status.bg,
                            color: status.color,
                            border: `1px solid ${status.border}`
                          }}
                        >
                          {status.state === 'AVAILABLE'
                            ? 'Available'
                            : status.state === 'UNAVAILABLE'
                              ? 'Unavailable'
                              : status.state === 'LOADING'
                                ? 'Checking...'
                                : status.state === 'ERROR'
                                  ? 'Retry above'
                                  : 'Pick date'}
                        </span>
                      </td>
                      <td>
                        <Link
                          to={getCanonicalBookingPath(acc, activeFilters)}
                          className={`vdr-btn vdr-btn--compact ${isHall ? 'vdr-btn--gold' : ''}`}
                        >
                          {isHall ? 'Select Beds' : 'Book now'}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <p className="vdr-ed-capacity-note" style={{ marginTop: '2.5rem' }}>
          <strong>Authentic Property Capacity:</strong> Venkata Durga Rooms (VDR) offers 3 private rooms (Room 1 &amp; Room 2 at ₹1,000/12h; Room 3 Mini at ₹700/12h) and 1 community hall with 5 individually bookable beds (₹300/bed/12h), 200 meters from Sri Venkateswara Swamy Temple.
        </p>
      </section>

      <SiteFooter activeFilters={activeFilters} />
    </div>
  );
};

export default Rooms;
