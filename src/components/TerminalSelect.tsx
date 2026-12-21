import React, { Children, isValidElement, SelectHTMLAttributes, forwardRef } from 'react';
import TerminalDropdown, { TerminalDropdownOption } from './TerminalDropdown';

export interface TerminalSelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  containerClassName?: string;
  sizeVariant?: 'sm' | 'base' | 'md';
  chevronColorClass?: string;
}

function extractOptionsFromChildren(children: React.ReactNode): TerminalDropdownOption[] {
  const result: TerminalDropdownOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ value?: string | number; disabled?: boolean; children?: React.ReactNode }>(child)) {
      return;
    }
    if (child.type === 'option') {
      const label =
        typeof child.props.children === 'string' || typeof child.props.children === 'number'
          ? String(child.props.children)
          : Children.toArray(child.props.children)
              .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
              .join('');
      const value =
        child.props.value !== undefined ? String(child.props.value) : label;
      result.push({
        value,
        label,
        disabled: Boolean(child.props.disabled),
      });
    } else if (child.type === React.Fragment) {
      result.push(...extractOptionsFromChildren(child.props.children));
    }
  });
  return result;
}

export const TerminalSelect = forwardRef<HTMLSelectElement, TerminalSelectProps>(
  (
    {
      className = '',
      containerClassName = 'relative inline-block',
      sizeVariant = 'md',
      chevronColorClass = 'text-zinc-400',
      value,
      defaultValue,
      onChange,
      disabled,
      id,
      name,
      'aria-label': ariaLabel,
      title,
      children,
    },
    _ref
  ) => {
    const options = extractOptionsFromChildren(children);
    const currentValue =
      value !== undefined
        ? String(value)
        : defaultValue !== undefined
          ? String(defaultValue)
          : options[0]?.value ?? '';

    const handleDropdownChange = (nextValue: string) => {
      if (!onChange) return;
      const syntheticEvent = {
        target: { value: nextValue, name: name ?? '' },
        currentTarget: { value: nextValue, name: name ?? '' },
      } as React.ChangeEvent<HTMLSelectElement>;
      onChange(syntheticEvent);
    };

    return (
      <TerminalDropdown
        id={id}
        name={name}
        value={currentValue}
        onChange={handleDropdownChange}
        options={options}
        disabled={disabled}
        aria-label={ariaLabel}
        title={title}
        sizeVariant={sizeVariant}
        containerClassName={containerClassName}
        triggerClassName={className}
        chevronColorClass={chevronColorClass}
      />
    );
  }
);

TerminalSelect.displayName = 'TerminalSelect';

export default TerminalSelect;
