import React from 'react';
import {
  getPrasadamInclusion,
  type AccommodationItem,
  type PrasadamIconKind
} from '../../data/accommodations';

/**
 * Reusable temple golden laddu illustration.
 */
export const LadduIcon: React.FC<{ size?: number }> = ({ size = 20 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    focusable="false"
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <radialGradient id="vdr-laddu-grad" cx="38%" cy="32%" r="68%">
        <stop offset="0%" stopColor="#FCE08B" />
        <stop offset="55%" stopColor="#E2A93B" />
        <stop offset="100%" stopColor="#A96F12" />
      </radialGradient>
    </defs>
    {/* Brass prasad bowl rim */}
    <path
      d="M4.5 16.5C5.2 19.3 8.2 21 12 21C15.8 21 18.8 19.3 19.5 16.5"
      stroke="#E2B857"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    {/* Golden Laddu sphere */}
    <circle cx="12" cy="11.5" r="6.8" fill="url(#vdr-laddu-grad)" stroke="#FCE08B" strokeWidth="0.8" />
    {/* Boondi pearl texture accents */}
    <circle cx="9.6" cy="9.4" r="1.05" fill="#FFF2BE" fillOpacity="0.85" />
    <circle cx="13.8" cy="8.9" r="0.9" fill="#9A5B0A" fillOpacity="0.45" />
    <circle cx="14.6" cy="12.2" r="1.05" fill="#9A5B0A" fillOpacity="0.45" />
    <circle cx="10.5" cy="13.5" r="0.95" fill="#9A5B0A" fillOpacity="0.4" />
    <circle cx="12.2" cy="10.9" r="0.85" fill="#FFF2BE" fillOpacity="0.65" />
  </svg>
);

export const PrasadamItemIcon: React.FC<{ kind: PrasadamIconKind; size?: number }> = ({
  size = 20
}) => <LadduIcon size={size} />;

interface PrasadamHighlightProps {
  unit: Pick<AccommodationItem, '_id' | 'name' | 'type' | 'slug'> | string;
  mode?: 'card' | 'review';
  bookedBedCount?: number;
  compact?: boolean;
  className?: string;
}

/**
 * Shared VDR black-and-gold highlight box showcasing free temple prasadam inclusions.
 */
export const PrasadamHighlight: React.FC<PrasadamHighlightProps> = ({
  unit,
  mode = 'card',
  bookedBedCount = 1,
  compact = false,
  className = ''
}) => {
  const inclusion = getPrasadamInclusion(unit, bookedBedCount);
  const rows = mode === 'review' ? inclusion.reviewRows : inclusion.cardRows;

  return (
    <div
      className={`vdr-prasadam-box ${className}`.trim()}
      data-testid="prasadam-highlight"
      style={{
        backgroundColor: '#161310',
        border: '1px solid rgba(226, 184, 87, 0.55)',
        borderLeft: '3px solid #E2B857',
        borderRadius: '6px',
        padding: compact ? '0.6rem 0.78rem' : '0.75rem 0.95rem',
        boxShadow: '0 8px 20px rgba(0, 0, 0, 0.24)',
        color: '#F7F4ED'
      }}
    >
      <div
        style={{
          fontSize: compact ? '0.72rem' : '0.76rem',
          letterSpacing: '0.04em',
          color: '#E2B857',
          fontWeight: 700,
          marginBottom: compact ? '0.35rem' : '0.45rem',
          lineHeight: 1.3
        }}
      >
        {inclusion.heading}
      </div>

      <ul
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: compact ? '0.32rem' : '0.4rem'
        }}
      >
        {rows.map((row) => (
          <li
            key={`${row.icon}-${row.fullText}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.52rem',
              fontSize: compact ? '0.82rem' : '0.88rem',
              lineHeight: 1.35,
              color: '#FAF6ED'
            }}
          >
            <PrasadamItemIcon kind={row.icon} size={compact ? 18 : 20} />
            <span>
              <strong style={{ color: '#E2B857', fontWeight: 700 }}>{row.quantityLabel}</strong>
              {row.textAfterQuantity}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};
