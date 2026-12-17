import React from 'react';

interface SortableThProps<K extends string> {
  label: string;
  sortKey: K;
  currentSort: { key: K; dir: 'asc' | 'desc' };
  onSort: (key: K) => void;
  align?: 'left' | 'right';
  className?: string;
  title?: string;
}

export function SortableTh<K extends string>({
  label,
  sortKey,
  currentSort,
  onSort,
  align = 'left',
  className = '',
  title,
}: SortableThProps<K>) {
  const isActive = currentSort.key === sortKey;
  const ariaSort = isActive
    ? currentSort.dir === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';

  return (
    <th
      aria-sort={ariaSort}
      title={title}
      className={`py-2 px-2.5 font-bold whitespace-nowrap ${
        align === 'right' ? 'text-right' : 'text-left'
      } ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 cursor-pointer hover:text-[#ff9900] transition-colors uppercase ${
          isActive ? 'text-[#ff9900]' : 'text-zinc-300'
        }`}
      >
        <span>{label}</span>
        {isActive && (
          <span className="text-xs inline-flex items-center leading-none">{currentSort.dir === 'asc' ? '▲' : '▼'}</span>
        )}
      </button>
    </th>
  );
}

export default SortableTh;
