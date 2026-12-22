import React from 'react';
import { AlertCircle, Inbox, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './Button';

interface StatePanelProps {
  variant: 'loading' | 'empty' | 'error';
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const StatePanel: React.FC<StatePanelProps> = ({
  variant,
  title,
  description,
  actionLabel,
  onAction,
  className,
}) => {
  const isError = variant === 'error';
  const isLoading = variant === 'loading';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={cn(
        'flex flex-col items-center justify-center text-center rounded-xl border px-6 py-10',
        isError
          ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20'
          : 'border-dashed border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40',
        className
      )}
    >
      <div
        className={cn(
          'mb-3 flex h-10 w-10 items-center justify-center rounded-full',
          isError
            ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
            : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
        )}
      >
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600 dark:text-indigo-400" />
        ) : isError ? (
          <AlertCircle className="h-5 w-5" />
        ) : (
          <Inbox className="h-5 w-5" />
        )}
      </div>
      <h4 className="font-display text-sm font-semibold text-gray-900 dark:text-white">{title}</h4>
      {description && (
        <p className="mt-1 max-w-md text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <Button
          type="button"
          variant={isError ? 'outline' : 'default'}
          size="sm"
          onClick={onAction}
          className="mt-4"
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
