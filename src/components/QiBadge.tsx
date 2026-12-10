import React from 'react';

export const QiBadge: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={`shrink-0 ${className}`}
  >
    <defs>
      <radialGradient id="qi-badge-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#1e3a5f" />
        <stop offset="100%" stopColor="#081226" />
      </radialGradient>
    </defs>
    <circle
      cx="12"
      cy="12"
      r="10.5"
      fill="url(#qi-badge-glow)"
      stroke="#3498db"
      strokeOpacity="0.7"
      strokeWidth="1.2"
    />
    <text
      x="12"
      y="15.5"
      textAnchor="middle"
      fill="#93c5fd"
      fontSize="9.5"
      fontWeight="700"
      fontFamily="monospace"
      letterSpacing="0.5"
    >
      QI
    </text>
  </svg>
);
