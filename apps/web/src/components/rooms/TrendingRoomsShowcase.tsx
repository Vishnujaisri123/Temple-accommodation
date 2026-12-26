import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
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
import { VdrReveal } from '../common/VdrReveal';
import { RoomDetailDialog } from './RoomDetailDialog';

interface TrendingRoomsShowcaseProps {
  accommodations: AccommodationItem[];
  activeFilters?: Partial<BookingSearchFilters>;
}

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Horizontal scroll-snap VDR room showcase modeled on Floral Flossy's #trending row:
 * - Every card moves as a single unit (photo, type, rate, title, description, CTA)
 * - Native browser smooth scroll on arrows (instant for prefers-reduced-motion)
 * - Clamped ends with disabled arrows when no more content lies in that direction
 * - Vertical page scrolling stays 100% native over cards
 * - Room title or "View details" opens the accessible Room Detail Dialog with focus return
 */
export const TrendingRoomsShowcase: React.FC<TrendingRoomsShowcaseProps> = ({
  accommodations,
  activeFilters
}) => {
  const ordered = useMemo(
    () => sortAccommodationsCanonical(accommodations),
    [accommodations]
  );
  const filterQs = activeFilters ? buildFilterQueryString(activeFilters) : '';

  const rowRef = useRef<HTMLUListElement | null>(null);
  const cardRefs = useRef<Array<HTMLLIElement | null>>([]);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const glideRafRef = useRef<number | null>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [selectedUnit, setSelectedUnit] = useState<AccommodationItem | null>(null);

  const stopGlide = useCallback(() => {
    if (glideRafRef.current !== null) {
      window.cancelAnimationFrame(glideRafRef.current);
      glideRafRef.current = null;
    }
    const row = rowRef.current;
    if (row) {
      row.style.scrollSnapType = '';
    }
  }, []);

  const syncArrowBounds = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
    // Matches reference 8px end-of-row threshold
    setAtStart(row.scrollLeft < 8);
    setAtEnd(row.scrollLeft >= maxScroll - 8);
  }, []);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    syncArrowBounds();

    const onScroll = () => syncArrowBounds();
    const cancelOnUser = () => stopGlide();
    row.addEventListener('scroll', onScroll, { passive: true });
    row.addEventListener('wheel', cancelOnUser, { passive: true });
    row.addEventListener('touchstart', cancelOnUser, { passive: true });
    row.addEventListener('pointerdown', cancelOnUser, { passive: true });
    window.addEventListener('resize', syncArrowBounds);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => syncArrowBounds())
        : null;
    ro?.observe(row);

    return () => {
      stopGlide();
      row.removeEventListener('scroll', onScroll);
      row.removeEventListener('wheel', cancelOnUser);
      row.removeEventListener('touchstart', cancelOnUser);
      row.removeEventListener('pointerdown', cancelOnUser);
      window.removeEventListener('resize', syncArrowBounds);
      ro?.disconnect();
    };
  }, [syncArrowBounds, stopGlide, ordered.length]);

  const scrollByStep = useCallback(
    (direction: -1 | 1) => {
      const row = rowRef.current;
      const firstCard = cardRefs.current[0];
      const secondCard = cardRefs.current[1];
      if (!row || !firstCard) return;

      const stride = secondCard
        ? secondCard.offsetLeft - firstCard.offsetLeft
        : firstCard.offsetWidth + 20;

      const maxScroll = Math.max(0, row.scrollWidth - row.clientWidth);
      const startLeft = row.scrollLeft;
      const targetLeft = Math.max(0, Math.min(maxScroll, startLeft + direction * stride));

      if (Math.abs(targetLeft - startLeft) < 1) {
        syncArrowBounds();
        return;
      }

      stopGlide();

      if (prefersReducedMotion()) {
        row.scrollLeft = targetLeft;
        syncArrowBounds();
        return;
      }

      // Calibrated slow glide matching Floral Flossy's measured ~860ms desktop / ~520ms mobile settle
      const isMobile = typeof window !== 'undefined' && window.innerWidth <= 760;
      const durationMs = isMobile ? 520 : 860;
      const startTime = performance.now();
      const distance = targetLeft - startLeft;

      // Suspend scroll-snap strictly during arrow glide so deceleration slows gracefully without snapping early
      row.style.scrollSnapType = 'none';

      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        // Gentle long-tail ease-out replicating reference exponential settle
        const eased = 1 - Math.pow(1 - t, 3.6);
        row.scrollLeft = startLeft + distance * eased;
        syncArrowBounds();

        if (t < 1) {
          glideRafRef.current = window.requestAnimationFrame(tick);
        } else {
          row.scrollLeft = targetLeft;
          row.style.scrollSnapType = '';
          glideRafRef.current = null;
          syncArrowBounds();
        }
      };

      glideRafRef.current = window.requestAnimationFrame(tick);
    },
    [stopGlide, syncArrowBounds]
  );

  const handleOpenDialog = (
    unit: AccommodationItem,
    triggerEl: HTMLElement | null
  ) => {
    lastTriggerRef.current = triggerEl;
    setSelectedUnit(unit);
  };

  if (ordered.length === 0) return null;

  return (
    <div
      className="vdr-carousel"
      data-testid="trending-rooms-showcase"
      aria-label="Explore our rooms showcase"
    >
      {/* Header Row: Heading + Prev/Next Controls + View all rooms */}
      <div className="vdr-carousel__head">
        <div>
          <span className="vdr-ed-eyebrow">The Residences</span>
          <h2 className="vdr-ed-section-title">
            <VdrReveal>Explore our rooms</VdrReveal>
          </h2>
          <p className="vdr-ed-section-sub">
            Compare actual VDR rooms and our 5-bed community hall side by side. Select any room title or View details for the larger preview.
          </p>
        </div>

        <div className="vdr-carousel__head-controls">
          <div className="vdr-carousel__arrows" role="group" aria-label="Scroll rooms carousel">
            <button
              type="button"
              className="vdr-btn vdr-btn--icon"
              aria-label="Previous rooms"
              disabled={atStart}
              onClick={() => scrollByStep(-1)}
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="vdr-btn vdr-btn--icon"
              aria-label="Next rooms"
              disabled={atEnd}
              onClick={() => scrollByStep(1)}
            >
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>

          <Link
            to={`/rooms${filterQs}`}
            className="vdr-btn vdr-btn--secondary vdr-btn--compact"
          >
            View all rooms
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Horizontal Scroll-Snap Card Track (each card moves as one single unit) */}
      <ul
        ref={rowRef}
        className="vdr-carousel__row"
        aria-label="Available accommodations"
      >
        {ordered.map((unit, idx) => {
          const slug = resolveUnitSlug(unit);
          const photo = getUnitPhotoSet(unit).primary;
          const isHall = unit.type === 'HALL';
          const isMini = slug === 'room-3';
          const bookHref = getCanonicalBookingPath(unit, activeFilters);

          const categoryLabel = isHall
            ? 'Community Hall'
            : isMini
              ? 'Compact Private'
              : 'Private Suite';

          const ctaLabel = isHall ? 'Select hall beds' : 'Book room';

          return (
            <li
              key={unit._id}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className="vdr-carousel__card"
              data-testid={`carousel-card-${slug}`}
            >
              {/* Large Room Photo First (consistent 4:3 aspect ratio) */}
              <button
                type="button"
                className="vdr-carousel__media"
                aria-label={`Preview larger photo and details for ${unit.name}`}
                onClick={(e) => handleOpenDialog(unit, e.currentTarget)}
              >
                <img
                  src={photo.src640}
                  srcSet={`${photo.src640} 640w, ${photo.src1200} 1200w`}
                  sizes="(max-width: 760px) 84vw, 350px"
                  width={photo.width}
                  height={photo.height}
                  alt={photo.alt}
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  decoding="async"
                  className="vdr-carousel__img"
                />
                <span className="vdr-carousel__num" aria-hidden="true">
                  {String(idx + 1).padStart(2, '0')}
                </span>
              </button>

              {/* Card Details */}
              <div className="vdr-carousel__body">
                <div className="vdr-carousel__meta">
                  <span className="vdr-ed-chip">{categoryLabel}</span>
                  <span
                    className="vdr-trending-card__rate-pill"
                    aria-label={`₹${unit.pricePerDay.toLocaleString('en-IN')} ${
                      isHall ? 'per bed per 12 hours' : 'per 12 hours'
                    }`}
                  >
                    <span className="vdr-trending-card__rate-amt">
                      ₹{unit.pricePerDay.toLocaleString('en-IN')}
                    </span>
                    <span className="vdr-trending-card__rate-unit">
                      {isHall ? '/ bed' : '/ 12h'}
                    </span>
                  </span>
                </div>

                <h3 className="vdr-carousel__title">
                  <button
                    type="button"
                    className="vdr-carousel__title-btn"
                    onClick={(e) => handleOpenDialog(unit, e.currentTarget)}
                  >
                    {unit.name}
                  </button>
                </h3>

                <p className="vdr-carousel__desc">{unit.description}</p>

                <div className="vdr-carousel__actions">
                  <Link
                    to={bookHref}
                    className={`vdr-btn vdr-btn--compact ${isHall ? 'vdr-btn--gold' : ''}`}
                    style={{ flex: '1 1 auto' }}
                  >
                    {ctaLabel}
                  </Link>
                  <button
                    type="button"
                    className="vdr-carousel__details-btn"
                    onClick={(e) => handleOpenDialog(unit, e.currentTarget)}
                  >
                    View details
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <RoomDetailDialog
        unit={selectedUnit}
        activeFilters={activeFilters}
        triggerRef={lastTriggerRef}
        onClose={() => setSelectedUnit(null)}
      />
    </div>
  );
};
