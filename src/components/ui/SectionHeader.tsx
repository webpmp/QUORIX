import React from 'react';
import { UI_CLASSES } from '../../design/tokens';

export interface SectionHeaderProps extends React.HTMLAttributes<HTMLElement> {
  /** Render as a specific heading element or div/span. Defaults to `h3`. */
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'div' | 'span';
  /** Show a subtle bottom divider rule (`border-b border-[#3a3a3a] pb-1`). */
  bordered?: boolean;
  children: React.ReactNode;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  as: Tag = 'h3',
  bordered = false,
  className = '',
  children,
  ...rest
}) => {
  const classes = [
    UI_CLASSES.sectionHeader,
    bordered ? UI_CLASSES.sectionHeaderBorder : '',
    'select-none',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Tag className={classes} {...rest}>
      {children}
    </Tag>
  );
};
