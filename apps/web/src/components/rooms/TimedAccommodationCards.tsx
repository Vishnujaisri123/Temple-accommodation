import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  getUnitPhotoSet,
  resolveUnitSlug,
  sortAccommodationsCanonical,
  type AccommodationItem,
  type ResponsivePhotoEntry
} from '../../data/accommodations';
import { PrasadamHighlight } from '../common/PrasadamHighlight';
import {
  getCanonicalBookingPath,
  type BookingSearchFilters
} from '../../utils/bookingFilters';

export interface UnitAvailabilityStatus {
  state: 'PROMPT' | 'LOADING' | 'AVAILABLE' | 'UNAVAILABLE' | 'ERROR';
  label: string;
  color: string;
  bg: string;
  border: string;
  beds: Array<{
    _id: string;
    bedNumber: number;
    pricePerDay: number;
    available: boolean;
  }>;
}

interface TimedAccommodationCardsProps {
  accommodations: AccommodationItem[];
  activeFilters?: Partial<BookingSearchFilters>;
  getUnitStatus?: (acc: AccommodationItem) => UnitAvailabilityStatus;
  showAvailabilityStatus?: boolean;
  hasSelectedStayWindow?: boolean;
  hasLiveAvailability?: boolean;
  variant?: 'fullbleed' | 'contained';
  showSectionHeader?: boolean;
}

interface PendingReveal {
  slug: string;
  photo: ResponsivePhotoEntry;
  secRect: DOMRect;
  thumbRect: DOMRect | null;
  epoch: number;
}

const DESKTOP_REVEAL_MS = 540;
const MOBILE_REVEAL_MS = 320;
const CARD_SLIDE_MS = 460;
const LUXURY_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const preloadAndDecode = async (
  src: string,
  cache: Set<string>,
  inFlight: Map<string, Promise<void>>
): Promise<void> => {
  if (typeof window === 'undefined' || !src || cache.has(src)) return;

  const existing = inFlight.get(src);
  if (existing) {
    await existing;
    return;
  }

  const p = new Promise<void>((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      cache.add(src);
      inFlight.delete(src);
      resolve();
    };

    const timer = window.setTimeout(finish, 1800);

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img
          .decode()
          .then(() => {
            window.clearTimeout(timer);
            finish();
          })
          .catch(() => {
            window.clearTimeout(timer);
            finish();
          });
      } else {
        window.clearTimeout(timer);
        finish();
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish();
    };
    img.src = src;
  });

  inFlight.set(src, p);
  await p;
};

export const TimedAccommodationCards: React.FC<TimedAccommodationCardsProps> = ({
  accommodations,
  activeFilters,
  getUnitStatus,
  showAvailabilityStatus = false,
  hasSelectedStayWindow = false,
  hasLiveAvailability = false,
  variant = 'contained',
  showSectionHeader = false
}) => {
  const orderedUnits = useMemo(
    () => sortAccommodationsCanonical(accommodations),
    [accommodations]
  );
  const firstSlug = orderedUnits[0] ? resolveUnitSlug(orderedUnits[0]) : 'room-1';

  const [settledSlug, setSettledSlug] = useState<string>(firstSlug);
  const [displayedSlug, setDisplayedSlug] = useState<string>(firstSlug);
  const [visualActiveSlug, setVisualActiveSlug] = useState<string>(firstSlug);
  const [detailsPhase, setDetailsPhase] = useState<'settled' | 'transitioning'>('settled');
  const [galleryActiveSlug, setGalleryActiveSlug] = useState<string | null>(null);
  const [pendingReveal, setPendingReveal] = useState<PendingReveal | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const revealLayerRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const prevThumbRectsRef = useRef<Record<string, DOMRect>>({});
  const activeRevealAnimRef = useRef<Animation | null>(null);
  const thumbAnimsRef = useRef<Animation[]>([]);
  const decodedCacheRef = useRef<Set<string>>(new Set());
  const inFlightDecodeRef = useRef<Map<string, Promise<void>>>(new Map());
  const epochRef = useRef<number>(0);

  // Guard state cleanly when filtered /rooms list changes (e.g. "Hall only")
  const hasSettledUnit = orderedUnits.some((u) => resolveUnitSlug(u) === settledSlug);
  const effectiveSettledSlug = hasSettledUnit ? settledSlug : firstSlug;
  const effectiveDisplayedSlug = orderedUnits.some((u) => resolveUnitSlug(u) === displayedSlug)
    ? displayedSlug
    : firstSlug;
  const effectiveVisualSlug = orderedUnits.some((u) => resolveUnitSlug(u) === visualActiveSlug)
    ? visualActiveSlug
    : firstSlug;

  const settledUnit =
    orderedUnits.find((u) => resolveUnitSlug(u) === effectiveSettledSlug) || orderedUnits[0];
  const displayedUnit =
    orderedUnits.find((u) => resolveUnitSlug(u) === effectiveDisplayedSlug) || orderedUnits[0];

  const settledPhotoSet = settledUnit ? getUnitPhotoSet(settledUnit) : null;
  const displayedPhotoSet = displayedUnit ? getUnitPhotoSet(displayedUnit) : null;

  const showingGalleryOnSettled =
    Boolean(settledUnit) &&
    galleryActiveSlug === effectiveSettledSlug &&
    Boolean(settledPhotoSet?.gallery.length);

  const settledStagePhoto = settledPhotoSet
    ? showingGalleryOnSettled
      ? settledPhotoSet.gallery[0]
      : settledPhotoSet.primary
    : null;

  // Warm up high-res photos in parallel after Room 1 mounts so transitions never wait on empty frames
  useEffect(() => {
    if (typeof window === 'undefined' || orderedUnits.length === 0) return;
    const warmTimer = window.setTimeout(() => {
      void Promise.all(
        orderedUnits.map((unit) => {
          const p = getUnitPhotoSet(unit).primary;
          return preloadAndDecode(
            p.src1200,
            decodedCacheRef.current,
            inFlightDecodeRef.current
          );
        })
      );
    }, 60);

    return () => {
      window.clearTimeout(warmTimer);
    };
  }, [orderedUnits]);

  // Cancel active animations on unmount
  useEffect(() => {
    return () => {
      activeRevealAnimRef.current?.cancel();
      thumbAnimsRef.current.forEach((a) => a.cancel());
    };
  }, []);

  // FLIP slide animation for remaining thumbnail cards on desktop queue shift
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth < 960 || prefersReducedMotion()) {
      prevThumbRectsRef.current = {};
      return;
    }

    const prevRects = prevThumbRectsRef.current;
    const keys = Object.keys(prevRects);
    if (keys.length === 0) return;

    thumbAnimsRef.current.forEach((a) => a.cancel());
    thumbAnimsRef.current = [];

    for (const slug of keys) {
      const btn = thumbRefs.current[slug];
      const oldRect = prevRects[slug];
      if (!btn || !oldRect || typeof btn.animate !== 'function') continue;

      const newRect = btn.getBoundingClientRect();
      const dx = oldRect.left - newRect.left;
      const dy = oldRect.top - newRect.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;

      const anim = btn.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' }
        ],
        {
          duration: CARD_SLIDE_MS,
          easing: LUXURY_EASE,
          fill: 'none'
        }
      );
      thumbAnimsRef.current.push(anim);
    }

    prevThumbRectsRef.current = {};
  }, [effectiveVisualSlug]);

  // Expand-from-thumbnail full-section reveal animation synchronized with crop matching
  useLayoutEffect(() => {
    if (!pendingReveal) return;
    const layer = revealLayerRef.current;
    const { slug, secRect, thumbRect, epoch } = pendingReveal;

    if (
      !layer ||
      typeof layer.animate !== 'function' ||
      prefersReducedMotion() ||
      secRect.width <= 0 ||
      secRect.height <= 0
    ) {
      setSettledSlug(slug);
      setDisplayedSlug(slug);
      setDetailsPhase('settled');
      setPendingReveal(null);
      return;
    }

    activeRevealAnimRef.current?.cancel();

    const isMobileViewport = typeof window !== 'undefined' && window.innerWidth < 960;
    const duration = isMobileViewport ? MOBILE_REVEAL_MS : DESKTOP_REVEAL_MS;

    let startTransform = 'translate3d(0px, 0px, 0) scale(0.92)';
    let startClipPath = 'inset(6% 6% 6% 6% round 10px)';

    if (thumbRect && thumbRect.width > 0 && thumbRect.height > 0) {
      const scale0 = Math.max(
        thumbRect.width / secRect.width,
        thumbRect.height / secRect.height
      );
      const secCenterX = secRect.left + secRect.width / 2;
      const secCenterY = secRect.top + secRect.height / 2;
      const thumbCenterX = thumbRect.left + thumbRect.width / 2;
      const thumbCenterY = thumbRect.top + thumbRect.height / 2;
      const tx = thumbCenterX - secCenterX;
      const ty = thumbCenterY - secCenterY;
      const scaledW = secRect.width * scale0;
      const scaledH = secRect.height * scale0;
      const trimX = Math.max(0, (scaledW - thumbRect.width) / (2 * scale0));
      const trimY = Math.max(0, (scaledH - thumbRect.height) / (2 * scale0));
      const radius0 = 10 / Math.max(scale0, 0.05);

      startTransform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale0.toFixed(5)})`;
      startClipPath = `inset(${trimY.toFixed(2)}px ${trimX.toFixed(2)}px ${trimY.toFixed(2)}px ${trimX.toFixed(2)}px round ${radius0.toFixed(2)}px)`;
    }

    const anim = layer.animate(
      [
        {
          transform: startTransform,
          clipPath: startClipPath
        },
        {
          transform: 'translate3d(0px, 0px, 0) scale(1)',
          clipPath: 'inset(0px 0px 0px 0px round 0px)'
        }
      ],
      {
        duration,
        easing: LUXURY_EASE,
        fill: 'forwards'
      }
    );

    activeRevealAnimRef.current = anim;

    anim.finished
      .then(() => {
        if (epoch !== epochRef.current) return;
        // Commit settled background cleanly before clearing the overlay one frame later (zero blank frame)
        setSettledSlug(slug);
        setDisplayedSlug(slug);
        setDetailsPhase('settled');
        window.requestAnimationFrame(() => {
          if (epoch === epochRef.current) {
            setPendingReveal(null);
          }
        });
      })
      .catch(() => {
        // Canceled intentionally by a rapid subsequent click
      });
  }, [pendingReveal]);

  const activateUnitReveal = useCallback(
    async (targetSlug: string, focusButton?: boolean) => {
      if (orderedUnits.length === 0) return;
      const unit = orderedUnits.find((u) => resolveUnitSlug(u) === targetSlug);
      if (!unit) return;

      if (focusButton) {
        thumbRefs.current[targetSlug]?.focus();
      }

      // If already settled here and not exiting gallery view, do nothing extra
      if (targetSlug === effectiveSettledSlug && !pendingReveal && galleryActiveSlug !== targetSlug) {
        return;
      }

      const myEpoch = ++epochRef.current;
      activeRevealAnimRef.current?.cancel();
      setPendingReveal(null);
      setGalleryActiveSlug(null);
      setVisualActiveSlug(targetSlug);

      const photo = getUnitPhotoSet(unit).primary;

      // Capture exact pre-shift card rects cleanly on click
      const stageEl = stageRef.current;
      const thumbEl = thumbRefs.current[targetSlug];
      const secRectBefore = stageEl?.getBoundingClientRect() ?? null;
      const thumbRectBefore = thumbEl?.getBoundingClientRect() ?? null;

      // Guarantee incoming image is decoded cleanly before revealing over outgoing image
      await preloadAndDecode(
        photo.src1200,
        decodedCacheRef.current,
        inFlightDecodeRef.current
      );
      if (myEpoch !== epochRef.current) {
        return; // Superseded by a faster subsequent tap
      }

      if (prefersReducedMotion() || !secRectBefore) {
        setSettledSlug(targetSlug);
        setDisplayedSlug(targetSlug);
        setDetailsPhase('settled');
        setPendingReveal(null);
        return;
      }

      // Snapshot positions right before desktop card queue re-orders
      if (typeof window !== 'undefined' && window.innerWidth >= 960) {
        const snapshot: Record<string, DOMRect> = {};
        for (const u of orderedUnits) {
          const s = resolveUnitSlug(u);
          const el = thumbRefs.current[s];
          if (el) snapshot[s] = el.getBoundingClientRect();
        }
        prevThumbRectsRef.current = snapshot;
      }

      setDetailsPhase('transitioning');
      setPendingReveal({
        slug: targetSlug,
        photo,
        secRect: secRectBefore,
        thumbRect: thumbRectBefore,
        epoch: myEpoch
      });
    },
    [orderedUnits, effectiveSettledSlug, pendingReveal, galleryActiveSlug]
  );

  const stepUnit = (delta: number) => {
    if (orderedUnits.length <= 1) return;
    const currentIdx = Math.max(
      0,
      orderedUnits.findIndex((u) => resolveUnitSlug(u) === effectiveVisualSlug)
    );
    const nextIdx = (currentIdx + delta + orderedUnits.length) % orderedUnits.length;
    const nextSlug = resolveUnitSlug(orderedUnits[nextIdx]);
    void activateUnitReveal(nextSlug);
  };

  const handleThumbKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (orderedUnits.length <= 1) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = (idx + 1) % orderedUnits.length;
      void activateUnitReveal(resolveUnitSlug(orderedUnits[nextIdx]), true);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = (idx - 1 + orderedUnits.length) % orderedUnits.length;
      void activateUnitReveal(resolveUnitSlug(orderedUnits[prevIdx]), true);
    }
  };

  if (!displayedUnit || !settledUnit || !settledStagePhoto || !displayedPhotoSet) {
    return null;
  }

  const activeCanonicalIdx = Math.max(
    0,
    orderedUnits.findIndex((u) => resolveUnitSlug(u) === effectiveVisualSlug)
  );
  const displayedIsHall = displayedUnit.type === 'HALL';
  const displayedIsMini = effectiveDisplayedSlug === 'room-3';
  const displayedStatus = getUnitStatus ? getUnitStatus(displayedUnit) : null;
  const displayedHref = getCanonicalBookingPath(displayedUnit, activeFilters);

  const showingGalleryOnDisplayed =
    galleryActiveSlug === effectiveDisplayedSlug && displayedPhotoSet.gallery.length > 0;

  const displayedCapacityLabel = displayedIsHall
    ? '5 Individual Single Beds'
    : displayedUnit.capacity.children > 0
      ? `Max ${displayedUnit.capacity.adults} Adults + ${displayedUnit.capacity.children} Kids (<15)`
      : `Max ${displayedUnit.capacity.adults} Adults`;

  const displayedCategory = displayedIsHall
    ? 'Community Lodging'
    : displayedIsMini
      ? 'Compact Private Room'
      : 'Private Suite';

  const displayedCtaLabel =
    displayedStatus?.state === 'UNAVAILABLE'
      ? `Check Other Slots for ${displayedUnit.name}`
      : displayedIsHall
        ? 'Select Hall Beds'
        : `Book ${displayedUnit.name}`;

  return (
    <div
      ref={stageRef}
      className={`vdr-stage ${variant === 'contained' ? 'vdr-stage--contained' : ''}`}
      role="region"
      aria-label="Sanctuary Accommodations Photo Showcase"
    >
      {/* Layer 1: Outgoing / Settled Full-Section Background Photo (Remains visible until incoming finishes covering it) */}
      <div className="vdr-stage__bg-layer" aria-hidden="true">
        <img
          src={settledStagePhoto.src1200}
          srcSet={`${settledStagePhoto.src640} 640w, ${settledStagePhoto.src1200} 1200w`}
          sizes="100vw"
          width={settledStagePhoto.width}
          height={settledStagePhoto.height}
          alt=""
          loading="eager"
          fetchPriority="high"
          decoding="sync"
          className="vdr-stage__bg-img"
        />
      </div>

      {/* Layer 2: Incoming Crop-Matched FLIP Reveal Layer */}
      {pendingReveal && (
        <div
          key={pendingReveal.epoch}
          ref={revealLayerRef}
          className="vdr-stage__reveal-layer"
          aria-hidden="true"
        >
          <img
            src={pendingReveal.photo.src1200}
            srcSet={`${pendingReveal.photo.src640} 640w, ${pendingReveal.photo.src1200} 1200w`}
            sizes="100vw"
            width={pendingReveal.photo.width}
            height={pendingReveal.photo.height}
            alt=""
            decoding="sync"
            className="vdr-stage__bg-img"
          />
        </div>
      )}

      {/* Layer 3: Subtle Protective Dark Gradient Over Bright Photos */}
      <div className="vdr-stage__scrim" aria-hidden="true" />

      {/* Layer 4: Foreground Showcase Grid */}
      <div className="vdr-stage__content">
        {/* Top Bar: Section Heading + Numeric Counter / Prev-Next Controls */}
        <div className="vdr-stage__top-bar">
          <div>
            {showSectionHeader ? (
              <>
                <span
                  style={{
                    display: 'block',
                    fontSize: '0.72rem',
                    letterSpacing: '0.24em',
                    textTransform: 'uppercase',
                    color: '#E2B857',
                    fontWeight: 600,
                    marginBottom: '0.3rem'
                  }}
                >
                  The Residences
                </span>
                <h2
                  style={{
                    margin: 0,
                    fontSize: 'clamp(1.85rem, 3.4vw, 2.65rem)',
                    fontFamily: 'var(--font-serif)',
                    fontWeight: 500,
                    color: '#F7F4ED',
                    lineHeight: 1.12
                  }}
                >
                  Sanctuary Accommodations
                </h2>
              </>
            ) : (
              <span
                style={{
                  display: 'inline-block',
                  fontSize: '0.72rem',
                  letterSpacing: '0.22em',
                  textTransform: 'uppercase',
                  color: '#E2B857',
                  fontWeight: 600
                }}
              >
                VDR — Full-View Room Showcase
              </span>
            )}
          </div>

          {orderedUnits.length > 1 && (
            <div className="vdr-stage__controls">
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '0.88rem',
                  letterSpacing: '0.16em',
                  color: '#E8DFD0',
                  marginRight: '0.35rem'
                }}
              >
                <strong style={{ color: '#E2B857' }}>
                  0{activeCanonicalIdx + 1}
                </strong>{' '}
                / 0{orderedUnits.length}
              </span>
              <button
                type="button"
                className="vdr-stage__nav-btn"
                aria-label="Previous accommodation"
                onClick={() => stepUnit(-1)}
              >
                ←
              </button>
              <button
                type="button"
                className="vdr-stage__nav-btn"
                aria-label="Next accommodation"
                onClick={() => stepUnit(1)}
              >
                →
              </button>
            </div>
          )}
        </div>

        {/* Lower Split Stage: Active Details on Left + Thumbnail Cards along Lower Right */}
        <div className="vdr-stage__bottom-grid">
          {/* Lower Left: Active Room Name, Price, Amenities & Booking CTA */}
          <div
            key={effectiveDisplayedSlug}
            className={`vdr-stage__details ${
              detailsPhase === 'transitioning'
                ? 'vdr-stage__details--Transitioning'
                : 'vdr-stage__details--Settled'
            }`}
            aria-live="polite"
          >
            <span
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 0,
                  display: 'block',
                  fontSize: '0.75rem',
                  letterSpacing: '0.18em',
                  textTransform: 'uppercase',
                  color: '#E2B857',
                  fontWeight: 600,
                  marginBottom: '0.35rem'
                } as React.CSSProperties
              }
            >
              {displayedCategory}
            </span>

            <h3
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 1,
                  margin: '0 0 0.5rem 0',
                  fontFamily: 'var(--font-serif)',
                  fontSize: 'clamp(2rem, 4vw, 3.1rem)',
                  fontWeight: 600,
                  lineHeight: 1.08,
                  color: '#F7F4ED'
                } as React.CSSProperties
              }
            >
              {displayedUnit.name}
            </h3>

            <div
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 2,
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: '0.55rem',
                  flexWrap: 'wrap',
                  marginBottom: '0.85rem'
                } as React.CSSProperties
              }
            >
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 'clamp(1.45rem, 2.4vw, 1.9rem)',
                  fontWeight: 600,
                  color: '#E2B857'
                }}
              >
                ₹{displayedUnit.pricePerDay.toLocaleString('en-IN')}
              </span>
              <span style={{ fontSize: '0.88rem', color: '#E8DFD0' }}>
                {displayedIsHall ? '/ bed / 12 hours' : '/ 12 hours'}
              </span>
            </div>

            {/* Highlighted Free Prasadam directly below price and above booking button */}
            <div
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 3,
                  marginBottom: '0.9rem',
                  maxWidth: '460px'
                } as React.CSSProperties
              }
            >
              <PrasadamHighlight unit={displayedUnit} mode="card" compact />
            </div>

            {showAvailabilityStatus && displayedStatus && (
              <div
                role="status"
                className="vdr-stage__stagger-item"
                style={
                  {
                    '--stagger': 3,
                    display: 'inline-block',
                    marginBottom: '0.85rem',
                    padding: '0.34rem 0.78rem',
                    borderRadius: '4px',
                    backgroundColor: displayedStatus.bg,
                    color: displayedStatus.color,
                    border: `1px solid ${displayedStatus.border}`,
                    fontSize: '0.78rem',
                    fontWeight: 700
                  } as React.CSSProperties
                }
              >
                {displayedStatus.label}
              </div>
            )}

            <p
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 3,
                  margin: '0 0 0.95rem 0',
                  fontSize: '0.94rem',
                  lineHeight: 1.6,
                  color: '#EFEAE0',
                  maxWidth: '500px'
                } as React.CSSProperties
              }
            >
              {displayedUnit.description}
            </p>

            {/* Verified Capacity, Bathroom & Gallery Chips */}
            <div
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 4,
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.45rem',
                  marginBottom: '1rem'
                } as React.CSSProperties
              }
            >
              <span
                style={{
                  fontSize: '0.75rem',
                  padding: '0.26rem 0.65rem',
                  backgroundColor: 'rgba(247, 244, 237, 0.14)',
                  border: '1px solid rgba(232, 223, 208, 0.34)',
                  borderRadius: '4px',
                  color: '#F7F4ED'
                }}
              >
                {displayedCapacityLabel}
              </span>
              <span
                style={{
                  fontSize: '0.75rem',
                  padding: '0.26rem 0.65rem',
                  backgroundColor: 'rgba(247, 244, 237, 0.14)',
                  border: '1px solid rgba(232, 223, 208, 0.34)',
                  borderRadius: '4px',
                  color: '#F7F4ED'
                }}
              >
                Bath: {displayedUnit.bathroomType}
              </span>
              {Array.isArray(displayedUnit.amenities) &&
                displayedUnit.amenities.slice(0, 4).map((amenity, idx) => (
                  <span
                    key={`${amenity}-${idx}`}
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.26rem 0.65rem',
                      backgroundColor: 'rgba(226, 184, 87, 0.16)',
                      border: '1px solid rgba(226, 184, 87, 0.38)',
                      borderRadius: '4px',
                      color: '#FAF6ED'
                    }}
                  >
                    {amenity}
                  </span>
                ))}
              {displayedPhotoSet.gallery.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setGalleryActiveSlug(
                      showingGalleryOnDisplayed ? null : effectiveDisplayedSlug
                    )
                  }
                  className="vdr-stage__gallery-btn"
                  style={{
                    fontSize: '0.75rem',
                    padding: '0.26rem 0.72rem',
                    backgroundColor: showingGalleryOnDisplayed
                      ? '#E2B857'
                      : 'rgba(165, 138, 92, 0.32)',
                    border: '1px solid #E2B857',
                    borderRadius: '4px',
                    color: showingGalleryOnDisplayed ? '#161310' : '#F7F4ED',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {showingGalleryOnDisplayed
                    ? `Show ${displayedUnit.name} Photo`
                    : displayedPhotoSet.gallery.some((g) => g.src1200.includes('shared-bath'))
                      ? 'View Shared Bathroom'
                      : 'View Room Gallery'}
                </button>
              )}
            </div>

            {showAvailabilityStatus &&
              displayedIsHall &&
              displayedStatus &&
              displayedStatus.beds.length > 0 && (
                <div
                  className="vdr-stage__stagger-item"
                  style={
                    {
                      '--stagger': 4,
                      display: 'flex',
                      gap: '0.35rem',
                      flexWrap: 'wrap',
                      marginBottom: '1rem'
                    } as React.CSSProperties
                  }
                >
                  {displayedStatus.beds.map((bed) => (
                    <span
                      key={bed._id}
                      style={{
                        fontSize: '0.72rem',
                        padding: '0.22rem 0.55rem',
                        borderRadius: '4px',
                        backgroundColor: bed.available ? '#F0FDF4' : '#FFF5F5',
                        color: bed.available ? '#15803D' : '#991B1B',
                        fontWeight: 700
                      }}
                    >
                      Bed #{bed.bedNumber}:{' '}
                      {hasSelectedStayWindow && hasLiveAvailability
                        ? bed.available
                          ? 'Open'
                          : 'Booked'
                        : '₹300'}
                    </span>
                  ))}
                </div>
              )}

            {/* Booking & Unit Details CTAs */}
            <div
              className="vdr-stage__stagger-item"
              style={
                {
                  '--stagger': 5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.85rem',
                  flexWrap: 'wrap'
                } as React.CSSProperties
              }
            >
              <Link
                to={displayedHref}
                className="btn vdr-stage__cta"
                style={{
                  backgroundColor: displayedIsHall ? '#E2B857' : '#F7F4ED',
                  color: '#1A1715',
                  borderColor: displayedIsHall ? '#E2B857' : '#F7F4ED',
                  padding: '0.78rem 1.65rem',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em'
                }}
              >
                {displayedCtaLabel} →
              </Link>
              <Link
                to={`/rooms/${effectiveDisplayedSlug}`}
                className="vdr-stage__details-link"
                style={{
                  fontSize: '0.78rem',
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: '#E8DFD0',
                  fontWeight: 600,
                  padding: '0.45rem 0.25rem',
                  textDecoration: 'underline',
                  textUnderlineOffset: '4px'
                }}
              >
                Room Details
              </Link>
            </div>
          </div>

          {/* Lower Right: Room Thumbnail Cards Strip */}
          <div className="vdr-stage__thumbs-wrap">
            <div
              className="vdr-stage__thumbs-row"
              role="group"
              aria-label="Select an accommodation to reveal its photo"
            >
              {orderedUnits.map((acc, idx) => {
                const slug = resolveUnitSlug(acc);
                const isSelected = slug === effectiveVisualSlug;
                const photo = getUnitPhotoSet(acc).primary;
                const isHall = acc.type === 'HALL';
                // Rotating queue puts upcoming cards forward on desktop while keeping Room 1..Hall stable in DOM
                const queueOrder =
                  (idx - activeCanonicalIdx - 1 + orderedUnits.length) %
                  orderedUnits.length;

                return (
                  <button
                    key={acc._id}
                    ref={(el) => {
                      thumbRefs.current[slug] = el;
                    }}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`Reveal ${acc.name} — ₹${acc.pricePerDay}${isHall ? ' per bed per 12h' : ' per 12h'}`}
                    onClick={() => void activateUnitReveal(slug)}
                    onMouseEnter={() =>
                      void preloadAndDecode(
                        photo.src1200,
                        decodedCacheRef.current,
                        inFlightDecodeRef.current
                      )
                    }
                    onFocus={() =>
                      void preloadAndDecode(
                        photo.src1200,
                        decodedCacheRef.current,
                        inFlightDecodeRef.current
                      )
                    }
                    onKeyDown={(e) => handleThumbKeyDown(e, idx)}
                    className={`vdr-thumb-card ${isSelected ? 'vdr-thumb-card--active' : ''}`}
                    style={{ order: queueOrder }}
                  >
                    <img
                      src={photo.src640}
                      srcSet={`${photo.src640} 640w, ${photo.src1200} 1200w`}
                      sizes="(max-width: 959px) 184px, 190px"
                      width={photo.width}
                      height={photo.height}
                      alt={photo.alt}
                      loading={idx === 0 ? 'eager' : 'lazy'}
                      decoding="async"
                      className="vdr-thumb-card__img"
                    />
                    <div className="vdr-thumb-card__scrim" aria-hidden="true" />
                    {isSelected && (
                      <span className="vdr-thumb-card__badge">Viewing</span>
                    )}
                    <div className="vdr-thumb-card__meta">
                      <span
                        style={{
                          fontFamily: 'var(--font-serif)',
                          fontSize: '0.96rem',
                          fontWeight: 600,
                          lineHeight: 1.15,
                          color: '#F7F4ED'
                        }}
                      >
                        {acc.name}
                      </span>
                      <span
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: '0.76rem',
                          color: '#E2B857',
                          fontWeight: 600,
                          marginTop: '0.18rem'
                        }}
                      >
                        ₹{acc.pricePerDay}
                        <span style={{ color: '#E8DFD0', fontWeight: 400 }}>
                          {isHall ? '/bed/12h' : '/12h'}
                        </span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Crawler / Assistive Direct Unit Links (Preserves all 4 room descriptions & booking URLs in SSR HTML) */}
      <nav
        aria-label="Direct booking and room details links"
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0
        }}
      >
        {orderedUnits.map((acc) => {
          const s = resolveUnitSlug(acc);
          return (
            <div key={acc._id}>
              <Link to={getCanonicalBookingPath(acc, activeFilters)}>
                {acc.name} — ₹{acc.pricePerDay} {acc.type === 'HALL' ? '/ bed / 12h' : '/ 12h'}
              </Link>
              <Link to={`/rooms/${s}`}>
                {acc.name} Details
              </Link>
            </div>
          );
        })}
      </nav>
    </div>
  );
};
