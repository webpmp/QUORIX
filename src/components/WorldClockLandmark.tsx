import type { WorldClockCode } from './worldClockUtils';

interface WorldClockLandmarkProps {
  city: WorldClockCode;
}

export function WorldClockLandmark({ city }: WorldClockLandmarkProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="w-[22px] h-[22px] shrink-0 text-zinc-400"
    >
      {city === 'NYC' && (
        <>
          <path d="M8 22h8M9 22v-4h6v4M10 18l1-8h2l1 8M13 11l4-4V5M16 5h2M17 2v1M9 7l1 1M12 6v1M15 9l-1 .5" />
          <circle cx="12" cy="9" r="1" />
        </>
      )}
      {city === 'LON' && (
        <>
          <path d="M7 22h10M9 22V6h6v16M9 6l3-4 3 4M9 13h6M12 16v6" />
          <circle cx="12" cy="9.5" r="2" />
        </>
      )}
      {city === 'TYO' && (
        <path d="M12 2v5M5 22c4-6 5.5-10 6-15h2c.5 5 2 9 6 15M9.5 14h5M7.5 18h9" />
      )}
      {city === 'HKG' && (
        <path d="M3 17h18l-3 4H6zM12 17V3M11 4C7 6 5 10 5 14h6M13 6c3 1.5 5 4 5 8h-5M7 10h4M13 10h3" />
      )}
      {city === 'FRA' && (
        <path d="M2 22h20M4 22v-9h4v9M10 22V8l2-3 2 3v14M12 5V2M16 22V11h4v11" />
      )}
      {city === 'CHI' && (
        <path d="M4 22h16M6 22V13h3V7h6v9h3v6M10 7V2M14 7V3M12 10v12" />
      )}
      {city === 'SHA' && (
        <>
          <path d="M12 2v3M12 10v5M9 22l2-4M15 22l-2-4M12 18v4M5 22h14" />
          <circle cx="12" cy="7.5" r="2.5" />
          <circle cx="12" cy="17" r="2" />
        </>
      )}
      {city === 'SYD' && (
        <path d="M2 19h20M4 19c0-6 3-10 7-11-1 4 0 8 2 11M11 19c0-5 2-9 6-10-1 4 0 7 1 10M18 19c0-3 1-5 3-6-.5 2 0 4 0 6M4 22h16" />
      )}
    </svg>
  );
}
