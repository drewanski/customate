import React, { useId } from 'react';
import { Loader2 } from 'lucide-react';

type StudioButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type StudioSize = 'sm' | 'md' | 'lg';

export interface StudioButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: StudioButtonVariant;
  size?: StudioSize;
  loading?: boolean;
}

export function StudioButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}: StudioButtonProps) {
  return (
    <button
      {...props}
      className={`studio-button studio-button--${variant} studio-button--${size} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export interface StudioCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const cardPadding: Record<NonNullable<StudioCardProps['padding']>, string> = {
  none: '',
  sm: 'p-2',
  md: 'p-4',
  lg: 'p-6',
};

export function StudioCard({ padding = 'none', className = '', ...props }: StudioCardProps) {
  return <div {...props} className={`studio-card ${cardPadding[padding]} ${className}`} />;
}

export interface StudioTabProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active: boolean;
}

export function StudioTab({ active, className = '', ...props }: StudioTabProps) {
  return (
    <button
      {...props}
      type={props.type ?? 'button'}
      aria-pressed={active}
      className={`studio-tab ${className}`}
    />
  );
}

export function StudioTooltip({
  content,
  children,
}: {
  content: string;
  children: React.ReactNode;
}) {
  const tooltipId = useId();
  return (
    <span className="studio-tooltip">
      {React.isValidElement(children)
        ? React.cloneElement(children as React.ReactElement<{ 'aria-describedby'?: string }>, {
            'aria-describedby': tooltipId,
          })
        : children}
      <span id={tooltipId} role="tooltip" className="studio-tooltip__content">
        {content}
      </span>
    </span>
  );
}

export type StudioBadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'inverse';

export function StudioBadge({
  tone = 'neutral',
  className = '',
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: StudioBadgeTone }) {
  return <span {...props} className={`studio-badge studio-badge--${tone} ${className}`} />;
}
