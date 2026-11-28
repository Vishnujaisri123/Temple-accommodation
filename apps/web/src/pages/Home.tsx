import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  DateTimeAvailabilitySelector
} from '../components/booking/DateTimeAvailabilitySelector';
import type { AvailabilityData } from '../components/booking/DateTimeAvailabilitySelector';
import { toKolkataIsoString } from '../utils/dateTime';

gsap.registerPlugin(ScrollTrigger);

const CinematicTempleJourney = lazy(() => import('../components/3d/CinematicTempleJourney'));

const JourneyPlaceholder: React.FC = () => (
  <div
    style={{
      width: '100%',
      height: '100vh',
      backgroundColor: '#1A1715',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#F7F4ED',
      padding: '2rem',
      textAlign: 'center'
    }}
  >
    <div
      style={{
        width: '40px',
        height: '40px',
        border: '2px solid rgba(165, 138, 92, 0.3)',
        borderTop: '2px solid #A58A5C',
        borderRadius: '50%',
        animation: 'spin 1.2s linear infinite',
        marginBottom: '1.25rem'
      }}
    />
    <style>{`
      @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    `}</style>
    <div style={{ fontFamily: 'var(--font-telugu)', color: '#A58A5C', fontSize: '1.15rem', marginBottom: '0.4rem' }}>
      వాడపల్లి శ్రీ వేంకటేశ్వర స్వామి సన్నిధి
    </div>
    <div style={{ fontSize: '0.88rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: '#E8DFD0' }}>
      Preparing Virtual Temple Journey
    </div>
  </div>
);

const Home: React.FC = () => {
  // Quick date selector state (Asia/Kolkata)
  const [quickCheckInDate, setQuickCheckInDate] = useState('');
  const [quickCheckInTime, setQuickCheckInTime] = useState('');
  const [quickDurationHours, setQuickDurationHours] = useState(12);
  const [selectedAccType, setSelectedAccType] = useState<'ALL' | 'PRIVATE_ROOM' | 'HALL'>('ALL');
  const [homeAvailability, setHomeAvailability] = useState<AvailabilityData | null>(null);

  const { homeCheckInIso, homeCheckOutIso } = useMemo(() => {
    if (!quickCheckInDate || !quickCheckInTime) return { homeCheckInIso: '', homeCheckOutIso: '' };
    const inIso = toKolkataIsoString(quickCheckInDate, quickCheckInTime);
    const inD = new Date(inIso);
    const outD = new Date(inD.getTime() + quickDurationHours * 60 * 60 * 1000);
    return {
      homeCheckInIso: inIso,
      homeCheckOutIso: outD.toISOString()
    };
  }, [quickCheckInDate, quickCheckInTime, quickDurationHours]);

  // GSAP Smooth ScrollTrigger Reveals for Below-the-Hero Sections
  useEffect(() => {
    const ctx = gsap.context(() => {
      // 1. Editorial Prologue Reveal
      gsap.fromTo(
        '#editorial-prologue',
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 1.0,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#editorial-prologue',
            start: 'top 85%',
            toggleActions: 'play none none none'
          }
        }
      );

      // 2. Date Selector card reveal
      gsap.fromTo(
        '#date-selector',
        { opacity: 0, y: 35 },
        {
          opacity: 1,
          y: 0,
          duration: 1.0,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#date-selector',
            start: 'top 88%',
            toggleActions: 'play none none none'
          }
        }
      );

      // 3. Accommodation Cards staggered glide-in
      gsap.fromTo(
        '#rooms .card',
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 0.85,
          stagger: 0.15,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#rooms',
            start: 'top 82%',
            toggleActions: 'play none none none'
          }
        }
      );

      // 4. Facilities Grid items
      gsap.fromTo(
        '#facilities-grid > div',
        { opacity: 0, y: 25 },
        {
          opacity: 1,
          y: 0,
          duration: 0.75,
          stagger: 0.1,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#facilities',
            start: 'top 82%',
            toggleActions: 'play none none none'
          }
        }
      );

      // 5. Guidelines Card
      gsap.fromTo(
        '#guidelines-card',
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 0.85,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#guidelines-card',
            start: 'top 85%',
            toggleActions: 'play none none none'
          }
        }
      );

      // 6. Location Section Card
      gsap.fromTo(
        '#location .card',
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 0.85,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: '#location',
            start: 'top 82%',
            toggleActions: 'play none none none'
          }
        }
      );
    });

    return () => ctx.revert();
  }, []);

  return (
    <div className="animate-fade-in" style={{ backgroundColor: 'var(--bg-main)' }}>
      {/* 1. Full-Screen Cinematic 3D Temple & Sanctum Darshan Scroll Journey (Strictly Preserved) */}
      <Suspense fallback={<JourneyPlaceholder />}>
        <CinematicTempleJourney />
      </Suspense>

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
          A tranquil sanctuary steps from Sri Venkateswara Swamy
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
          Nestled along the verdant banks of the sacred Godavari in Andhra Pradesh, Vadapalli is an ancient cradle of divine grace. Known affectionately as Chinna Tirupathi, devotees travel far to offer seven pradakshinas to Lord Venkateswara. Our quiet accommodation provides a peaceful haven just 200 meters from the temple gopuram—enabling an unhurried morning snanam and serene Suprabhata Seva.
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
              Steps from the temple car street and entrance arch for effortless seva visits.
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
              Structured around morning and evening darshan schedules for maximum devotee value.
            </p>
          </div>

          <div>
            <div style={{ fontFamily: 'var(--font-serif)', fontSize: '2.2rem', color: 'var(--color-secondary)', fontWeight: 500, lineHeight: 1 }}>
              2 Suites • 5 Beds
            </div>
            <div style={{ fontSize: '0.78rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--text-main)', marginTop: '0.5rem', fontWeight: 500 }}>
              Peaceful Scale
            </div>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.35rem', lineHeight: 1.5 }}>
              An intimate property free from commercial hotel crowds and noise.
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
              <span className="editorial-eyebrow">Availability & Schedule</span>
              <h3 style={{ fontSize: '1.65rem', margin: '0.35rem 0 0 0', color: 'var(--color-primary)', fontWeight: 500 }}>
                Select Your Pilgrimage Timing
              </h3>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', color: 'var(--color-olive)' }}>
              <span>🕒</span> Stays billed in convenient 12-hour slots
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
              <label style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 500 }}>
                Filter Preference:
              </label>
              <select
                className="input-field"
                value={selectedAccType}
                onChange={(e) => setSelectedAccType(e.target.value as any)}
                style={{ padding: '0.45rem 0.85rem', fontSize: '0.85rem', width: 'auto' }}
              >
                <option value="ALL">All Accommodations</option>
                <option value="PRIVATE_ROOM">Private Suites (Room 1 & 2)</option>
                <option value="HALL">Devotee Hall (5 Beds)</option>
              </select>
            </div>

            <div>
              <Link
                to={
                  quickCheckInDate && quickCheckInTime
                    ? `/book${selectedAccType === 'HALL' ? '/hall' : ''}?checkIn=${encodeURIComponent(homeCheckInIso)}&checkOut=${encodeURIComponent(homeCheckOutIso)}`
                    : '/rooms'
                }
                className="btn btn-primary"
                style={{
                  padding: '0.75rem 2rem',
                  fontSize: '0.82rem',
                  letterSpacing: '0.12em',
                  opacity: homeAvailability?.allUnavailable ? 0.5 : 1,
                  pointerEvents: homeAvailability?.allUnavailable ? 'none' : 'auto'
                }}
              >
                {homeAvailability?.allUnavailable
                  ? 'Slot Fully Booked'
                  : quickCheckInDate && quickCheckInTime
                  ? 'Reserve Selected Slot →'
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
            Curated private suites and clean individual hall beds designed for devotional peace, clean linen, and family rest.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: '2.5rem' }}>
          
          {/* Card 1: Room 1 */}
          <div className="card card-primary-accent" style={{ display: 'flex', flexDirection: 'column' }}>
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
                Spacious and quiet private room with an attached western bathroom, clean linen, ample ventilation, and private entry. Ideal for couples or small families visiting for darshan.
              </p>

              <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6, flex: 1 }}>
                <div style={{ margin: '0.3rem 0' }}>👥 <strong>Capacity:</strong> Max 2 Adults & up to 2 Children (below 15)</div>
                <div style={{ margin: '0.3rem 0' }}>🚿 <strong>Bathroom:</strong> Attached private western bathroom with geyser</div>
                <div style={{ margin: '0.3rem 0' }}>⚡ <strong>Amenities:</strong> Power backup, ceiling fan, purified drinking water</div>
              </div>

              <Link to="/book/room1" className="btn btn-primary" style={{ width: '100%' }}>
                Reserve Room 1
              </Link>
            </div>
          </div>

          {/* Card 2: Room 2 */}
          <div className="card card-primary-accent" style={{ display: 'flex', flexDirection: 'column' }}>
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
                Peaceful private suite featuring attached private bathroom, fresh bedding, and serene ambience. Designed for complete family privacy and spiritual rest.
              </p>

              <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6, flex: 1 }}>
                <div style={{ margin: '0.3rem 0' }}>👥 <strong>Capacity:</strong> Max 2 Adults & up to 2 Children (below 15)</div>
                <div style={{ margin: '0.3rem 0' }}>🚿 <strong>Bathroom:</strong> Attached private western bathroom with geyser</div>
                <div style={{ margin: '0.3rem 0' }}>⚡ <strong>Amenities:</strong> Power backup, ceiling fan, clean towels & sheets</div>
              </div>

              <Link to="/book/room2" className="btn btn-primary" style={{ width: '100%' }}>
                Reserve Room 2
              </Link>
            </div>
          </div>

          {/* Card 3: Devotee Hall (5 Individual Beds) */}
          <div className="card card-gold-accent" style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '2rem 1.75rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                <div>
                  <span style={{ fontSize: '0.75rem', letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--color-secondary)' }}>
                    Community Lodging
                  </span>
                  <h3 style={{ fontSize: '1.45rem', margin: '0.2rem 0 0 0', color: 'var(--color-primary)' }}>
                    Devotee Hall
                  </h3>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-secondary)', fontFamily: 'var(--font-serif)' }}>₹300</span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', letterSpacing: '0.04em' }}>per bed / 12 hours</span>
                </div>
              </div>

              <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.65, marginBottom: '1.5rem' }}>
                Clean, airy community hall offering 5 independently bookable single cots with comfortable mattresses. Perfect for solo pilgrims, seva volunteers, or small groups.
              </p>

              <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6, flex: 1 }}>
                <div style={{ margin: '0.3rem 0' }}>🛏️ <strong>Beds:</strong> 5 Single cots (Bed #1 to #5) bookable individually</div>
                <div style={{ margin: '0.3rem 0' }}>🚿 <strong>Bathroom:</strong> Clean shared normal bathroom facility</div>
                <div style={{ margin: '0.3rem 0' }}>⚡ <strong>Amenities:</strong> Personal charging points, ceiling fans</div>
              </div>

              <Link to="/book/hall" className="btn btn-gold" style={{ width: '100%' }}>
                Select Hall Beds
              </Link>
            </div>
          </div>

        </div>

        {/* Authentic Property Disclosure */}
        <div style={{ marginTop: '2rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          📌 <em>Notice: We offer Room 1, Room 2, and the 5-Bed Hall only. There are no other room categories on this property.</em>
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
                Automatic inverter backup ensuring uninterrupted light and fans during regional electrical cuts.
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
            Pilgrimage Stay Guidelines & Verification Policy
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '2rem', fontSize: '0.88rem', color: 'var(--text-main)', lineHeight: 1.65 }}>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>1. Slot Duration & Scheduling</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                All bookings operate in <strong>12-hour intervals</strong>. Please specify your exact arrival and departure times so our staff can prepare your room prior to check-in.
              </p>
            </div>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>2. Owner Verification Call</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Upon completing payment or submitting your booking reference, the property owner will personally contact you via mobile phone to confirm your arrival.
              </p>
            </div>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>3. Non-Cancellation Policy</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Once verified and marked as <strong>CONFIRMED</strong> by the property owner, the reserved slot is locked and cannot be cancelled or refunded.
              </p>
            </div>
            <div>
              <h4 style={{ color: 'var(--color-primary)', fontSize: '0.98rem', marginBottom: '0.4rem' }}>4. Government Photo ID</h4>
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                Every adult devotee checking in must carry a valid government-issued photo ID (Aadhaar or Voter ID) for physical register entry.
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '2.5rem', alignItems: 'center' }}>
              <div>
                <span className="editorial-eyebrow">Sanctuary Address</span>
                <h3 style={{ fontSize: '1.4rem', color: 'var(--color-primary)', margin: '0.35rem 0 0.85rem 0', fontWeight: 500 }}>
                  Sri Venkateswara Swamy Sannidhi
                </h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', lineHeight: 1.7, marginBottom: '1.75rem' }}>
                  Vadapalli, Dr. B.R. Ambedkar Konaseema District, Andhra Pradesh 533237.<br />
                  Devotees can easily reach the temple within 3 minutes on foot for Suprabhata Seva and Sarva Darshanam without requiring autos or local transport.
                </p>
                <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                  <a
                    href="https://maps.google.com/?q=Vadapalli+Venkateswara+Swamy+Temple"
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '0.65rem 1.4rem' }}
                  >
                    🗺️ Open in Google Maps
                  </a>
                  <a
                    href="tel:918555085539"
                    className="btn btn-primary"
                    style={{ fontSize: '0.8rem', padding: '0.65rem 1.4rem' }}
                  >
                    📞 Route Directions
                  </a>
                </div>
              </div>

              <div style={{ textAlign: 'center', backgroundColor: 'var(--bg-sandstone-light)', padding: '2rem 1.5rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📍</div>
                <h4 style={{ margin: 0, color: 'var(--color-primary)', fontSize: '1.1rem', fontWeight: 500 }}>Location Landmark</h4>
                <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  Temple Car Street / Main Gopuram approach road, Vadapalli.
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
          Our property manager is available to assist with your slot scheduling, family requirements, or arrival guidance.
        </p>

        <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <a
            href="tel:918555085539"
            className="btn btn-primary"
            style={{ padding: '0.85rem 1.85rem', fontSize: '0.85rem' }}
          >
            📞 Call +91 85550 85539
          </a>
          <a
            href="https://wa.me/918555085539?text=Namaste,%20I%20need%20assistance%20with%20Vadapalli%20Temple%20Accommodation."
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary"
            style={{
              padding: '0.85rem 1.85rem',
              fontSize: '0.85rem'
            }}
          >
            💬 WhatsApp Inquiries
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
              Vadapalli Sanctuary
            </h3>
            <p style={{ color: '#A39D94', fontSize: '0.85rem', margin: '0.5rem 0 0 0', lineHeight: 1.6, fontWeight: 300 }}>
              Dedicated to devotional peace, pilgrimage rest, and clean accommodations 200 meters from Sri Venkateswara Swamy Temple.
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
                <Link to="/status" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Reservation Status</Link>
                <Link to="/contact" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Contact & Location</Link>
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.75rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: '#A58A5C', marginBottom: '0.85rem', fontWeight: 500 }}>
                Reservations
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.85rem' }}>
                <Link to="/book/room1" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Private Room 1</Link>
                <Link to="/book/room2" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Private Room 2</Link>
                <Link to="/book/hall" style={{ color: '#E8DFD0', transition: 'color 0.2s' }}>Devotee Hall (5 Beds)</Link>
              </div>
            </div>
          </div>
        </div>

        <div style={{ maxWidth: '1240px', margin: '3rem auto 0 auto', paddingTop: '1.5rem', borderTop: '1px solid rgba(232, 223, 208, 0.12)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', fontSize: '0.75rem', color: '#8A847C' }}>
          <div>
            © {new Date().getFullYear()} Vadapalli Sanctuary. Dedicated to Pilgrim Well-being.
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
