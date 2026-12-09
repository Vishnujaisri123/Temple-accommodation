import React, { useEffect, useRef, useState, useCallback, memo } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SmoothScrollContext } from './smoothScrollContext';

gsap.registerPlugin(ScrollTrigger);

// Isolated Floating 'Return to Darshan' Button
const ScrollToTopButton = memo(({ scrollTo }: { scrollTo: (target: number, options?: { duration?: number }) => void }) => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let ticking = false;
    const handleScrollCheck = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const shouldShow = window.scrollY > 800;
          setShow(prev => (prev !== shouldShow ? shouldShow : prev));
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScrollCheck, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScrollCheck);
    };
  }, []);

  if (!show) return null;

  return (
    <button
      type="button"
      onClick={() => scrollTo(0, { duration: 1.4 })}
      aria-label="Return to top of page"
      style={{
        position: 'fixed',
        bottom: '2rem',
        right: '2rem',
        zIndex: 90,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.5rem',
        backgroundColor: '#49382B',
        color: '#F7F4ED',
        border: '1px solid #A58A5C',
        borderRadius: '2px',
        padding: '0.65rem 1.25rem',
        fontSize: '0.82rem',
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        fontWeight: 500,
        cursor: 'pointer',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
        transition: 'transform 0.2s ease, box-shadow 0.2s ease',
        animation: 'fadeInUp 0.3s ease-out forwards'
      }}
    >
      <span>Back to Top ↑</span>
    </button>
  );
});

interface SmoothScrollProviderProps {
  children: ReactNode;
}

export const SmoothScrollProvider: React.FC<SmoothScrollProviderProps> = ({ children }) => {
  const [lenisInstance, setLenisInstance] = useState<Lenis | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const location = useLocation();

  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.15,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      smoothWheel: true,
      wheelMultiplier: 1.0,
      touchMultiplier: 1.0,
      infinite: false
    });

    lenisRef.current = lenis;
    const initTimer = window.setTimeout(() => setLenisInstance(lenis), 0);

    const handleScroll = () => {
      ScrollTrigger.update();
    };
    lenis.on('scroll', handleScroll);

    const updateTicker = (time: number) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(updateTicker);
    gsap.ticker.lagSmoothing(500, 33);

    const handleAnchorClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('a');
      if (!target) return;
      const href = target.getAttribute('href');
      if (href && href.startsWith('#') && href.length > 1) {
        const elem = document.querySelector(href);
        if (elem) {
          e.preventDefault();
          lenis.scrollTo(elem as HTMLElement, { offset: -64, duration: 1.2 });
        }
      }
    };

    document.addEventListener('click', handleAnchorClick);

    return () => {
      window.clearTimeout(initTimer);
      document.removeEventListener('click', handleAnchorClick);
      gsap.ticker.remove(updateTicker);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  // Scroll to target hash section (e.g. /#location, /#facilities) or reset to top
  useEffect(() => {
    if (location.hash) {
      let attempts = 0;
      const tryScrollToHash = () => {
        const elem = document.querySelector(location.hash);
        if (elem) {
          if (lenisRef.current) {
            lenisRef.current.scrollTo(elem as HTMLElement, { offset: -64, duration: 1.0 });
          } else {
            elem.scrollIntoView({ behavior: 'smooth' });
          }
          return;
        }
        attempts += 1;
        if (attempts < 10) {
          window.setTimeout(tryScrollToHash, 80);
        }
      };
      const timer = window.setTimeout(tryScrollToHash, 50);
      return () => window.clearTimeout(timer);
    }

    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    } else if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
    return undefined;
  }, [location.pathname, location.hash]);

  const scrollTo = useCallback((
    target: string | number | HTMLElement,
    options?: { offset?: number; duration?: number; immediate?: boolean }
  ) => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(target, options);
    } else {
      if (typeof target === 'string') {
        const elem = document.querySelector(target);
        elem?.scrollIntoView({ behavior: 'smooth' });
      } else if (typeof target === 'number') {
        window.scrollTo({ top: target, behavior: 'smooth' });
      } else if (target instanceof HTMLElement) {
        target.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }, []);

  return (
    <SmoothScrollContext.Provider value={{ lenis: lenisInstance, scrollTo }}>
      {children}
      <ScrollToTopButton scrollTo={scrollTo} />
      <style>{`
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </SmoothScrollContext.Provider>
  );
};
