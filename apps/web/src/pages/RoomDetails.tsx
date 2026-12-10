import React, { useEffect, useState } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_ACCOMMODATIONS,
  getUnitPhotoSet,
  mergeLiveAccommodations,
  type AccommodationItem
} from '../data/accommodations';
import { API_BASE } from '../utils/api';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
import {
  resolveAccommodationByParam,
  parseFiltersFromSearchParams,
  getCanonicalBookingPath
} from '../utils/bookingFilters';

const RoomDetails: React.FC = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const filters = parseFiltersFromSearchParams(searchParams);
  const [accommodations, setAccommodations] = useState<AccommodationItem[]>(DEFAULT_ACCOMMODATIONS);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_BASE}/accommodations`, { signal: controller.signal })
      .then((res) => res.json())
      .then((json) => {
        if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
          setAccommodations(mergeLiveAccommodations(json.data as AccommodationItem[]));
        }
      })
      .catch(() => {
        // Preserve static defaults gracefully during offline/SSR fallback
      });
    return () => controller.abort();
  }, []);

  const unit = resolveAccommodationByParam(accommodations, id) || accommodations[0];
  const isHall = unit.type === 'HALL';
  const isMini = /room\s*3|mini/i.test(unit.name);
  const bookingUrl = getCanonicalBookingPath(unit, filters);
  const photoSet = getUnitPhotoSet(unit);

  return (
    <section className="animate-fade-in" style={{ padding: '4.5rem 1.5rem 6rem', maxWidth: '980px', margin: '0 auto' }}>
      <div style={{ marginBottom: '2rem' }}>
        <Link to="/rooms" style={{ fontSize: '0.82rem', letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
          ← Back to All Vadapalli Rooms
        </Link>
      </div>

      <div className="card" style={{ backgroundColor: '#FFFFFF', border: '1px solid var(--border-color)' }}>
        <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', overflow: 'hidden', borderBottom: '1px solid var(--border-color)' }}>
          <img
            src={photoSet.primary.src1200}
            srcSet={`${photoSet.primary.src640} 640w, ${photoSet.primary.src1200} 1200w`}
            sizes="(max-width: 768px) 100vw, 980px"
            width={photoSet.primary.width}
            height={photoSet.primary.height}
            alt={photoSet.primary.alt}
            loading="eager"
            fetchPriority="high"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        </div>

        <div style={{ padding: '2.5rem 2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
            <div>
              <span className="editorial-eyebrow">
                {isHall
                  ? 'Community Lodging • 5 Individual Beds'
                  : isMini
                    ? 'Compact Private Room • Shared Bath'
                    : 'Private Suite • Attached Western Bath'}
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
                {isHall
                  ? '5 Individual Single Beds'
                  : unit.capacity.children > 0
                    ? `Max ${unit.capacity.adults} Adults + ${unit.capacity.children} Kids (<15)`
                    : `Max ${unit.capacity.adults} Adults`}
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

          {/* Complimentary Prasadam Inclusion */}
          <div style={{ marginBottom: '2rem' }}>
            <PrasadamHighlight unit={unit} mode="card" />
          </div>

          {unit.amenities && unit.amenities.length > 0 && (
            <div style={{ marginBottom: '2.25rem' }}>
              <h2 style={{ fontSize: '1.15rem', color: 'var(--color-primary)', marginBottom: '0.75rem' }}>Verified Room &amp; Facility Details</h2>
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

          {/* Gallery Images (e.g., Shared Bathroom for Room 3 Mini & Devotee Hall — never used as main cover) */}
          {photoSet.gallery.length > 0 && (
            <div style={{ marginBottom: '2.25rem' }}>
              <h2 style={{ fontSize: '1.15rem', color: 'var(--color-primary)', marginBottom: '0.75rem' }}>
                Facility Gallery
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                {photoSet.gallery.map((gal) => (
                  <figure
                    key={gal.src1200}
                    style={{
                      margin: 0,
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      overflow: 'hidden',
                      backgroundColor: '#FAF8F5'
                    }}
                  >
                    <img
                      src={gal.src1200}
                      srcSet={`${gal.src640} 640w, ${gal.src1200} 1200w`}
                      sizes="(max-width: 768px) 100vw, 440px"
                      width={gal.width}
                      height={gal.height}
                      alt={gal.alt}
                      loading="lazy"
                      decoding="async"
                      style={{ width: '100%', height: 'auto', aspectRatio: '16 / 9', objectFit: 'cover', display: 'block' }}
                    />
                    {gal.caption && (
                      <figcaption style={{ padding: '0.6rem 0.85rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                        {gal.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            <Link to={bookingUrl} className={`btn ${isHall ? 'btn-gold' : 'btn-primary'}`} style={{ flex: '1 1 240px' }}>
              {isHall ? 'Select Hall Beds & Reserve' : `Book ${unit.name}`}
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
