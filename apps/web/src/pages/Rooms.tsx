import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { DEFAULT_ACCOMMODATIONS } from '../data/accommodations';
import type { AccommodationItem } from '../data/accommodations';
import { API_BASE } from '../utils/api';

const Rooms = () => {
  // Initialize immediately with authentic sanctuary accommodations for instant 0ms rendering
  const [accommodations, setAccommodations] = useState<AccommodationItem[]>(DEFAULT_ACCOMMODATIONS);
  const [loading, setLoading] = useState(false);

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
        // Silent fallback: keep DEFAULT_ACCOMMODATIONS so user is never blocked
        if (err.name !== 'AbortError') {
          console.warn("Using offline sanctuary accommodations fallback:", err.message);
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
        setLoading(false);
      });

    return () => {
      controller.abort();
      clearTimeout(timeoutId);
    };
  }, []);

  return (
    <section className="animate-fade-in" style={{ padding: '5rem 1.5rem 6rem 1.5rem', maxWidth: '1240px', margin: '0 auto' }}>
      <div style={{ textAlign: 'center', marginBottom: '4.5rem' }}>
        <span className="editorial-eyebrow">The Residences</span>
        <h1 style={{ fontSize: 'clamp(2.4rem, 4vw, 3.2rem)', color: 'var(--color-primary)', margin: '0.4rem 0 1rem 0', fontWeight: 500 }}>
          Sanctuary Accommodations
        </h1>
        <div className="luxury-divider"><span>❖</span></div>
        <p style={{ fontSize: '1.05rem', color: 'var(--text-muted)', maxWidth: '640px', margin: '0 auto', lineHeight: 1.7, fontWeight: 300 }}>
          Thoughtfully appointed accommodations located 200 meters from Sri Venkateswara Swamy Temple. Choose from private suites or clean individual hall beds.
        </p>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '4rem 0', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: '0.85rem', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Loading sanctuary residences...</div>
        </div>
      ) : (
        <div className="grid-auto-fit">
          {accommodations.map((acc) => {
            const isHall = acc.type === 'HALL';
            return (
              <div
                key={acc._id}
                className={`card ${isHall ? 'card-gold-accent' : 'card-primary-accent'}`}
                style={{ display: 'flex', flexDirection: 'column' }}
              >
                {/* Visual Header Banner */}
                <div
                  style={{
                    height: '180px',
                    backgroundColor: 'var(--bg-sandstone-light)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderBottom: '1px solid var(--border-color)',
                    padding: '1.5rem',
                    textAlign: 'center'
                  }}
                >
                  <div style={{ fontSize: '2.5rem', marginBottom: '0.4rem' }}>
                    {isHall ? '🛌' : '🛏️'}
                  </div>
                  <span style={{ fontSize: '0.72rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--color-olive)', fontWeight: 500 }}>
                    {isHall ? 'Community Lodging' : 'Private Suite'}
                  </span>
                </div>

                <div style={{ padding: '2.25rem 2rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                    <h2 style={{ margin: 0, fontSize: '1.45rem', color: 'var(--color-primary)', fontWeight: 500 }}>
                      {acc.name}
                    </h2>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ fontSize: '1.45rem', fontWeight: 600, color: 'var(--color-primary)', fontFamily: 'var(--font-serif)' }}>
                        ₹{acc.pricePerDay}
                      </span>
                      <small style={{ color: 'var(--text-muted)', fontSize: '0.74rem', display: 'block', letterSpacing: '0.04em' }}>
                        {isHall ? 'per bed / 12h' : '/ 12 hours'}
                      </small>
                    </div>
                  </div>

                  <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', lineHeight: 1.65, marginBottom: '1.5rem', flex: 1 }}>
                    {acc.description}
                  </p>

                  <div style={{ backgroundColor: 'var(--bg-sandstone-light)', padding: '1rem 1.25rem', borderRadius: 'var(--radius-sm)', marginBottom: '1.75rem', fontSize: '0.84rem', lineHeight: 1.6 }}>
                    {!isHall ? (
                      <>
                        <div style={{ margin: '0.25rem 0' }}>👥 <strong>Capacity:</strong> Max {acc.capacity.adults} Adults & up to {acc.capacity.children} children (&lt;15)</div>
                        <div style={{ margin: '0.25rem 0' }}>🚿 <strong>Bathroom:</strong> Attached private {acc.bathroomType.toLowerCase()} bathroom with geyser</div>
                        <div style={{ margin: '0.25rem 0' }}>⚡ <strong>Amenities:</strong> Power backup, ceiling fan, purified RO water</div>
                      </>
                    ) : (
                      <>
                        <div style={{ margin: '0.25rem 0' }}>🛏️ <strong>Beds:</strong> {acc.capacity.adults} Individual single cots bookable independently</div>
                        <div style={{ margin: '0.25rem 0' }}>🚿 <strong>Bathroom:</strong> Clean shared {acc.bathroomType.toLowerCase()} bathroom</div>
                        <div style={{ margin: '0.25rem 0' }}>⚡ <strong>Amenities:</strong> Mobile charging points, ceiling fans</div>
                      </>
                    )}
                  </div>

                  <Link
                    to={`/book/${acc._id}`}
                    className={`btn ${isHall ? 'btn-gold' : 'btn-primary'}`}
                    style={{ width: '100%' }}
                  >
                    {isHall ? 'Select Hall Beds' : 'Reserve Room'}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Verified Inventory Notice */}
      <div style={{ marginTop: '3.5rem', padding: '1.5rem', backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
        📌 <strong>Authentic Property Capacity:</strong> Vadapalli Sanctuary offers exactly 2 private rooms (Room 1 and Room 2) and 1 community hall with 5 individual beds. There are no other accommodations on the property.
      </div>
    </section>
  );
};

export default Rooms;
