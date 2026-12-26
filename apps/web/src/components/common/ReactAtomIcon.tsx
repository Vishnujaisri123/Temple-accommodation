import React from 'react';

interface ReactAtomIconProps {
  size?: number;
}

/**
 * Small decorative React atom icon matching the button's current text color.
 * Geometry mirrors the local asset apps/web/src/assets/react.svg.
 */
export const ReactAtomIcon: React.FC<ReactAtomIconProps> = ({ size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="-11.5 -10.23174 23 20.46348"
    fill="none"
    aria-hidden="true"
    focusable="false"
    style={{ display: 'inline-block', flexShrink: 0 }}
  >
    <circle cx="0" cy="0" r="2.05" fill="currentColor" />
    <g stroke="currentColor" strokeWidth="1.2" fill="none">
      <ellipse rx="11" ry="4.2" />
      <ellipse rx="11" ry="4.2" transform="rotate(60)" />
      <ellipse rx="11" ry="4.2" transform="rotate(120)" />
    </g>
  </svg>
);
