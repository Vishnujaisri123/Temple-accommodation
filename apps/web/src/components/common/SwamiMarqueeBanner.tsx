import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface PhrasePart {
  id: string;
  telugu?: boolean;
  italic?: boolean;
  text: string;
}

const BANNER_PHRASES: PhrasePart[] = [
  { id: 'sannidhi', telugu: true, text: 'శ్రీ వేంకటేశ్వర స్వామి సన్నిధి' },
  { id: 'vadapalli', telugu: true, text: 'వాడపల్లి' },
  { id: 'brand', italic: true, text: 'Venkata Durga Rooms' },
  { id: 'cta', italic: true, text: 'Book your stay' }
];

const SEPARATOR_SRC = '/images/swami-separator.webp';
const IDLE_SPEED_PX_S = 45; // Matches measured Floral Flossy #ribbon idle velocity
const MAX_BOOST_SPEED_PX_S = 2200;

/**
 * Scrolling Swami Banner immediately beneath the homepage GLB opening.
 * Typography, padding, separator scale, and scroll-coupled velocity mirror the
 * measured Floral Flossy #ribbon using VDR branding and lightweight Swami art.
 */
export const SwamiMarqueeBanner: React.FC = () => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') return;
    const section = sectionRef.current;
    const track = trackRef.current;
    if (!section || !track) return;

    let halfWidth = Math.max(1, track.scrollWidth / 2);
    let x = -halfWidth * 0.5;
    let dir = 1; // Defaults rightward matching reference #ribbon
    let speed = IDLE_SPEED_PX_S;
    let lastScrollY = window.scrollY;
    let lastTime = performance.now();
    let inView = true;
    let docVisible = document.visibilityState === 'visible';
    let rafId: number | null = null;

    const recalc = () => {
      halfWidth = Math.max(1, track.scrollWidth / 2);
    };

    const resizeObs =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recalc) : null;
    resizeObs?.observe(track);

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              inView = Boolean(entries[0]?.isIntersecting);
            },
            { rootMargin: '120px 0px' }
          )
        : null;
    io?.observe(section);

    const onVis = () => {
      docVisible = document.visibilityState === 'visible';
      lastTime = performance.now();
    };
    document.addEventListener('visibilitychange', onVis);

    const tick = (now: number) => {
      const dt = Math.min(0.06, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const curScrollY = window.scrollY;
      const dy = curScrollY - lastScrollY;
      lastScrollY = curScrollY;

      if (!pausedRef.current && inView && docVisible && dt > 0) {
        if (dy > 0.5) dir = 1;
        else if (dy < -0.5) dir = -1;

        const scrollVel = Math.abs(dy) / dt;
        const targetSpeed = Math.min(
          MAX_BOOST_SPEED_PX_S,
          IDLE_SPEED_PX_S + scrollVel * 0.85
        );
        const lerpAlpha = 1 - Math.exp(-dt * 7);
        speed += (targetSpeed - speed) * lerpAlpha;

        x += dir * speed * dt;
        // Seamless modulo wrapping across half-track width
        while (x >= 0) x -= halfWidth;
        while (x < -halfWidth) x += halfWidth;

        track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObs?.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [reducedMotion]);

  const renderGroup = (keyPrefix: string) => (
    <div className="vdr-swami-banner__group" key={keyPrefix}>
      {[0, 1, 2].map((rep) => (
        <React.Fragment key={`${keyPrefix}-${rep}`}>
          {BANNER_PHRASES.map((part) => (
            <React.Fragment key={`${keyPrefix}-${rep}-${part.id}`}>
              <span
                className={`vdr-swami-banner__phrase ${
                  part.telugu ? 'vdr-swami-banner__phrase--telugu' : ''
                }`}
              >
                {part.italic ? (
                  <em className="vdr-swami-banner__italic">{part.text}</em>
                ) : (
                  part.text
                )}
              </span>
              <img
                src={SEPARATOR_SRC}
                alt=""
                width={36}
                height={36}
                loading="eager"
                decoding="async"
                className="vdr-swami-banner__sep"
              />
            </React.Fragment>
          ))}
        </React.Fragment>
      ))}
    </div>
  );

  return (
    <section
      ref={sectionRef}
      className="vdr-swami-banner"
      aria-label="Sacred Vadapalli announcement banner"
      data-testid="swami-scrolling-banner"
    >
      {/* Screen-reader text exposed exactly once */}
      <p className="vdr-sr-only">
        శ్రీ వేంకటేశ్వర స్వామి సన్నిధి, వాడపల్లి, Venkata Durga Rooms, Book your stay.
      </p>

      {reducedMotion ? (
        <div className="vdr-swami-banner__static" aria-hidden="true">
          {BANNER_PHRASES.map((part, idx) => (
            <React.Fragment key={part.id}>
              <span
                className={`vdr-swami-banner__phrase ${
                  part.telugu ? 'vdr-swami-banner__phrase--telugu' : ''
                }`}
              >
                {part.italic ? (
                  <em className="vdr-swami-banner__italic">{part.text}</em>
                ) : (
                  part.text
                )}
              </span>
              {idx < BANNER_PHRASES.length - 1 && (
                <img
                  src={SEPARATOR_SRC}
                  alt=""
                  width={36}
                  height={36}
                  className="vdr-swami-banner__sep"
                />
              )}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <>
          <div
            ref={trackRef}
            className="vdr-swami-banner__track"
            aria-hidden="true"
          >
            {renderGroup('half-a')}
            {renderGroup('half-b')}
          </div>

          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            aria-pressed={paused}
            aria-label={paused ? 'Resume scrolling banner' : 'Pause scrolling banner'}
            title={paused ? 'Resume banner' : 'Pause banner'}
            className="vdr-swami-banner__toggle"
          >
            {paused ? (
              <Play size={14} aria-hidden="true" />
            ) : (
              <Pause size={14} aria-hidden="true" />
            )}
          </button>
        </>
      )}
    </section>
  );
};
