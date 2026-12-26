import React, { useEffect, useState } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, MapPin, MessageCircle, Phone } from 'lucide-react';
import {
  DEFAULT_ACCOMMODATIONS,
  getUnitPhotoSet,
  mergeLiveAccommodations,
  type AccommodationItem
} from '../data/accommodations';
import { API_BASE } from '../utils/api';
import { PrasadamHighlight } from '../components/common/PrasadamHighlight';
import { SiteFooter } from '../components/common/SiteFooter';
import { usePropertyInfo } from '../hooks/usePropertyInfo';
import { getWhatsappUrl } from '../config/siteConfig';
import {
  resolveAccommodationByParam,
  parseFiltersFromSearchParams,
  buildFilterQueryString,
  getCanonicalBookingPath
} from '../utils/bookingFilters';

const RoomDetails: React.FC = () => {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const filters = parseFiltersFromSearchParams(searchParams);
  const filterQs = buildFilterQueryString(filters);
  const propertyInfo = usePropertyInfo();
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
  const whatsappUrl = getWhatsappUrl(
    `Namaste, I would like to inquire about ${unit.name} at Venkata Durga Rooms (VDR), Vadapalli.`
  );
  const photoSet = getUnitPhotoSet(unit);

  return (
    <div className="vdr-ed-scope" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'clip' }}>
      <section className="vdr-ed-page animate-fade-in">
        <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <Link to={`/rooms${filterQs}`} className="vdr-ed-text-link">
            <ArrowLeft size={15} aria-hidden="true" />
            Back to All Vadapalli Rooms
          </Link>
          <Link to={`/rooms${filterQs}#compare-rooms`} style={{ fontSize: '0.8rem', color: 'var(--vdr-muted)', textDecoration: 'none' }}>
            Compare all rooms &amp; rates →
          </Link>
        </div>

        <div className="vdr-ed-detail-layout">
          {/* Left: Large Photography, Story, Amenities & Gallery */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem', minWidth: 0 }}>
            <div className="vdr-detail-preview-col">
              <div className="vdr-ed-detail-photo">
                <img
                  src={photoSet.primary.src1200}
                  srcSet={`${photoSet.primary.src640} 640w, ${photoSet.primary.src1200} 1200w`}
                  sizes="(max-width: 900px) 100vw, 760px"
                  width={photoSet.primary.width}
                  height={photoSet.primary.height}
                  alt={photoSet.primary.alt}
                  loading="eager"
                  fetchPriority="high"
                />
              </div>

              <div
                className="vdr-preview-actions"
                data-testid="room-preview-actions"
                aria-label={`Actions for ${unit.name}`}
              >
                <Link
                  to={bookingUrl}
                  className="vdr-btn"
                  aria-label={`Book Room — ${unit.name}`}
                >
                  Book Room
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="vdr-btn vdr-btn--secondary"
                  aria-label={`Inquire about ${unit.name} on WhatsApp`}
                >
                  <MessageCircle size={15} aria-hidden="true" />
                  WhatsApp
                </a>
              </div>
            </div>

            <div className="vdr-ed-panel">
              <span className="vdr-ed-eyebrow">
                {isHall
                  ? 'Community Lodging • 5 Individual Beds'
                  : isMini
                    ? 'Compact Private Room • Shared Bath'
                    : 'Private Suite • Attached Western Bath'}
              </span>
              <h1
                style={{
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(2.1rem, 4vw, 3rem)',
                  color: 'var(--vdr-brown)',
                  margin: '0.45rem 0 0.85rem',
                  fontWeight: 500,
                  lineHeight: 1.08
                }}
              >
                {unit.name}
              </h1>
              <p style={{ fontSize: '1rem', color: 'var(--vdr-muted)', lineHeight: 1.75, margin: '0 0 1.75rem', fontWeight: 300 }}>
                {unit.description}
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.85rem', marginBottom: '1.75rem' }}>
                <div style={{ padding: '1rem 1.1rem', backgroundColor: 'var(--vdr-ivory)', borderRadius: '16px', border: '1px solid var(--vdr-sand)' }}>
                  <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--vdr-gold)', fontWeight: 600 }}>Capacity</div>
                  <strong style={{ color: 'var(--vdr-brown)', display: 'block', marginTop: '0.25rem' }}>
                    {isHall
                      ? '5 Individual Single Beds'
                      : unit.capacity.children > 0
                        ? `Max ${unit.capacity.adults} Adults + ${unit.capacity.children} Kids (<15)`
                        : `Max ${unit.capacity.adults} Adults`}
                  </strong>
                </div>
                <div style={{ padding: '1rem 1.1rem', backgroundColor: 'var(--vdr-ivory)', borderRadius: '16px', border: '1px solid var(--vdr-sand)' }}>
                  <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--vdr-gold)', fontWeight: 600 }}>Temple Walk</div>
                  <strong style={{ color: 'var(--vdr-brown)', display: 'block', marginTop: '0.25rem' }}>200 Meters (3-Min Walk)</strong>
                </div>
                <div style={{ padding: '1rem 1.1rem', backgroundColor: 'var(--vdr-ivory)', borderRadius: '16px', border: '1px solid var(--vdr-sand)' }}>
                  <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--vdr-gold)', fontWeight: 600 }}>Bathroom</div>
                  <strong style={{ color: 'var(--vdr-brown)', display: 'block', marginTop: '0.25rem' }}>{unit.bathroomType}</strong>
                </div>
              </div>

              {unit.amenities && unit.amenities.length > 0 && (
                <div>
                  <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.35rem', color: 'var(--vdr-brown)', margin: '0 0 0.75rem' }}>
                    Verified Room &amp; Facility Details
                  </h2>
                  <div className="vdr-ed-specs-list" style={{ gap: '0.5rem' }}>
                    {unit.amenities.map((item) => (
                      <span
                        key={item}
                        className="vdr-ed-spec-tag"
                        style={{ padding: '0.38rem 0.85rem', fontSize: '0.8rem' }}
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {photoSet.gallery.length > 0 && (
              <div className="vdr-ed-panel">
                <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.45rem', color: 'var(--vdr-brown)', margin: '0 0 1rem' }}>
                  Facility Gallery
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
                  {photoSet.gallery.map((gal) => (
                    <figure
                      key={gal.src1200}
                      style={{
                        margin: 0,
                        border: '1px solid var(--vdr-sand)',
                        borderRadius: '18px',
                        overflow: 'hidden',
                        backgroundColor: 'var(--vdr-ivory)'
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
                        style={{ width: '100%', height: 'auto', aspectRatio: '16 / 10', objectFit: 'cover', display: 'block' }}
                      />
                      {gal.caption && (
                        <figcaption style={{ padding: '0.65rem 0.9rem', fontSize: '0.8rem', color: 'var(--vdr-muted)' }}>
                          {gal.caption}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Sticky Tariff, Prasadam, Booking & Concierge Panel */}
          <aside className="vdr-ed-detail-aside">
            <div className="vdr-ed-panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div style={{ borderBottom: '1px solid var(--vdr-sand)', paddingBottom: '1rem' }}>
                <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.16em', color: 'var(--vdr-gold)', fontWeight: 600 }}>
                  Tariff (12-Hour IST Slot)
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.45rem', marginTop: '0.35rem' }}>
                  <span style={{ fontFamily: 'var(--font-display)', fontSize: '2.1rem', fontWeight: 600, color: 'var(--vdr-brown)' }}>
                    ₹{unit.pricePerDay.toLocaleString('en-IN')}
                  </span>
                  <span style={{ fontSize: '0.84rem', color: 'var(--vdr-muted)' }}>
                    {isHall ? '/ bed / 12h' : '/ 12h'}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--vdr-muted)', marginTop: '0.25rem' }}>
                  Final payable total (including configured GST) shown before payment.
                </div>
              </div>

              {filters.checkInDate && (
                <div style={{ padding: '0.75rem 0.95rem', borderRadius: '14px', backgroundColor: 'var(--vdr-ivory)', border: '1px solid var(--vdr-sand)', fontSize: '0.82rem', color: 'var(--vdr-brown)' }}>
                  <strong>Selected stay filter:</strong> {filters.checkInDate}
                  {filters.checkInTime ? ` at ${filters.checkInTime} IST` : ''} • {filters.durationHours}h
                </div>
              )}

              <PrasadamHighlight unit={unit} mode="card" />

              <div style={{ borderTop: '1px solid var(--vdr-sand)', paddingTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.84rem' }}>
                <span style={{ fontSize: '0.7rem', letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--vdr-gold)', fontWeight: 600 }}>
                  Call for Directions
                </span>
                {propertyInfo.phones.map((ph) => (
                  <a
                    key={ph.e164}
                    href={ph.telHref}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--vdr-brown)', fontWeight: 600, textDecoration: 'none' }}
                  >
                    <Phone size={14} aria-hidden="true" />
                    {ph.display}
                  </a>
                ))}
                <a
                  href={propertyInfo.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', color: 'var(--vdr-muted)', textDecoration: 'none', marginTop: '0.2rem' }}
                >
                  <MapPin size={14} aria-hidden="true" />
                  Open Pin in Google Maps
                </a>
              </div>
            </div>
          </aside>
        </div>
      </section>

      <SiteFooter activeFilters={filters} />
    </div>
  );
};

export default RoomDetails;
