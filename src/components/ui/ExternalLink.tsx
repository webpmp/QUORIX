import React from 'react';
import { ExternalLink as ExternalLinkIcon } from 'lucide-react';
import { UI_CLASSES } from '../../design/tokens';

export interface ExternalLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  showIcon?: boolean;
  iconSize?: number;
  children: React.ReactNode;
}

export const ExternalLink: React.FC<ExternalLinkProps> = ({
  target = '_blank',
  rel = 'noopener noreferrer',
  showIcon = true,
  iconSize = 10,
  className = '',
  children,
  ...rest
}) => {
  return (
    <a
      target={target}
      rel={rel}
      className={`${UI_CLASSES.externalLink} ${className}`.trim()}
      {...rest}
    >
      <span>{children}</span>
      {showIcon && <ExternalLinkIcon size={iconSize} className="shrink-0" aria-hidden="true" />}
    </a>
  );
};
