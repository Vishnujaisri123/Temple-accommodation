import React, { useEffect, useState, useCallback, memo } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SmoothScrollContext } from './smoothScrollContext';

gsap.registerPlugin(ScrollTrigger);

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ScrollToTopButton = memo(({ scrollTo }: { scrollTo: (target: number) => void }) => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let ticking = false;
    const handleScrollCheck = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const shouldShow = window.scrollY > 800;
          setShow((prev) => (prev !== shouldShow ? shouldShow : prev));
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
      onClick={() => scrollTo(0)}
      aria-label="Return to top of page"
      className="vdr-btn vdr-btn--compact"
      style={{
        position: 'fixed',
        bottom: '1.5rem',
        right: '1.5rem',
        zIndex: 90,
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)'
      }}
    >
      <span>Back to Top ↑</span>
    </button>
  );
});

interface SmoothScrollProviderProps {
  children: ReactNode;
}

/**
 * Provides native, zero-lag scrolling across the entire site (removing Lenis wheel
 * interception and continuous ticker overhead) while preserving hash navigation
 * and the SmoothScrollContext API used by the protected GLB opening CTA.
 */
export const SmoothScrollProvider: React.FC<SmoothScrollProviderProps> = ({ children }) => {
  const location = useLocation();

  const scrollTo = useCallback(
    (
      target: string | number | HTMLElement,
      options?: { offset?: number; duration?: number; immediate?: boolean }
    ) => {
      if (typeof window === 'undefined') return;
      const offset = options?.offset ?? 0;
      const behavior: ScrollBehavior =
        options?.immediate || prefersReducedMotion() ? 'auto' : 'smooth';

      if (typeof target === 'number') {
        window.scrollTo({ top: Math.max(0, target + offset), behavior });
        return;
      }

      const elem =
        typeof target === 'string'
          ? (document.querySelector(target) as HTMLElement | null)
          : target;

      if (!elem) return;
      const top = Math.max(0, elem.getBoundingClientRect().top + window.scrollY + offset);
      window.scrollTo({ top, behavior });
    },
    []
  );

  // Smooth native scroll for in-page anchor links (e.g. href="#rooms")
  useEffect(() => {
    const handleAnchorClick = (e: MouseEvent) => {
      const target = (e.target as HTMLElement).closest('a');
      if (!target) return;
      const href = target.getAttribute('href');
      if (href && href.startsWith('#') && href.length > 1) {
        const elem = document.querySelector(href) as HTMLElement | null;
        if (elem) {
          e.preventDefault();
          scrollTo(elem, { offset: -74 });
        }
      }
    };

    document.addEventListener('click', handleAnchorClick);
    return () => document.removeEventListener('click', handleAnchorClick);
  }, [scrollTo]);

  // Handle cross-route hash navigation (e.g. /rooms -> /#location, /#facilities)
  useEffect(() => {
    if (location.hash) {
      let cancelled = false;
      let userInterrupted = false;
      const onUserScroll = () => {
        userInterrupted = true;
      };
      window.addEventListener('wheel', onUserScroll, { passive: true, once: true });
      window.addEventListener('touchstart', onUserScroll, { passive: true, once: true });

      const alignToHash = (immediate: boolean) => {
        if (cancelled || userInterrupted) return false;
        const elem = document.querySelector(location.hash) as HTMLElement | null;
        if (!elem) return false;
        ScrollTrigger.refresh();
        const top = Math.max(0, elem.getBoundingClientRect().top + window.scrollY - 74);
        window.scrollTo({
          top,
          behavior: immediate || prefersReducedMotion() ? 'auto' : 'smooth'
        });
        return true;
      };

      const timers: number[] = [];
      let attempts = 0;
      const poll = () => {
        if (cancelled || userInterrupted) return;
        const found = alignToHash(false);
        attempts += 1;
        if (!found && attempts < 14) {
          timers.push(window.setTimeout(poll, 100));
        }
      };

      timers.push(window.setTimeout(poll, 60));
      // Re-align after lazy-loaded GLB section mounts its layout height
      timers.push(window.setTimeout(() => alignToHash(true), 450));
      timers.push(window.setTimeout(() => alignToHash(true), 1000));

      return () => {
        cancelled = true;
        timers.forEach((t) => window.clearTimeout(t));
        window.removeEventListener('wheel', onUserScroll);
        window.removeEventListener('touchstart', onUserScroll);
      };
    }

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    return undefined;
  }, [location.pathname, location.hash]);

  return (
    <SmoothScrollContext.Provider value={{ lenis: null, scrollTo }}>
      {children}
      <ScrollToTopButton scrollTo={scrollTo} />
    </SmoothScrollContext.Provider>
  );
};
