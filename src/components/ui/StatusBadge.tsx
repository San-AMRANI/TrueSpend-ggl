import React from 'react';
import { cn } from '../../lib/utils';
import {
  STATUS_DOT_CLASSES,
  STATUS_SEMANTIC_CLASSES,
  type SemanticStatus,
} from '../../shared/design/tokens';

interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status?: SemanticStatus;
  showDot?: boolean;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status = 'neutral',
  showDot = false,
  size = 'sm',
  className,
  children,
  ...props
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 rounded-md border font-medium leading-tight whitespace-nowrap',
      size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
      STATUS_SEMANTIC_CLASSES[status],
      className
    )}
    {...props}
  >
    {showDot && (
      <span
        aria-hidden="true"
        className={cn('h-1.5 w-1.5 rounded-full shrink-0', STATUS_DOT_CLASSES[status])}
      />
    )}
    {children}
  </span>
);
