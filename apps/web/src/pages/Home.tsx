import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  DateTimeAvailabilitySelector
} from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import {
  parseFiltersFromSearchParams,
  saveNonPersonalFilters,
  buildFilterQueryString,
  getCanonicalBookingPath
} from '../utils/bookingFilters';
import type { AccommodationPreference, BookingSearchFilters } from '../utils/bookingFilters';
import { usePropertyInfo } from '../hooks/usePropertyInfo';
import { FALLBACK_HERO_IMAGE } from '../components/3d/templeAssets';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

const CinematicTempleJourney = lazy(() => import('../components/3d/CinematicTempleJourney'));

const JourneyPlaceholder: React.FC = () => (
  <section
    aria-label="VDR Venkata Durga Rooms Sri Venkateswara Swamy Temple Accommodation"
    style={{
      width: '100%',
      minHeight: '88vh',
      backgroundColor: '#1A1715',
      backgroundImage: `linear-gradient(to bottom, rgba(26, 23, 21, 0.6) 0%, rgba(26, 23, 21, 0.85) 100%), url(${FALLBACK_HERO_IMAGE})`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#F7F4ED',
      padding: '4rem 1.5rem',
      textAlign: 'center'
    }}
  >
    <div style={{ maxWidth: '760px' }}>
      <div style={{ fontFamily: 'var(--font-telugu)', color: '#A58A5C', fontSize: '1.1rem', marginBottom: '0.6rem' }}>
        వాడపల్లి శ్రీ వేంకటేశ్వర స్వామి సన్నిధి
      </div>
      <h1
        className="heading-serif"
        style={{
          fontSize: 'clamp(2.2rem, 4.8vw, 3.6rem)',
          color: '#F7F4ED',
          lineHeight: 1.18,
          marginBottom: '1rem',
          fontWeight: 500
        }}
      >
        Vadapalli Temple Accommodation
      </h1>
      <p style={{ fontSize: '1.05rem', color: '#E8DFD0', lineHeight: 1.7, maxWidth: '620px', margin: '0 auto 2rem auto', fontWeight: 300 }}>
        Peaceful Vadapalli rooms and devotee community hall lodging just 200 meters from Sri Venkateswara Swamy Temple.
      </p>
      <div style={{ display: 'flex', gap: '0.9rem', justifyContent: 'center', flexWrap: 'wrap' }}>
        <Link to="/rooms" className="btn btn-gold" style={{ padding: '0.85rem 1.85rem', fontSize: '0.82rem' }}>
          Check Availability &amp; Reserve
        </Link>
        <Link to="/book/room-1" className="btn btn-primary" style={{ padding: '0.85rem 1.85rem', fontSize: '0.82rem' }}>
          Reserve Room 1
        </Link>
      </div>
    </div>
  </section>
);

const Home: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialFilters = useMemo(() => parseFiltersFromSearchParams(searchParams), [searchParams]);

  const [quickCheckInDate, setQuickCheckInDate] = useState<string>(initialFilters.checkInDate);
  const [quickCheckInTime, setQuickCheckInTime] = useState<string>(initialFilters.checkInTime);
  const [quickDurationHours, setQuickDurationHours] = useState<number>(initialFilters.durationHours);
  const [selectedAccType, setSelectedAccType] = useState<AccommodationPreference>(initialFilters.accommodationType);
  const [homeAvailability, setHomeAvailability] = useState<AvailabilityData | null>(null);
  const [availabilityState, setAvailabilityState] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null
  });
  const [isClientMounted, setIsClientMounted] = useState(false);

  const propertyInfo = usePropertyInfo();

  // Persist non-personal search filters to sessionStorage so reload & back navigation keep them
  const activeFilters: BookingSearchFilters = useMemo(
    () => ({
      checkInDate: quickCheckInDate,
      checkInTime: quickCheckInTime,
      durationHours: quickDurationHours,
      accommodationType: selectedAccType
    }),
    [quickCheckInDate, quickCheckInTime, quickDurationHours, selectedAccType]
  );

  useEffect(() => {
    saveNonPersonalFilters(activeFilters);
  }, [activeFilters]);

  useEffect(() => {
    const mountTimer = window.setTimeout(() => setIsClientMounted(true), 0);
    return () => window.clearTimeout(mountTimer);
  }, []);

  // GSAP Smooth ScrollTrigger Reveals for Below-the-Hero Sections
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '#editorial-prologue',
        { opacity: 0, y: 24 },
        {
          opacity: 1,
          y: 0,
          duration: 0.9,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#editorial-prologue',
            start: 'top 88%',
            toggleActions: 'play none none none'
          }
        }
      );

      gsap.fromTo(
        '#date-selector',
        { opacity: 0, y: 28 },
        {
          opacity: 1,
          y: 0,
          duration: 0.9,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#date-selector',
            start: 'top 90%',
            toggleActions: 'play none none none'
          }
        }
      );

      gsap.fromTo(
        '#rooms .card',
        { opacity: 0, y: 24 },
        {
          opacity: 1,
          y: 0,
          duration: 0.8,
          stagger: 0.12,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#rooms',
            start: 'top 85%',
            toggleActions: 'play none none none'
          }
        }
      );
    });

    return () => ctx.revert();
  }, []);

  const filterQueryString = useMemo(() => buildFilterQueryString(activeFilters), [activeFilters]);
  const roomsTargetUrl = `/rooms${filterQueryString}`;
  const isFilterUnavailable = useMemo(() => {
    if (!homeAvailability) return false;
    if (selectedAccType === 'PRIVATE_ROOM') return homeAvailability.privateRooms.isFull;
    if (selectedAccType === 'HALL') return homeAvailability.hall.isFull;
    return homeAvailability.allUnavailable;
  }, [homeAvailability, selectedAccType]);

  return (
    <div className="animate-fade-in" style={{ backgroundColor: 'var(--bg-main)' }}>
      {/* 1. Full-Screen Cinematic 3D Temple & Sanctum Darshan Scroll Journey (Strictly Preserved on Client) */}
      {isClientMounted ? (
        <Suspense fallback={<JourneyPlaceholder />}>
          <CinematicTempleJourney />
        </Suspense>
      ) : (
        <JourneyPlaceholder />
      )}

      {/* 2. Belmond-Inspired Destination Storytelling Prologue */}
      <section
        id="editorial-prologue"
        style={{
          maxWidth: '1040px',
          margin: '0 auto',
          padding: '5.5rem 1.75rem 4rem 1.75rem',
          textAlign: 'center'
        }}
      >
        <div className="editorial-eyebrow" style={{ marginBottom: '1rem' }}>
          Sacred Konaseema • Godavari River Sanctuary
        </div>
        <h2
          style={{
            fontFamily: 'var(--font-serif)',
            fontSize: 'clamp(2.2rem, 4.5vw, 3.4rem)',
            fontWeight: 400,
            lineHeight: 1.18,
            color: 'var(--color-primary)',
            maxWidth: '820px',
            margin: '0 auto 1.75rem auto'
          }}
        >
          A tranquil sanctuary steps from Sri Venkateswara Swamy Temple
        </h2>
        <div className="luxury-divider">
          <span>❖</span>
        </div>
        <p
          style={{
            color: 'var(--text-muted)',
            fontSize: '1.05rem',
            lineHeight: 1.8,
            maxWidth: '720px',
            margin: '0 auto 3rem auto',
            fontWeight: 300
          }}
        >
          Nestled along the verdant banks of the sacred Godavari in Andhra Pradesh, Vadapalli is revered as Chinna Tirupathi. Our Vadapalli accommodation provides a serene, clean stay just 200 meters from the temple gopuram, with Vadapalli rooms designed for families and pilgrims offering seven pradakshinas and early morning Suprabhata Seva.
        </p>

        {/* 3 Key Pillars of Pilgrim Hospitality */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '2rem',
            paddingTop: '2.5rem',
            borderTop: '1px solid var(--border-color)'
          }}
        >
          <div>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '2.2rem', color: 'var(--color-secondary)', fontWeight: 500, lineHeight: 1 }}>
              200m
            </div>
            <div style={{ fontSize: '0.78rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-main)', marginTop: '0.5rem', fontWeight: 500 }}>
              Walking Distance
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.35rem', lineHeight: 1.5 }}>
              Three-minute walk from Temple Car Street to the main Sri Venkateswara Swamy Temple entrance.
            </p>
          </div>

          <div>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '2.2rem', color: 'var(--color-secondary)', fontWeight: 500, lineHeight: 1 }}>
              12h
            </div>
            <div style={{ fontSize: '0.78rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-main)', marginTop: '0.5rem', fontWeight: 500 }}>
              Tailored Slots
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.35rem', lineHeight: 1.5 }}>
              Structured in convenient 12-hour darshan intervals in Asia/Kolkata time.
            </p>
          </div>

          <div>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '2.2rem', color: 'var(--color-secondary)', fontWeight: 500, lineHeight: 1 }}>
              2 Rooms • 5 Beds
            </div>
            <div style={{ fontSize: '0.78rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-main)', marginTop: '0.5rem', fontWeight: 500 }}>
              Verified Capacity
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.35rem', lineHeight: 1.5 }}>
              Intimate family-run property with Room 1, Room 2, and a 5-bed Devotee Community Hall.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Aman-Style Quiet Luxury Reservation Selector */}
      <section
        id="date-selector"
        style={{
          maxWidth: '1160px',
          margin: '2rem auto 4.5rem auto',
          padding: '0 1.5rem',
          position: 'relative',
          zIndex: 10
        }}
      >
        <div
          className="card"
          style={{
            backgroundColor: '#FFFFFF',
            border: '1px solid var(--border-color)',
            boxShadow: 'var(--shadow-sm)',
            padding: '2.5rem'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
            <div>
              <span className="editorial-eyebrow">Availability &amp; Schedule</span>
              <h3 style={{ fontSize: '1.65rem', margin: '0.35rem 0 0 0', color: 'var(--color-primary)', fontWeight: 500 }}>
                Select Your Pilgrimage Timing
              </h3>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-olive)' }}>
              Stays billed in convenient 12-hour IST intervals
            </div>
          </div>

          <div style={{ marginBottom: '1.75rem' }}>
            <DateTimeAvailabilitySelector
              checkInDate={quickCheckInDate}
              onCheckInDateChange={setQuickCheckInDate}
              checkInTime={quickCheckInTime}
              onCheckInTimeChange={setQuickCheckInTime}
              durationHours={quickDurationHours}
              onDurationHoursChange={setQuickDurationHours}
              accommodationTypeFilter={selectedAccType}
              onAvailabilityChange={setHomeAvailability}
              onAvailabilityStateChange={setAvailabilityState}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '1.25rem',
              borderTop: '1px solid var(--border-color)',
              paddingTop: '1.5rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
              <label
                htmlFor="home-acc-preference"
                style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 500 }}
              >
                Accommodation Preference:
              </label>
              <select
                id="home-acc-preference"
                className="input-field"
                value={selectedAccType}
                onChange={(e) => setSelectedAccType(e.target.value as AccommodationPreference)}
                style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem', width: 'auto' }}
              >
                <option value="ALL">All Accommodations</option>
                <option value="PRIVATE_ROOM">Private Suites (Room 1 &amp; 2)</option>
                <option value="HALL">Devotee Community Hall (5 Beds)</option>
              </select>
            </div>

            <div>
              <Link
                to={roomsTargetUrl}
                aria-disabled={isFilterUnavailable}
                className="btn btn-primary"
                style={{
                  padding: '0.75rem 2rem',
                  fontSize: '0.82rem',
                  letterSpacing: '0.12em',
                  opacity: isFilterUnavailable ? 0.55 : 1
                }}
              >
                {availabilityState.loading
                  ? 'Checking Availability...'
                  : isFilterUnavailable
                  ? 'View Room Results (Unavailable) →'
                  : quickCheckInDate && quickCheckInTime
                  ? 'View Matching Rooms →'
                  : 'Check Availability & Reserve →'}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Authentic Accommodation Inventory Section */}
      <section id="rooms" style={{ maxWidth: '1240px', margin: '0 auto', padding: '4rem 1.5rem 5rem 1.5rem' }}>
        <div style={{ textAlign: 'center', marginBottom: '3.5rem' }}>
          <span className="editorial-eyebrow">The Residences</span>
          <h2 style={{ fontSize: 'clamp(2rem, 3.5vw, 2.75rem)', color: 'var(--color-primary)', marginTop: '0.35rem', fontWeight: 500 }}>
            Sanctuary Accommodations
          </h2>
          <div className="luxury-divider">
            <span>❖</span>
          </div>
          <p style={{ color: 'var(--text-muted)', maxWidth: '640px', margin: '0.5rem auto 0 auto', lineHeight: 1.7, fontWeight: 300 }}>
            Curated Vadapalli rooms and clean individual community hall beds designed for devotional quiet, fresh linen, and family rest.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '2.5rem' }}>
          {/* Card 1: Room 1 */}
          <div className="card card-primary-accent" style={{ display: 'flex', flexDirection: 'column' }}>
            <img
              src="/hero-bg.jpg"
              alt="Venkata Durga Rooms (VDR) Room 1 private suite interior near Sri Venkateswara Swamy Temple"
              loading="lazy"
              style={{ width: '100%', height: '200px', objectFit: 'cover', borderBottom: '1px solid var(--border-color)' }}
            />
            <div style={{ padding: '2rem 1.75rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--color-olive)' }}>
                    Private Suite
                  </span>
                  <h3 style={{ fontSize: '1.45rem', margin: '0.2rem 0 0 0', color: 'var(--color-primary)' }}>
                    Room 1
                  </h3>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-primary)', fontFamily: 'var(--font-serif)' }}>₹1,000</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', letterSpacing: '0.04em' }}>/ 12 hours</span>
                </div>
              </div>

              <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.65, marginBottom: '1.5rem' }}>
                Spacious private room with an attached western bathroom, clean linen, ample ventilation, and quiet private entry. Ideal for couples or small families visiting for darshan.
              </p>

              <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6, flex: 1 }}>
                <div style={{ margin: '0.3rem 0' }}><strong>Capacity:</strong> Max 2 Adults &amp; up to 2 Children (below 15)</div>
                <div style={{ margin: '0.3rem 0' }}><strong>Bathroom:</strong> Attached private western bathroom with geyser</div>
                <div style={{ margin: '0.3rem 0' }}><strong>Amenities:</strong> Power backup, ceiling fan, purified RO water</div>
              </div>

              <Link to={getCanonicalBookingPath('room-1', activeFilters)} className="btn btn-primary" style={{ width: '100%' }}>
                Reserve Room 1
              </Link>
            </div>
          </div>

          {/* Card 2: Room 2 */}
          <div className="card card-primary-accent" style={{ display: 'flex', flexDirection: 'column' }}>
            <img
              src="/venkateshwara_bg.png"
              alt="Venkata Durga Rooms (VDR) Room 2 quiet pilgrimage suite steps from the temple"
              loading="lazy"
              style={{ width: '100%', height: '200px', objectFit: 'cover', borderBottom: '1px solid var(--border-color)' }}
            />
            <div style={{ padding: '2rem 1.75rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--color-olive)' }}>
                    Private Suite
                  </span>
                  <h3 style={{ fontSize: '1.45rem', margin: '0.2rem 0 0 0', color: 'var(--color-primary)' }}>
                    Room 2
                  </h3>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-primary)', fontFamily: 'var(--font-serif)' }}>₹1,000</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', letterSpacing: '0.04em' }}>/ 12 hours</span>
                </div>
              </div>

              <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.65, marginBottom: '1.5rem' }}>
                Peaceful private suite featuring an attached western bathroom, fresh bedding, and calm ambience for complete family privacy and rest between darshan slots.
              </p>

              <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6, flex: 1 }}>
                <div style={{ margin: '0.3rem 0' }}><strong>Capacity:</strong> Max 2 Adults &amp; up to 2 Children (below 15)</div>
                <div style={{ margin: '0.3rem 0' }}><strong>Bathroom:</strong> Attached private western bathroom with geyser</div>
                <div style={{ margin: '0.3rem 0' }}><strong>Amenities:</strong> Power backup, ceiling fan, clean towels &amp; sheets</div>
              </div>

              <Link to={getCanonicalBookingPath('room-2', activeFilters)} className="btn btn-primary" style={{ width: '100%' }}>
                Reserve Room 2
              </Link>
            </div>
          </div>

          {/* Card 3: Devotee Hall (5 Individual Beds) */}
          <div className="card card-gold-accent" style={{ display: 'flex', flexDirection: 'column' }}>
            <img
              src="/hero-bg.jpg"
              alt="Devotee Community Hall 5 single beds in Vadapalli"
              loading="lazy"
              style={{ width: '100%', height: '200px', objectFit: 'cover', borderBottom: '1px solid var(--border-color)' }}
            />
            <div style={{ padding: '2rem 1.75rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--color-secondary)' }}>
                    Community Lodging
                  </span>
                  <h3 style={{ fontSize: '1.45rem', margin: '0.2rem 0 0 0', color: 'var(--color-primary)' }}>
                    Devotee Community Hall
                  </h3>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-secondary)', fontFamily: 'var(--font-serif)' }}>₹300</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', letterSpacing: '0.04em' }}>per bed / 12 hours</span>
                </div>
              </div>

              <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.65, marginBottom: '1.5rem' }}>
                Clean, airy community hall offering 5 independently bookable single cots with comfortable mattresses. Ideal for solo pilgrims, seva volunteers, or small groups.
              </p>

              <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6, flex: 1 }}>
                <div style={{ margin: '0.3rem 0' }}><strong>Beds:</strong> 5 Single cots (Bed #1 to #5) bookable individually</div>
                <div style={{ margin: '0.3rem 0' }}><strong>Bathroom:</strong> Clean shared bathroom facility</div>
                <div style={{ margin: '0.3rem 0' }}><strong>Amenities:</strong> Personal charging points, ceiling fans, RO water</div>
              </div>

              <Link to={getCanonicalBookingPath('hall', activeFilters)} className="btn btn-gold" style={{ width: '100%' }}>
                Select Hall Beds
              </Link>
            </div>
          </div>
        </div>

        <div style={{ marginTop: '2rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          <em>Verified Property Capacity: Venkata Durga Rooms (VDR) offers Room 1, Room 2, and the 5-Bed Devotee Community Hall only.</em>
        </div>
      </section>

      {/* 5. Six Senses Inspired Devotee Comfort & Amenities */}
      <section id="facilities" style={{ backgroundColor: '#FAF8F5', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)', padding: '5rem 1.5rem' }}>
        <div style={{ maxWidth: '1160px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: '3.5rem' }}>
            <span className="editorial-eyebrow">Devotional Hospitality</span>
            <h2 style={{ fontSize: '2.25rem', color: 'var(--color-primary)', marginTop: '0.35rem', fontWeight: 500 }}>
              Thoughtful Pilgrim Comforts
            </h2>
            <div className="luxury-divider">
              <span>❖</span>
            </div>
          </div>

          <div id="facilities-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1.75rem' }}>
            <div style={{ padding: '2rem 1.5rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', textAlign: 'center' }}>
              <div style={{ fontSize: '1.8rem', color: 'var(--color-secondary)', marginBottom: '0.75rem' }}>🚿</div>
              <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem', color: 'var(--color-primary)' }}>Running Hot Water</h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>
                24/7 continuous water supply with geysers for early morning temple snanam before dawn darshan.
              </p>
            </div>

            <div style={{ padding: '2rem 1.5rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', textAlign: 'center' }}>
              <div style={{ fontSize: '1.8rem', color: 'var(--color-secondary)', marginBottom: '0.75rem' }}>⚡</div>
              <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem', color: 'var(--color-primary)' }}>Inverter Power Backup</h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>
                Automatic inverter backup ensuring uninterrupted lighting and ceiling fans.
              </p>
            </div>

            <div style={{ padding: '2rem 1.5rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', textAlign: 'center' }}>
              <div style={{ fontSize: '1.8rem', color: 'var(--color-secondary)', marginBottom: '0.75rem' }}>🚰</div>
              <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem', color: 'var(--color-primary)' }}>Purified RO Water</h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>
                Fresh and hygienic reverse-osmosis drinking water available round the clock for all guests.
              </p>
            </div>

            <div style={{ padding: '2rem 1.5rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', textAlign: 'center' }}>
              <div style={{ fontSize: '1.8rem', color: 'var(--color-secondary)', marginBottom: '0.75rem' }}>🚗</div>
              <h3 style={{ fontSize: '1.1rem', marginBottom: '0.4rem', color: 'var(--color-primary)' }}>Secure Vehicle Parking</h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 }}>
                Private and spacious parking space for four-wheelers and two-wheelers on the property premises.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Booking Guidelines & Policy */}
      <section style={{ maxWidth: '1160px', margin: '0 auto', padding: '5rem 1.5rem' }}>
        <div id="guidelines-card" className="card" style={{ padding: '2.75rem', borderLeft: '4px solid var(--color-primary)' }}>
          <div className="editorial-eyebrow">Important Information</div>
          <h2 style={{ fontSize: '1.65rem', color: 'var(--color-primary)', margin: '0.35rem 0 1.5rem 0', fontWeight: 500 }}>
            Pilgrimage Stay Guidelines &amp; Verification Policy
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '2rem', fontSize: '0.88rem', color: 'var(--text-main)', lineHeight: 1.65 }}>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>1. 12-Hour Slot Duration</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                All stays are scheduled in <strong>12-hour intervals</strong> in Asia/Kolkata time. A 15-minute inventory hold reserves your room or hall beds while checkout completes.
              </p>
            </div>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>2. Owner Verification Call</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                After payment, your reservation moves to <strong>Paid — awaiting owner confirmation</strong>. The property owner will call you shortly to confirm arrival and gate instructions.
              </p>
            </div>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>3. Cancellation Policy</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Pending reservations may be cancelled by the verified guest prior to owner confirmation. Once confirmed by the owner, reservations cannot be cancelled, transferred, or refunded.
              </p>
            </div>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>4. Government Photo ID</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Every adult guest checking in must carry a valid government-issued photo ID (Aadhaar, Driving Licence, or Voter ID) for physical register verification.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Proximity & Location Details */}
      <section id="location" style={{ backgroundColor: '#FAF8F5', borderTop: '1px solid var(--border-color)', padding: '5rem 1.5rem' }}>
        <div style={{ maxWidth: '1160px', margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: '3rem' }}>
            <span className="editorial-eyebrow">Sacred Destination</span>
            <h2 style={{ fontSize: '2.25rem', color: 'var(--color-primary)', marginTop: '0.35rem', fontWeight: 500 }}>
              Walking Distance to the Holy Shrine
            </h2>
            <div className="luxury-divider">
              <span>❖</span>
            </div>
            <p style={{ color: 'var(--text-muted)', maxWidth: '600px', margin: '0.5rem auto 0 auto', lineHeight: 1.65, fontWeight: 300 }}>
              Located just 200 meters from the ancient Sri Venkateswara Swamy Temple in Vadapalli.
            </p>
          </div>

          <div className="card" style={{ padding: '2.5rem', backgroundColor: '#FFFFFF' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '2.5rem', alignItems: 'center' }}>
              <div>
                <span className="editorial-eyebrow">Sanctuary Address</span>
                <h3 style={{ fontSize: '1.4rem', color: 'var(--color-primary)', margin: '0.35rem 0 0.85rem 0', fontWeight: 500 }}>
                  {propertyInfo.propertyName}
                </h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', lineHeight: 1.7, marginBottom: '1.75rem' }}>
                  {propertyInfo.address}<br />
                  Devotees can easily reach Sri Venkateswara Swamy Temple within 3 minutes on foot for Suprabhata Seva and Sarva Darshanam.
                </p>
                <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                  <a
                    href={propertyInfo.mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '0.65rem 1.4rem' }}
                  >
                    Open Pin in Google Maps
                  </a>
                  <a
                    href={`tel:${propertyInfo.phoneTel}`}
                    className="btn btn-primary"
                    style={{ fontSize: '0.8rem', padding: '0.65rem 1.4rem' }}
                  >
                    Call for directions
                  </a>
                </div>
              </div>

              <div style={{ textAlign: 'center', backgroundColor: 'var(--bg-sandstone-light)', padding: '2rem 1.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '2.25rem', marginBottom: '0.5rem' }}>📍</div>
                <h4 style={{ margin: 0, color: 'var(--color-primary)', fontSize: '1.1rem', fontWeight: 500 }}>Location Landmark</h4>
                <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  200 meters from the main Temple Car Street &amp; Rajagopuram approach road, Vadapalli.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Dedicated Contact & Concierge Assistance */}
      <section style={{ maxWidth: '820px', margin: '0 auto', padding: '5rem 1.5rem', textAlign: 'center' }}>
        <span className="editorial-eyebrow">Personal Pilgrim Care</span>
        <h2 style={{ fontSize: '2.2rem', color: 'var(--color-primary)', margin: '0.35rem 0 0.85rem 0', fontWeight: 500 }}>
          Have Inquiries Before Your Pilgrimage?
        </h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: '2.25rem', lineHeight: 1.65, fontWeight: 300 }}>
          Our property manager is available to assist with slot scheduling, family requirements, or route directions.
        </p>

        <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <a
            href={`tel:${propertyInfo.phoneTel}`}
            className="btn btn-primary"
            style={{ padding: '0.85rem 1.85rem', fontSize: '0.85rem' }}
          >
            Call for directions ({propertyInfo.phoneDisplay})
          </a>
          <a
            href={`https://wa.me/${propertyInfo.whatsappNumber}?text=Namaste,%20I%20need%20assistance%20with%20Vadapalli%20Temple%20Accommodation.`}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary"
            style={{
              padding: '0.85rem 1.85rem',
              fontSize: '0.85rem'
            }}
          >
            WhatsApp Inquiries
          </a>
        </div>
      </section>

      {/* 9. Refined Aman-Style Editorial Footer */}
      <footer style={{ backgroundColor: '#1A1715', color: '#E8DFD0', padding: '4rem 1.5rem 2.5rem 1.5rem', borderTop: '1px solid var(--border-gold)' }}>
        <div style={{ maxWidth: '1240px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '2.5rem' }}>
          <div style={{ maxWidth: '420px' }}>
            <div style={{ fontFamily: 'var(--font-telugu)', color: '#A58A5C', fontSize: '1.05rem', marginBottom: '0.45rem' }}>
              సర్వే జనాః సుఖినో భవంతు • వాడపల్లి సన్నిధి
            </div>
            <h3 style={{ color: '#F7F4ED', margin: 0, fontSize: '1.25rem', fontFamily: 'var(--font-display)', letterSpacing: '0.08em', textTransform: 'uppercase', fontWeight: 500 }}>
              {propertyInfo.propertyName}
            </h3>
            <p style={{ color: '#A39D94', fontSize: '0.85rem', margin: '0.5rem 0 0 0', lineHeight: 1.6, fontWeight: 300 }}>
              Dedicated to devotional peace, pilgrimage rest, and clean Vadapalli accommodation 200 meters from Sri Venkateswara Swamy Temple.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '3rem', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '0.75rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: '#A58A5C', marginBottom: '0.85rem', fontWeight: 500 }}>
                Navigation
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                <Link to="/" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>The Sanctuary</Link>
                <Link to="/rooms" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Accommodations</Link>
                <Link to="/#facilities" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Pilgrim Comfort</Link>
                <Link to="/#location" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Location</Link>
                <Link to="/status" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Reservation Status</Link>
                <Link to="/contact" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Contact &amp; Directions</Link>
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.75rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: '#A58A5C', marginBottom: '0.85rem', fontWeight: 500 }}>
                Reservations
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                <Link to={getCanonicalBookingPath('room-1', activeFilters)} style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Room 1 — Private Suite</Link>
                <Link to={getCanonicalBookingPath('room-2', activeFilters)} style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Room 2 — Private Suite</Link>
                <Link to={getCanonicalBookingPath('hall', activeFilters)} style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Devotee Hall (5 Beds)</Link>
              </div>
            </div>
          </div>
        </div>

        <div style={{ maxWidth: '1240px', margin: '3rem auto 0 auto', paddingTop: '1.5rem', borderTop: '1px solid rgba(232, 223, 208, 0.12)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', fontSize: '0.75rem', color: '#8A847C' }}>
          <div>
            © {new Date().getFullYear()} VDR — Venkata Durga Rooms. Vadapalli Temple Accommodation.
          </div>
          <div>
            Govt. ID verification mandatory upon check-in.
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Home;
