import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import {
  getUnitPhotoSet,
  resolveUnitSlug,
  sortAccommodationsCanonical,
  type AccommodationItem
} from '../../data/accommodations';
import {
  buildFilterQueryString,
  getCanonicalBookingPath,
  type BookingSearchFilters
} from '../../utils/bookingFilters';
import { PrasadamHighlight } from '../common/PrasadamHighlight';
import type { UnitAvailabilityStatus } from './TimedAccommodationCards';

interface FindYourStayGridProps {
  accommodations: AccommodationItem[];
  activeFilters?: Partial<BookingSearchFilters>;
  getUnitStatus?: (acc: AccommodationItem) => UnitAvailabilityStatus;
  showAvailability?: boolean;
  eagerFirstImage?: boolean;
}

export const FindYourStayGrid: React.FC<FindYourStayGridProps> = ({
  accommodations,
  activeFilters,
  getUnitStatus,
  showAvailability = false,
  eagerFirstImage = false
}) => {
  const ordered = sortAccommodationsCanonical(accommodations);
  const filterQs = activeFilters ? buildFilterQueryString(activeFilters) : '';

  return (
    <div className="vdr-ed-catalog-grid" data-testid="find-your-stay-grid">
      {ordered.map((acc, idx) => {
        const slug = resolveUnitSlug(acc);
        const photo = getUnitPhotoSet(acc).primary;
        const isHall = acc.type === 'HALL';
        const isMini = slug === 'room-3';
        const detailHref = `/rooms/${slug}${filterQs}`;
        const bookHref = getCanonicalBookingPath(acc, activeFilters);
        const unitStatus = getUnitStatus ? getUnitStatus(acc) : null;
        const isUnavailable = unitStatus?.state === 'UNAVAILABLE';

        const categoryLabel = isHall
          ? 'Community Hall'
          : isMini
            ? 'Compact Private'
            : 'Private Suite';

        const capacityTag = isHall
          ? '5 Individual Beds'
          : isMini
            ? `Max ${acc.capacity.adults} Adults`
            : `Max ${acc.capacity.adults} Adults + ${acc.capacity.children} Kids`;

        const indexLabel = String(idx + 1).padStart(2, '0');

        return (
          <article
            key={acc._id}
            className="vdr-ed-room-card"
            data-testid={`room-card-${slug}`}
          >
            <Link
              to={detailHref}
              className="vdr-ed-room-card__media"
              aria-label={`View details for ${acc.name}`}
            >
              <img
                src={photo.src640}
                srcSet={`${photo.src640} 640w, ${photo.src1200} 1200w`}
                sizes="(max-width: 680px) 100vw, (max-width: 1180px) 50vw, 340px"
                width={photo.width}
                height={photo.height}
                alt={photo.alt}
                loading={eagerFirstImage && idx === 0 ? 'eager' : 'lazy'}
                decoding="async"
              />
              <span className="vdr-ed-room-card__index" aria-hidden="true">
                {indexLabel}
              </span>
            </Link>

            <div className="vdr-ed-room-card__body">
              <div className="vdr-ed-meta-row" style={{ flexWrap: 'nowrap' }}>
                <span className="vdr-ed-chip" style={{ whiteSpace: 'nowrap' }}>{categoryLabel}</span>
                <span
                  className="vdr-ed-price-pill"
                  style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                  aria-label={`₹${acc.pricePerDay.toLocaleString('en-IN')} ${isHall ? 'per bed per 12 hours' : 'per 12 hours'}`}
                >
                  <span className="vdr-ed-price-pill__amt">
                    ₹{acc.pricePerDay.toLocaleString('en-IN')}
                  </span>
                  <span className="vdr-ed-price-pill__unit">
                    {isHall ? '/ bed' : '/ 12h'}
                  </span>
                </span>
              </div>

              <h3 className="vdr-ed-room-card__title">
                <Link to={detailHref}>{acc.name}</Link>
              </h3>

              <PrasadamHighlight unit={acc} mode="card" compact />

              <p className="vdr-ed-room-card__desc">{acc.description}</p>

              <div className="vdr-ed-specs-list">
                <span className="vdr-ed-spec-tag">{capacityTag}</span>
                <span className="vdr-ed-spec-tag">{acc.bathroomType}</span>
                {Array.isArray(acc.amenities) &&
                  acc.amenities
                    .filter((item) => {
                      const low = item.trim().toLowerCase();
                      return low !== capacityTag.toLowerCase() && low !== acc.bathroomType.toLowerCase();
                    })
                    .slice(0, 2)
                    .map((item, i) => (
                      <span key={`${item}-${i}`} className="vdr-ed-spec-tag">
                        {item}
                      </span>
                    ))}
              </div>

              {showAvailability && unitStatus && (
                <div
                  role="status"
                  style={{
                    padding: '0.42rem 0.7rem',
                    borderRadius: '10px',
                    backgroundColor: unitStatus.bg,
                    color: unitStatus.color,
                    border: `1px solid ${unitStatus.border}`,
                    fontSize: '0.74rem',
                    fontWeight: 600
                  }}
                >
                  {unitStatus.label}
                </div>
              )}

              <div className="vdr-ed-room-card__actions">
                <Link
                  to={bookHref}
                  className={`vdr-btn vdr-btn--compact ${isHall ? 'vdr-btn--gold' : ''}`}
                  style={{ flex: '1 1 auto', opacity: isUnavailable ? 0.74 : 1 }}
                >
                  {isUnavailable
                    ? 'Check Slots'
                    : isHall
                      ? 'Select Beds'
                      : 'Book now'}
                </Link>
                <Link
                  to={detailHref}
                  className="vdr-btn vdr-btn--secondary vdr-btn--compact"
                  style={{ flex: '0 0 auto' }}
                  aria-label={`View ${acc.name} details`}
                >
                  View room
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};
