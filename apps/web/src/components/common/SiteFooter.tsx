import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getWhatsappUrl } from '../../config/siteConfig';
import { usePropertyInfo } from '../../hooks/usePropertyInfo';
import { getCanonicalBookingPath, type BookingSearchFilters } from '../../utils/bookingFilters';

interface SiteFooterProps {
  activeFilters?: Partial<BookingSearchFilters>;
}

const WORDMARK_WORDS = ['Venkata', 'Durga', 'Rooms'];
const LETTER_STEP_MS = 48;

export const SiteFooter: React.FC<SiteFooterProps> = ({ activeFilters }) => {
  const propertyInfo = usePropertyInfo();
  const footerRef = useRef<HTMLElement | null>(null);
  const wordmarkRef = useRef<HTMLDivElement | null>(null);
  const charRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const [revealed, setRevealed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Wordmark character-by-character rise inspired by Floral Flossy's footer.js:
  // triggers when footer enters view (threshold 0.3), resets only when footer exits completely.
  useEffect(() => {
    const reduce =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    if (reduce) {
      const id = window.setTimeout(() => setRevealed(true), 0);
      return () => window.clearTimeout(id);
    }

    const wm = wordmarkRef.current;
    const foot = footerRef.current;
    if (!wm || !foot || typeof IntersectionObserver === 'undefined') {
      const id = window.setTimeout(() => setRevealed(true), 0);
      return () => window.clearTimeout(id);
    }

    const playChars = (show: boolean) => {
      charRefs.current.forEach((el, idx) => {
        if (!el) return;
        el.getAnimations?.().forEach((a) => a.cancel());
        if (!show) {
          setRevealed(false);
          return;
        }
        el.animate(
          [
            { transform: 'translateY(115%) rotate(5deg)' },
            { transform: 'none' }
          ],
          {
            duration: 1300,
            delay: idx * LETTER_STEP_MS,
            easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
            fill: 'backwards'
          }
        );
      });
      if (show) setRevealed(true);
    };

    const enterObs = new IntersectionObserver(
      (entries) => {
        const last = entries[entries.length - 1];
        if (last?.isIntersecting) {
          playChars(true);
        }
      },
      { threshold: 0.1 }
    );
    const exitObs = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last && !last.isIntersecting) {
        playChars(false);
      }
    });

    enterObs.observe(wm);
    exitObs.observe(foot);
    return () => {
      enterObs.disconnect();
      exitObs.disconnect();
    };
  }, []);

  let runningIdx = 0;

  return (
    <footer ref={footerRef} className="vdr-ed-footer" data-testid="vdr-site-footer">
      <div className="vdr-ed-footer__top">
        <div>
          <div
            style={{
              fontFamily: 'var(--font-telugu)',
              color: '#E2B857',
              fontSize: '0.98rem'
            }}
          >
            సర్వే జనాః సుఖినో భవంతు • వాడపల్లి సన్నిధి
          </div>
          <h2 className="vdr-ed-footer__heading">Plan your peaceful stay</h2>
          <p
            style={{
              color: '#B8B0A6',
              fontSize: '0.9rem',
              margin: '0 0 1.35rem',
              lineHeight: 1.65,
              maxWidth: '38ch',
              fontWeight: 300
            }}
          >
            Clean Vadapalli temple accommodation 200 meters from Sri Venkateswara Swamy Temple. Call for directions or message us directly on WhatsApp.
          </p>
          <a
            href={getWhatsappUrl(
              'Namaste, I would like to inquire about Venkata Durga Rooms (VDR), Vadapalli.'
            )}
            target="_blank"
            rel="noreferrer"
            className="vdr-btn vdr-btn--ivory"
          >
            WhatsApp ({propertyInfo.whatsappDisplay})
          </a>
        </div>

        <div>
          <div className="vdr-ed-footer__label">Explore</div>
          <nav className="vdr-ed-footer__links" aria-label="Footer navigation">
            <Link to="/">The Sanctuary</Link>
            <Link to="/rooms">All Rooms &amp; Hall</Link>
            <Link to="/#facilities">Pilgrim Comfort</Link>
            <Link to="/#location">Location &amp; Directions</Link>
            <Link to="/status">Reservation Status</Link>
            <Link to="/contact">Contact Us</Link>
          </nav>
        </div>

        <div>
          <div className="vdr-ed-footer__label">Reserve Stay</div>
          <div className="vdr-ed-footer__links">
            <Link to={getCanonicalBookingPath('room-1', activeFilters)}>Room 1 — ₹1,000 / 12h</Link>
            <Link to={getCanonicalBookingPath('room-2', activeFilters)}>Room 2 — ₹1,000 / 12h</Link>
            <Link to={getCanonicalBookingPath('room-3', activeFilters)}>Room 3 (Mini) — ₹700 / 12h</Link>
            <Link to={getCanonicalBookingPath('hall', activeFilters)}>Devotee Hall — ₹300 / bed</Link>
          </div>
        </div>

        <div>
          <div className="vdr-ed-footer__label">Call for Directions</div>
          <div className="vdr-ed-footer__links">
            {propertyInfo.phones.map((ph) => (
              <a key={ph.e164} href={ph.telHref}>
                {ph.display}
              </a>
            ))}
            <a href={propertyInfo.mapUrl} target="_blank" rel="noreferrer">
              Open Pin in Google Maps
            </a>
          </div>
          <p style={{ color: '#9C948A', fontSize: '0.78rem', margin: '1rem 0 0', lineHeight: 1.55 }}>
            12-hour darshan intervals (IST). Original Govt. photo ID required at check-in.
          </p>
        </div>
      </div>

      {/* Closing "Venkata Durga Rooms" Character-by-Character Reveal Wordmark */}
      <div
        ref={wordmarkRef}
        className="vdr-wordmark"
        aria-label="Venkata Durga Rooms"
        onMouseLeave={() => setHoveredIdx(null)}
        data-testid="vdr-footer-wordmark"
      >
        {WORDMARK_WORDS.map((word) => (
          <span key={word} className="vdr-wordmark__word" aria-hidden="true">
            {[...word].map((ch, charPos) => {
              const idx = runningIdx++;
              const isNear = hoveredIdx !== null && Math.abs(hoveredIdx - idx) <= 1;
              return (
                <span
                  key={`${word}-${charPos}`}
                  ref={(el) => {
                    charRefs.current[idx] = el;
                  }}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  className={`vdr-wordmark__char ${
                    charPos === 0 ? 'vdr-wordmark__char--initial' : ''
                  } ${revealed ? 'vdr-wordmark__char--settled' : 'vdr-wordmark__char--hidden'}`}
                  style={
                    isNear
                      ? {
                          color: hoveredIdx === idx ? '#E2B857' : '#FAF6ED',
                          transform: hoveredIdx === idx ? 'translateY(-4px)' : 'translateY(-1px)'
                        }
                      : undefined
                  }
                >
                  {ch}
                </span>
              );
            })}
          </span>
        ))}
      </div>

      <div className="vdr-ed-footer__bottom">
        <div>© {new Date().getFullYear()} VDR — Venkata Durga Rooms. Vadapalli Temple Accommodation.</div>
        <div>Sri Venkateswara Swamy Temple Road • 200m Walk</div>
      </div>
    </footer>
  );
};
