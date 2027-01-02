import React from 'react';
import { UI_CLASSES } from '../../design/tokens';

export interface ActionLinkProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
}

export const ActionLink: React.FC<ActionLinkProps> = ({
  type = 'button',
  className = '',
  children,
  ...rest
}) => {
  return (
    <button
      type={type}
      className={`${UI_CLASSES.actionLink} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
};
