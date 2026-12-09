import React from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { DEFAULT_ACCOMMODATIONS } from '../data/accommodations';
import {
  resolveAccommodationByParam,
  parseFiltersFromSearchParams,
  getCanonicalBookingPath
} from '../utils/bookingFilters';

const RoomDetails: React.FC = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const filters = parseFiltersFromSearchParams(searchParams);

  const unit = resolveAccommodationByParam(DEFAULT_ACCOMMODATIONS, id) || DEFAULT_ACCOMMODATIONS[0];
  const isHall = unit.type === 'HALL';
  const bookingUrl = getCanonicalBookingPath(unit, filters);
  const photo = unit.images?.[0] || '/hero-bg.jpg';

  return (
    <section className="animate-fade-in" style={{ padding: '4.5rem 1.5rem 6rem', maxWidth: '980px', margin: '0 auto' }}>
      <div style={{ marginBottom: '2rem' }}>
        <Link to="/rooms" style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
          ← Back to All Vadapalli Rooms
        </Link>
      </div>

      <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)' }}>
        <img
          src={photo}
          alt={`${unit.name} at Venkata Durga Rooms (VDR) near Sri Venkateswara Swamy Temple`}
          style={{ width: '100%', maxHeight: '360px', objectFit: 'cover', borderBottom: '1px solid var(--border-color)' }}
        />

        <div style={{ padding: '2.5rem 2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
            <div>
              <span className="editorial-eyebrow">
                {isHall ? 'Community Lodging • 5 Beds' : 'Private Suite • Attached Western Bath'}
              </span>
              <h1 style={{ fontSize: 'clamp(2rem, 4vw, 2.75rem)', color: 'var(--color-primary)', margin: '0.35rem 0 0 0', fontWeight: 500 }}>
                {unit.name}
              </h1>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div style={{ fontFamily: 'var(--font-serif)', fontSize: '2rem', fontWeight: 600, color: 'var(--color-primary)' }}>
                ₹{unit.pricePerDay}
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                {isHall ? 'per bed / 12-hour slot' : 'per 12-hour slot'}
              </div>
            </div>
          </div>

          <p style={{ fontSize: '1rem', color: 'var(--text-muted)', lineHeight: 1.75, marginBottom: '2rem' }}>
            {unit.description}
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '2.25rem' }}>
            <div style={{ padding: '1rem', backgroundColor: 'var(--bg-sandstone-light)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>Capacity</div>
              <strong style={{ color: 'var(--color-primary)' }}>
                {isHall ? '5 Individual Single Beds' : `Max ${unit.capacity.adults} Adults + ${unit.capacity.children} Kids (<15)`}
              </strong>
            </div>
            <div style={{ padding: '1rem', backgroundColor: 'var(--bg-sandstone-light)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>Distance to Temple</div>
              <strong style={{ color: 'var(--color-primary)' }}>200 Meters (3-Min Walk)</strong>
            </div>
            <div style={{ padding: '1rem', backgroundColor: 'var(--bg-sandstone-light)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>Bathroom</div>
              <strong style={{ color: 'var(--color-primary)' }}>{unit.bathroomType}</strong>
            </div>
          </div>

          {unit.amenities && unit.amenities.length > 0 && (
            <div style={{ marginBottom: '2.25rem' }}>
              <h2 style={{ fontSize: '1.15rem', color: 'var(--color-primary)', marginBottom: '0.75rem' }}>Included Pilgrim Comforts</h2>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {unit.amenities.map(item => (
                  <span
                    key={item}
                    style={{
                      padding: '0.35rem 0.75rem',
                      backgroundColor: '#FAF8F5',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '0.82rem',
                      color: 'var(--text-main)'
                    }}
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            <Link to={bookingUrl} className={`btn ${isHall ? 'btn-gold' : 'btn-primary'}`} style={{ flex: '1 1 240px' }}>
              {isHall ? 'Select Hall Beds & Reserve' : `Reserve ${unit.name}`}
            </Link>
            <Link to="/contact" className="btn btn-secondary" style={{ flex: '1 1 180px' }}>
              Directions &amp; Contact
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};

export default RoomDetails;
