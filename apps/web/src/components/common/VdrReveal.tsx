import React, { useEffect, useRef, useState } from 'react';

interface VdrRevealProps {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
}

/**
 * Lightweight IntersectionObserver masked rise reveal for editorial headings below the GLB opening.
 * Text remains in rendered HTML, selectable, and immediately visible under prefers-reduced-motion.
 */
export const VdrReveal: React.FC<VdrRevealProps> = ({
  children,
  delayMs = 0,
  className = ''
}) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      const id = window.setTimeout(() => setVisible(true), 0);
      return () => window.clearTimeout(id);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <span ref={ref} className={`vdr-reveal-mask ${className}`.trim()}>
      <span
        className={`vdr-reveal-line ${visible ? 'vdr-reveal-line--in' : ''}`}
        style={{ '--vdr-delay': `${delayMs}ms` } as React.CSSProperties}
      >
        {children}
      </span>
    </span>
  );
};
