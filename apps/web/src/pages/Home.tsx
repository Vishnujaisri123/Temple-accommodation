import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  DateTimeAvailabilitySelector
} from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import {
  parseFiltersFromSearchParams,
  saveNonPersonalFilters,
  buildFilterQueryString
} from '../utils/bookingFilters';
import type { AccommodationPreference, BookingSearchFilters } from '../utils/bookingFilters';
import { usePropertyInfo } from '../hooks/usePropertyInfo';
import { getWhatsappUrl } from '../config/siteConfig';
import { FALLBACK_HERO_IMAGE } from '../components/3d/templeAssets';
import {
  DEFAULT_ACCOMMODATIONS,
  mergeLiveAccommodations,
  type AccommodationItem
} from '../data/accommodations';
import { API_BASE } from '../utils/api';
import { ArrowRight, Car, Droplets, MapPin, ShieldCheck, Zap } from 'lucide-react';
import { TrendingRoomsShowcase } from '../components/rooms/TrendingRoomsShowcase';
import { VdrReveal } from '../components/common/VdrReveal';
import { SwamiMarqueeBanner } from '../components/common/SwamiMarqueeBanner';
import { SiteFooter } from '../components/common/SiteFooter';
import { ReactAtomIcon } from '../components/common/ReactAtomIcon';

const CinematicTempleJourney = lazy(() => import('../components/3d/CinematicTempleJourney'));
const ClosingSwamiGarden = lazy(() =>
  import('../components/3d/ClosingSwamiGarden').then((m) => ({
    default: m.ClosingSwamiGarden
  }))
);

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
      <h1 className="vdr-hero-headline" style={{ marginBottom: '0.85rem' }}>
        <span className="vdr-hero-headline__line">Stay near</span>{' '}
        <em className="vdr-hero-headline__italic">Vadapalli Temple</em>
      </h1>
      <p
        style={{
          fontSize: '0.78rem',
          letterSpacing: '0.2em',
          textTransform: 'uppercase',
          color: '#E2B857',
          fontWeight: 600,
          marginBottom: '0.75rem'
        }}
      >
        Venkata Durga Rooms
      </p>
      <p style={{ fontSize: '1.05rem', color: '#E8DFD0', lineHeight: 1.7, maxWidth: '620px', margin: '0 auto 2rem auto', fontWeight: 300 }}>
        Peaceful Vadapalli rooms and devotee community hall lodging just 200 meters from Sri Venkateswara Swamy Temple.
      </p>
      <div style={{ display: 'flex', gap: '0.9rem', justifyContent: 'center', flexWrap: 'wrap' }}>
        <Link
          to="/rooms"
          className="btn btn-gold"
          style={{
            padding: '0.85rem 1.85rem',
            fontSize: '0.82rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}
        >
          <ReactAtomIcon size={15} />
          Check Availability &amp; Reserve
        </Link>
        <Link
          to="/book/room-1"
          className="btn btn-primary"
          style={{
            padding: '0.85rem 1.85rem',
            fontSize: '0.82rem',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.45rem'
          }}
        >
          <ReactAtomIcon size={15} />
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
  const [accommodations, setAccommodations] = useState<AccommodationItem[]>(DEFAULT_ACCOMMODATIONS);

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
    const controller = new AbortController();
    fetch(`${API_BASE}/accommodations`, { signal: controller.signal })
      .then((r) => r.json())
      .then((json) => {
        if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
          setAccommodations(mergeLiveAccommodations(json.data as AccommodationItem[]));
        }
      })
      .catch(() => {
        // Retain curated defaults gracefully when API is offline
      });
    return () => {
      window.clearTimeout(mountTimer);
      controller.abort();
    };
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

      {/* Everything below the protected GLB opening is strictly scoped inside .vdr-ed-scope */}
      <div className="vdr-ed-scope" style={{ overflowX: 'clip' }}>
        {/* 2. Scrolling Swami Banner (matches Floral Flossy #ribbon rhythm with Swami art separators) */}
        <SwamiMarqueeBanner />

        {/* 3. Editorial Introduction */}
        <section id="editorial-prologue" className="vdr-ed-prologue">
          <div className="vdr-ed-prologue__grid">
            <div>
              <span className="vdr-ed-eyebrow">Sacred Konaseema • Godavari Sanctuary</span>
              <h2 className="vdr-ed-prologue__heading">
                <VdrReveal>
                  A calm stay <em>steps from</em> Sri Venkateswara Swamy Temple
                </VdrReveal>
              </h2>
            </div>

            <div>
              <p className="vdr-ed-prologue__copy">
                Nestled beside the holy Godavari in Andhra Pradesh, Vadapalli is revered as Chinna Tirupathi.{' '}
                <strong>Venkata Durga Rooms (VDR)</strong> offers spotless, family-run{' '}
                <i>Vadapalli accommodation</i> just 200 meters from the temple gopuram — built around{' '}
                <strong>12-hour darshan intervals</strong> for Suprabhata Seva, seven pradakshinas, and unhurried rest.
              </p>
              <div className="vdr-ed-prologue__actions">
                <a href="#rooms" className="vdr-btn">
                  Explore rooms
                </a>
                <Link to={`/rooms${filterQueryString}#compare-rooms`} className="vdr-ed-text-link">
                  Compare rooms &amp; rates
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>

          <div className="vdr-ed-pillars">
            <div>
              <div className="vdr-ed-pillar__val">200m</div>
              <div className="vdr-ed-pillar__label">Walking Distance</div>
              <p className="vdr-ed-pillar__desc">
                Three-minute walk from Temple Car Street to the main Sri Venkateswara Swamy Temple entrance.
              </p>
            </div>

            <div>
              <div className="vdr-ed-pillar__val">12h IST</div>
              <div className="vdr-ed-pillar__label">Flexible Darshan Slots</div>
              <p className="vdr-ed-pillar__desc">
                Book exact 12-hour arrival intervals checked live across Asia/Kolkata time.
              </p>
            </div>

            <div>
              <div className="vdr-ed-pillar__val">3 Rooms • 5 Beds</div>
              <div className="vdr-ed-pillar__label">Verified Capacity</div>
              <p className="vdr-ed-pillar__desc">
                Room 1 &amp; Room 2 (₹1,000), Room 3 Mini (₹700), and Devotee Community Hall beds (₹300).
              </p>
            </div>
          </div>
        </section>

        {/* 4. Scroll-Snap VDR Rooms Carousel Showcase */}
        <section id="rooms" className="vdr-ed-sheet">
          <div className="vdr-ed-inner">
            <TrendingRoomsShowcase
              accommodations={accommodations}
              activeFilters={activeFilters}
            />

            <p className="vdr-ed-capacity-note">
              <em>
                Verified Property Capacity: VDR offers Room 1 &amp; Room 2 (₹1,000/12h), Room 3 (Mini) (₹700/12h), and the 5-Bed Devotee Community Hall (₹300/bed/12h). Complimentary prasadam included with every stay.
              </em>
            </p>
          </div>
        </section>

        {/* 5. Availability & Stay Timing Sheet */}
        <section id="date-selector" className="vdr-ed-sheet vdr-ed-sheet--warm vdr-ed-sheet--overlap">
          <div className="vdr-ed-inner">
            <div className="vdr-ed-panel">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  marginBottom: '1.5rem'
                }}
              >
                <div>
                  <span className="vdr-ed-eyebrow">Availability &amp; Schedule</span>
                  <h2
                    style={{
                      fontFamily: 'var(--font-serif)',
                      fontSize: 'clamp(1.7rem, 2.8vw, 2.25rem)',
                      margin: '0.45rem 0 0',
                      color: 'var(--vdr-brown)',
                      fontWeight: 500
                    }}
                  >
                    Select Your Pilgrimage Timing
                  </h2>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--vdr-olive)', fontWeight: 500 }}>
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
                  borderTop: '1px solid var(--vdr-sand)',
                  paddingTop: '1.5rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
                  <label
                    htmlFor="home-acc-preference"
                    style={{
                      fontSize: '0.78rem',
                      letterSpacing: '0.1em',
                      textTransform: 'uppercase',
                      color: 'var(--vdr-muted)',
                      fontWeight: 600
                    }}
                  >
                    Preference:
                  </label>
                  <select
                    id="home-acc-preference"
                    className="input-field"
                    value={selectedAccType}
                    onChange={(e) => setSelectedAccType(e.target.value as AccommodationPreference)}
                    style={{
                      padding: '0.58rem 0.95rem',
                      fontSize: '0.86rem',
                      width: 'auto',
                      borderRadius: '12px'
                    }}
                  >
                    <option value="ALL">All Accommodations</option>
                    <option value="PRIVATE_ROOM">Private Rooms (Room 1, 2 &amp; 3 Mini)</option>
                    <option value="HALL">Devotee Community Hall (5 Beds)</option>
                  </select>
                </div>

                <Link
                  to={roomsTargetUrl}
                  aria-disabled={isFilterUnavailable}
                  className="vdr-btn"
                  style={{ opacity: isFilterUnavailable ? 0.58 : 1 }}
                >
                  {availabilityState.loading
                    ? 'Checking Availability...'
                    : isFilterUnavailable
                      ? 'View Room Results (Unavailable)'
                      : quickCheckInDate && quickCheckInTime
                        ? 'View Matching Rooms'
                        : 'Check availability'}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Thoughtful Pilgrim Comforts */}
        <section id="facilities" className="vdr-ed-sheet">
          <div className="vdr-ed-inner">
            <div className="vdr-ed-section-head">
              <div>
                <span className="vdr-ed-eyebrow">Devotional Hospitality</span>
                <h2 className="vdr-ed-section-title">
                  <VdrReveal>Thoughtful Pilgrim Comforts</VdrReveal>
                </h2>
              </div>
            </div>

            <div className="vdr-ed-amenities-grid" id="facilities-grid">
              <div className="vdr-ed-amenity-card">
                <div className="vdr-ed-amenity-card__icon" aria-hidden="true">
                  <Droplets size={22} />
                </div>
                <h3>Running Hot Water</h3>
                <p>
                  24/7 water supply with geysers for early morning temple snanam before dawn darshan.
                </p>
              </div>

              <div className="vdr-ed-amenity-card">
                <div className="vdr-ed-amenity-card__icon" aria-hidden="true">
                  <Zap size={22} />
                </div>
                <h3>Inverter Power Backup</h3>
                <p>
                  Automatic inverter backup keeping lighting and ceiling fans running smoothly.
                </p>
              </div>

              <div className="vdr-ed-amenity-card">
                <div className="vdr-ed-amenity-card__icon" aria-hidden="true">
                  <ShieldCheck size={22} />
                </div>
                <h3>Purified RO Water</h3>
                <p>
                  Fresh, hygienic reverse-osmosis drinking water available round the clock for all guests.
                </p>
              </div>

              <div className="vdr-ed-amenity-card">
                <div className="vdr-ed-amenity-card__icon" aria-hidden="true">
                  <Car size={22} />
                </div>
                <h3>Secure Vehicle Parking</h3>
                <p>
                  Private parking space for four-wheelers and two-wheelers right on the property premises.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Pilgrimage Stay Guidelines */}
        <section className="vdr-ed-sheet vdr-ed-sheet--warm" style={{ paddingTop: '2.5rem' }}>
          <div className="vdr-ed-inner">
            <div className="vdr-ed-guidelines" id="guidelines-card">
              <span className="vdr-ed-eyebrow">Important Information</span>
              <h2
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(1.7rem, 3vw, 2.3rem)',
                  color: 'var(--vdr-brown)',
                  margin: '0.45rem 0 0',
                  fontWeight: 500
                }}
              >
                Pilgrimage Stay Guidelines &amp; Verification Policy
              </h2>

              <div className="vdr-ed-guidelines-grid">
                <div className="vdr-ed-guideline">
                  <span className="vdr-ed-guideline-num">01</span>
                  <h3>12-Hour Slot Duration</h3>
                  <p>
                    All stays are scheduled in <strong>12-hour intervals</strong> in Asia/Kolkata time. A 15-minute inventory hold reserves your room or hall beds while checkout completes.
                  </p>
                </div>

                <div className="vdr-ed-guideline">
                  <span className="vdr-ed-guideline-num">02</span>
                  <h3>Owner Verification Call</h3>
                  <p>
                    After payment, your reservation moves to <strong>Paid — awaiting owner confirmation</strong>. The property owner will call you shortly to confirm arrival and gate instructions.
                  </p>
                </div>

                <div className="vdr-ed-guideline">
                  <span className="vdr-ed-guideline-num">03</span>
                  <h3>Cancellation Policy</h3>
                  <p>
                    Pending reservations may be cancelled by the verified guest prior to owner confirmation. Once confirmed by the owner, reservations cannot be cancelled, transferred, or refunded.
                  </p>
                </div>

                <div className="vdr-ed-guideline">
                  <span className="vdr-ed-guideline-num">04</span>
                  <h3>Government Photo ID</h3>
                  <p>
                    Every adult guest checking in must carry a valid government-issued photo ID (Aadhaar, Driving Licence, or Voter ID) for physical register verification.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Proximity, Directions & Concierge */}
        <section id="location" className="vdr-ed-sheet vdr-ed-sheet--warm" style={{ paddingTop: '1.5rem' }}>
          <div className="vdr-ed-inner">
            <div className="vdr-ed-section-head">
              <div>
                <span className="vdr-ed-eyebrow">Sacred Destination</span>
                <h2 className="vdr-ed-section-title">
                  <VdrReveal>Walking distance to the shrine</VdrReveal>
                </h2>
                <p className="vdr-ed-section-sub">
                  Located just 200 meters from Sri Venkateswara Swamy Temple in Vadapalli. Reach us directly for route guidance or early arrival questions.
                </p>
              </div>
            </div>

            <div className="vdr-ed-location-card">
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--font-serif)',
                    fontSize: '1.65rem',
                    color: 'var(--vdr-brown)',
                    margin: '0 0 0.65rem',
                    fontWeight: 600
                  }}
                >
                  {propertyInfo.propertyName}
                </h3>
                <p
                  style={{
                    color: 'var(--vdr-muted)',
                    fontSize: '0.94rem',
                    lineHeight: 1.7,
                    margin: '0 0 1.6rem'
                  }}
                >
                  {propertyInfo.address}
                  <br />
                  Reach Sri Venkateswara Swamy Temple within 3 minutes on foot for Suprabhata Seva and Sarva Darshanam.
                </p>

                <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
                  <a
                    href={propertyInfo.mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="vdr-btn vdr-btn--secondary"
                  >
                    <MapPin size={15} aria-hidden="true" />
                    Open Pin in Google Maps
                  </a>
                  {propertyInfo.phones.map((ph) => (
                    <a
                      key={ph.e164}
                      href={ph.telHref}
                      className="vdr-btn"
                    >
                      Call for directions ({ph.display})
                    </a>
                  ))}
                  <a
                    href={getWhatsappUrl('Namaste, I need assistance with Venkata Durga Rooms (VDR) Vadapalli accommodation.')}
                    target="_blank"
                    rel="noreferrer"
                    className="vdr-btn vdr-btn--gold"
                  >
                    WhatsApp ({propertyInfo.whatsappDisplay})
                  </a>
                </div>
              </div>

              <div className="vdr-ed-location-landmark">
                <div
                  style={{
                    width: '52px',
                    height: '52px',
                    borderRadius: '16px',
                    backgroundColor: 'rgba(165, 138, 92, 0.14)',
                    color: 'var(--vdr-brown)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '0.85rem'
                  }}
                >
                  <MapPin size={24} aria-hidden="true" />
                </div>
                <h4
                  style={{
                    margin: 0,
                    fontFamily: 'var(--font-serif)',
                    fontSize: '1.3rem',
                    color: 'var(--vdr-brown)'
                  }}
                >
                  Temple Landmark
                </h4>
                <p
                  style={{
                    margin: '0.5rem 0 0',
                    fontSize: '0.86rem',
                    color: 'var(--vdr-muted)',
                    lineHeight: 1.55
                  }}
                >
                  200 meters from Temple Car Street &amp; Rajagopuram approach road, Vadapalli, Andhra Pradesh.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 9. Interactive Closing Garden featuring Sri Venkateswara Swamy GLB */}
        {isClientMounted && (
          <Suspense
            fallback={
              <section className="vdr-garden" aria-label="Sacred garden loading">
                <div className="vdr-garden__stage">
                  <div className="vdr-garden__fallback">
                    <img
                      src="/images/swami-garden-fallback.webp"
                      alt="Sri Venkateswara Swamy"
                      width={360}
                      height={430}
                      loading="lazy"
                      className="vdr-garden__fallback-img"
                    />
                  </div>
                </div>
              </section>
            }
          >
            <ClosingSwamiGarden />
          </Suspense>
        )}

        {/* 10. Shared Rounded Editorial Footer */}
        <SiteFooter activeFilters={activeFilters} />
      </div>
    </div>
  );
};

export default Home;
