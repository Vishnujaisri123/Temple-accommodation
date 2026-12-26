import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { ArrowRight, MessageCircle, X } from 'lucide-react';
import {
  getUnitPhotoSet,
  resolveUnitSlug,
  type AccommodationItem
} from '../../data/accommodations';
import {
  buildFilterQueryString,
  getCanonicalBookingPath,
  type BookingSearchFilters
} from '../../utils/bookingFilters';
import { getWhatsappUrl } from '../../config/siteConfig';
import { PrasadamHighlight } from '../common/PrasadamHighlight';

interface RoomDetailDialogProps {
  unit: AccommodationItem | null;
  activeFilters?: Partial<BookingSearchFilters>;
  onClose: () => void;
  triggerRef?: React.RefObject<HTMLElement | null>;
}

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const RoomDetailDialog: React.FC<RoomDetailDialogProps> = ({
  unit,
  activeFilters,
  onClose,
  triggerRef
}) => {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const [closingForId, setClosingForId] = useState<string | null>(null);
  const [galleryForId, setGalleryForId] = useState<string | null>(null);

  const isClosing = Boolean(unit && closingForId === unit._id);
  const showGalleryPhoto = Boolean(unit && galleryForId === unit._id);

  const requestClose = () => {
    if (closingRef.current || !unit) return;
    closingRef.current = true;
    const reduce = prefersReducedMotion();
    const exitMs = reduce ? 140 : 280;
    setClosingForId(unit._id);

    closeTimerRef.current = window.setTimeout(() => {
      setClosingForId(null);
      setGalleryForId(null);
      closingRef.current = false;
      onClose();
      window.requestAnimationFrame(() => {
        triggerRef?.current?.focus({ preventScroll: true });
      });
    }, exitMs);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Focus management, Tab trap, Escape key & body scroll lock
  useEffect(() => {
    if (!unit) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus({ preventScroll: true });
    }, 40);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const nodes = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit]);

  const photoSet = useMemo(() => (unit ? getUnitPhotoSet(unit) : null), [unit]);

  if (!unit || !photoSet) return null;

  const renderedUnit = unit;

  const slug = resolveUnitSlug(renderedUnit);
  const isHall = renderedUnit.type === 'HALL';
  const isMini = slug === 'room-3';
  const filterQs = activeFilters ? buildFilterQueryString(activeFilters) : '';
  const bookingUrl = getCanonicalBookingPath(renderedUnit, activeFilters);
  const detailPageUrl = `/rooms/${slug}${filterQs}`;
  const whatsappUrl = getWhatsappUrl(
    `Namaste, I would like to inquire about ${renderedUnit.name} at Venkata Durga Rooms (VDR), Vadapalli.`
  );

  const activePhoto =
    showGalleryPhoto && photoSet.gallery.length > 0
      ? photoSet.gallery[0]
      : photoSet.primary;

  const categoryLabel = isHall
    ? 'Community Hall • 5 Individual Beds'
    : isMini
      ? 'Compact Private Room'
      : 'Private Family Suite';

  const capacityLabel = isHall
    ? '5 Individual Single Beds'
    : renderedUnit.capacity.children > 0
      ? `Max ${renderedUnit.capacity.adults} Adults + ${renderedUnit.capacity.children} Kids (<15)`
      : `Max ${renderedUnit.capacity.adults} Adults`;

  const bookLabel = isHall ? 'Select hall beds' : 'Book room';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`vdr-dialog-root ${isClosing ? 'vdr-dialog-root--closing' : 'vdr-dialog-root--open'}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vdr-room-dialog-title"
      data-testid="room-detail-dialog"
    >
      <div
        ref={backdropRef}
        className="vdr-dialog__backdrop"
        onClick={requestClose}
        aria-hidden="true"
      />

      <div ref={dialogRef} className="vdr-dialog__sheet">
        <button
          ref={closeBtnRef}
          type="button"
          className="vdr-dialog__close"
          aria-label="Close room details"
          onClick={requestClose}
        >
          <X size={20} aria-hidden="true" />
        </button>

        {/* Larger Photo Column (top on mobile, right on desktop matching reference sheet) */}
        <div className="vdr-dialog__media">
          <img
            src={activePhoto.src1200}
            srcSet={`${activePhoto.src640} 640w, ${activePhoto.src1200} 1200w`}
            sizes="(max-width: 860px) 94vw, 560px"
            width={activePhoto.width}
            height={activePhoto.height}
            alt={activePhoto.alt}
            decoding="async"
            className="vdr-dialog__img"
          />
          {photoSet.gallery.length > 0 && (
            <button
              type="button"
              className="vdr-dialog__gallery-btn"
              onClick={() =>
                setGalleryForId((prev) => (prev === renderedUnit._id ? null : renderedUnit._id))
              }
            >
              {showGalleryPhoto
                ? `Show ${renderedUnit.name} Photo`
                : photoSet.gallery.some((g) => g.src1200.includes('shared-bath'))
                  ? 'View Shared Bathroom'
                  : 'View Gallery Photo'}
            </button>
          )}
        </div>

        {/* Details & Booking Column */}
        <div className="vdr-dialog__body">
          <div className="vdr-dialog__stagger" style={{ '--dlg-i': 0 } as React.CSSProperties}>
            <span className="vdr-ed-eyebrow">{categoryLabel}</span>
            <h2 id="vdr-room-dialog-title" className="vdr-dialog__title">
              {renderedUnit.name}
            </h2>
          </div>

          <div
            className="vdr-dialog__rate-row vdr-dialog__stagger"
            style={{ '--dlg-i': 1 } as React.CSSProperties}
          >
            <span className="vdr-trending-card__rate-pill">
              <span className="vdr-trending-card__rate-amt">
                ₹{renderedUnit.pricePerDay.toLocaleString('en-IN')}
              </span>
              <span className="vdr-trending-card__rate-unit">
                {isHall ? '/ bed / 12h' : '/ 12 hours'}
              </span>
            </span>
            <span className="vdr-dialog__gst-note">
              GST &amp; final total shown before payment
            </span>
          </div>

          {activeFilters?.checkInDate && (
            <div
              className="vdr-dialog__filter-note vdr-dialog__stagger"
              style={{ '--dlg-i': 1 } as React.CSSProperties}
            >
              <strong>Selected stay:</strong> {activeFilters.checkInDate}
              {activeFilters.checkInTime ? ` at ${activeFilters.checkInTime} IST` : ''}
              {activeFilters.durationHours ? ` • ${activeFilters.durationHours}h` : ''}
            </div>
          )}

          <p
            className="vdr-dialog__desc vdr-dialog__stagger"
            style={{ '--dlg-i': 2 } as React.CSSProperties}
          >
            {renderedUnit.description}
          </p>

          <div
            className="vdr-dialog__specs vdr-dialog__stagger"
            style={{ '--dlg-i': 3 } as React.CSSProperties}
          >
            <span className="vdr-ed-spec-tag">{capacityLabel}</span>
            <span className="vdr-ed-spec-tag">{renderedUnit.bathroomType}</span>
            {Array.isArray(renderedUnit.amenities) &&
              renderedUnit.amenities.map((item) => (
                <span key={item} className="vdr-ed-spec-tag">
                  {item}
                </span>
              ))}
          </div>

          <div
            className="vdr-dialog__stagger"
            style={{ '--dlg-i': 4 } as React.CSSProperties}
          >
            <PrasadamHighlight unit={renderedUnit} mode="card" compact />
          </div>

          <div
            className="vdr-preview-actions vdr-dialog__actions vdr-dialog__stagger"
            style={{ '--dlg-i': 5 } as React.CSSProperties}
          >
            <Link
              to={bookingUrl}
              className="vdr-btn"
              onClick={() => {
                document.body.style.overflow = '';
              }}
            >
              {bookLabel}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="vdr-btn vdr-btn--secondary"
            >
              <MessageCircle size={15} aria-hidden="true" />
              WhatsApp
            </a>
          </div>

          <div
            className="vdr-dialog__footer-link vdr-dialog__stagger"
            style={{ '--dlg-i': 6 } as React.CSSProperties}
          >
            <Link
              to={detailPageUrl}
              className="vdr-ed-text-link"
              onClick={() => {
                document.body.style.overflow = '';
              }}
            >
              Open full room page
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
