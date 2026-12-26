import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageTransitionContext } from './pageTransitionStore';

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Reference-inspired soft easing: blend of linear (55%) and quadratic ease-in-out (45%)
const softEase = (x: number): number => {
  const c = Math.max(0, Math.min(1, x));
  const quad = c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
  return c * 0.55 + quad * 0.45;
};

// Tuned SPA rhythm inspired by Floral Flossy's wipe.js contour sweep (snappier for client routing)
const IN_MS = 460;
const HOLD_MS = 90;
const OUT_MS = 540;
const SAFETY_MS = 2200;

interface PageTransitionProviderProps {
  children: ReactNode;
}

/**
 * Curved contour curtain transition adapted from Floral Flossy's wipe.js in VDR
 * charcoal + antique gold. Preserves URLs, query parameters, hash links,
 * browser Back/Forward, rapid-click synchronization, and instant reduced motion.
 */
export const PageTransitionProvider: React.FC<PageTransitionProviderProps> = ({
  children
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const epochRef = useRef<number>(0);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const clearTimers = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const hideCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.style.display = 'none';
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setIsTransitioning(false);
  }, []);

  const drawContours = useCallback((mode: 'in' | 'out', progress: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const fillBase = isDark ? '#1A1612' : '#2E231B';
    const goldStroke = isDark ? 'rgba(226, 184, 87, 0.28)' : 'rgba(226, 184, 87, 0.36)';

    const lines = Math.max(18, Math.min(44, Math.round(w / 28)));
    const stepW = w / lines;
    const e = softEase(progress);

    if (mode === 'in') {
      // Curved contour ribbons sweep in from left and thicken to cover viewport cleanly
      for (let i = 0; i <= lines; i++) {
        const delay = (i / lines) * 0.42;
        const local = Math.max(0, Math.min(1, (e - delay) / 0.58));
        if (local <= 0.001) continue;
        const xBase = i * stepW;
        const thick = stepW * 1.18 * local;

        ctx.beginPath();
        ctx.moveTo(xBase - thick * 0.5, 0);
        ctx.quadraticCurveTo(
          xBase + w * 0.055 - thick * 0.5,
          h * 0.5,
          xBase - w * 0.025 - thick * 0.5,
          h
        );
        ctx.lineTo(xBase - w * 0.025 + thick * 0.5 + 1.5, h);
        ctx.quadraticCurveTo(
          xBase + w * 0.055 + thick * 0.5 + 1.5,
          h * 0.5,
          xBase + thick * 0.5 + 1.5,
          0
        );
        ctx.closePath();
        ctx.fillStyle = fillBase;
        ctx.fill();

        if (i % 5 === 0 && local < 0.92) {
          ctx.strokeStyle = goldStroke;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }
      if (progress >= 0.98) {
        ctx.fillStyle = fillBase;
        ctx.fillRect(0, 0, w, h);
      }
    } else {
      // Radial curved ribbons thin and peel outward from top-left revealing the incoming page
      const maxR = Math.hypot(w, h) * 1.08;
      const originX = -w * 0.08;
      const originY = -h * 0.22;
      const ringCount = Math.max(16, Math.min(34, Math.round(maxR / 46)));
      const ringW = maxR / ringCount;

      for (let i = 0; i <= ringCount; i++) {
        const delay = (i / ringCount) * 0.44;
        const local = Math.max(0, Math.min(1, (e - delay) / 0.56));
        const remain = 1 - local;
        if (remain <= 0.004) continue;
        const rMid = (i + 0.5) * ringW;
        ctx.beginPath();
        ctx.arc(originX, originY, rMid, 0, Math.PI * 2);
        ctx.strokeStyle = i % 6 === 0 && remain < 0.85 ? goldStroke : fillBase;
        ctx.lineWidth = ringW * 1.24 * remain + 1;
        ctx.stroke();
        if (i % 6 === 0 && remain < 0.85) {
          ctx.beginPath();
          ctx.arc(originX, originY, rMid, 0, Math.PI * 2);
          ctx.strokeStyle = fillBase;
          ctx.lineWidth = Math.max(0, ringW * 1.24 * remain - 1.5);
          ctx.stroke();
        }
      }
    }
  }, []);

  const focusMainAfterNav = useCallback((hasHash: boolean) => {
    if (hasHash) return;
    window.requestAnimationFrame(() => {
      const mainEl = document.querySelector('main');
      if (mainEl) {
        if (!mainEl.hasAttribute('tabindex')) {
          mainEl.setAttribute('tabindex', '-1');
        }
        (mainEl as HTMLElement).focus({ preventScroll: true });
      }
    });
  }, []);

  const navigateWithTransition = useCallback(
    (to: string) => {
      if (typeof window === 'undefined') {
        navigate(to);
        return;
      }

      const targetUrl = new URL(to, window.location.origin);
      const isSamePathAndSearch =
        targetUrl.pathname === location.pathname &&
        targetUrl.search === location.search;

      // In-page hash jumps or same-page clicks use direct native navigation
      if (isSamePathAndSearch || (targetUrl.hash && targetUrl.pathname === location.pathname)) {
        navigate(to);
        return;
      }

      // Respect reduced motion instantaneously
      if (prefersReducedMotion() || !canvasRef.current) {
        clearTimers();
        hideCanvas();
        navigate(to);
        if (!targetUrl.hash) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
        focusMainAfterNav(Boolean(targetUrl.hash));
        return;
      }

      // Cancel any in-flight transition cleanly so rapid clicks always win
      const myEpoch = ++epochRef.current;
      clearTimers();
      setIsTransitioning(true);

      const canvas = canvasRef.current;
      canvas.style.display = 'block';

      safetyTimerRef.current = window.setTimeout(() => {
        if (epochRef.current === myEpoch) {
          clearTimers();
          hideCanvas();
        }
      }, SAFETY_MS);

      const startIn = performance.now();
      const tickIn = (now: number) => {
        if (epochRef.current !== myEpoch) return;
        const p = Math.min(1, (now - startIn) / IN_MS);
        drawContours('in', p);
        if (p < 1) {
          rafRef.current = window.requestAnimationFrame(tickIn);
          return;
        }

        // Route switch happens completely underneath the covered curtain (zero flash)
        navigate(to);
        if (!targetUrl.hash) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }

        holdTimerRef.current = window.setTimeout(() => {
          if (epochRef.current !== myEpoch) return;
          const startOut = performance.now();
          const tickOut = (nowOut: number) => {
            if (epochRef.current !== myEpoch) return;
            const pOut = Math.min(1, (nowOut - startOut) / OUT_MS);
            drawContours('out', pOut);
            if (pOut < 1) {
              rafRef.current = window.requestAnimationFrame(tickOut);
            } else {
              clearTimers();
              hideCanvas();
              focusMainAfterNav(Boolean(targetUrl.hash));
            }
          };
          rafRef.current = window.requestAnimationFrame(tickOut);
        }, HOLD_MS);
      };

      rafRef.current = window.requestAnimationFrame(tickIn);
    },
    [clearTimers, drawContours, focusMainAfterNav, hideCanvas, location.pathname, location.search, navigate]
  );

  // Browser Back/Forward immediately clears any stuck overlay
  useEffect(() => {
    const onPopState = () => {
      epochRef.current += 1;
      clearTimers();
      hideCanvas();
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      clearTimers();
    };
  }, [clearTimers, hideCanvas]);

  return (
    <PageTransitionContext.Provider value={{ navigateWithTransition, isTransitioning }}>
      {children}
      <canvas
        ref={canvasRef}
        id="vdr-page-wipe"
        aria-hidden="true"
        className="vdr-page-wipe"
        style={{ display: 'none' }}
      />
    </PageTransitionContext.Provider>
  );
};
