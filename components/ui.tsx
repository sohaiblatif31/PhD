'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Children, cloneElement, useEffect, type ElementType, type HTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { GlassButton, GlassCard, type GlassButtonProps } from '@/components/liquid-glass';
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast';
import { countdown } from '@/lib/dates';
import { useApp } from '@/lib/store';
import { cn, type Tone } from '@/lib/utils';

export function PageHeader({ title, lede, actions }: { title: string; lede?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 md:mb-8">
      <div className="min-w-0 max-w-2xl">
        <h1 className="page-title">{title}</h1>
        {lede && <p className="mt-2 text-[15px] text-ink-2">{lede}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Chip({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('chip', `tone-${tone}`, className)}>{children}</span>;
}

/** Native select (best picker on iPhone) styled as a coloured pill. */
export function PillSelect<T extends string>({ value, options, tone, onChange, label }: {
  value: T; options: readonly T[]; tone: (v: T) => Tone; onChange: (v: T) => void; label: string;
}) {
  return (
    <select aria-label={label} className={cn('pill-select', `tone-${tone(value)}`)} value={value}
      onClick={e => e.stopPropagation()} onChange={e => onChange(e.target.value as T)}>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

export function Progress({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="bar" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%`, background: pct === 100 ? 'var(--moss)' : undefined }} />
    </div>
  );
}

export function Countdown({ days, className }: { days: number | null; className?: string }) {
  const tone: Tone = days === null ? 'neutral' : days < 0 ? 'red' : days <= 14 ? 'red' : days <= 45 ? 'amber' : 'neutral';
  return <Chip tone={tone} className={cn('num', className)}>{countdown(days)}</Chip>;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-ink-3">{hint}</span>}
    </label>
  );
}

export function Sheet({ open, onOpenChange, title, description, children }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="sheet">
          <GlassCard className="sheet-glass rounded-t-[28px] rounded-b-none">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="section-title">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-sm text-ink-3">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><Btn icon className="-mr-2 -mt-2" aria-label="Close"><X size={20} /></Btn></Dialog.Close>
          </div>
          {children}
          </GlassCard>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="section-title">{title}</p>
      {children && <p className="mx-auto mt-2 max-w-sm text-sm text-ink-3">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** The app's notify() → a Liquid Glass toast (errors in red, and they stay longer). */
export function Toaster() {
  const current = useApp(s => s.toast);
  const clear = useApp(s => s.clearToast);
  useEffect(() => {
    if (!current) return;
    if (current.error) toast.error(current.message, { duration: 6000 });
    else toast(current.message, { duration: 2600 });
    clear();
  }, [current, clear]);
  return <GlassToaster side="top" align="center" />;
}

// ─── Liquid Glass building blocks ──────────────────────────────────────────

type BtnProps = {
  /** primary: tinted doctoral-blue glass. quiet: lighter clear glass. danger: red label. */
  variant?: 'default' | 'primary' | 'quiet' | 'danger';
  size?: 'sm' | 'md';
  /** A round icon-only button. */
  icon?: boolean;
  /** Put the glass on the single child (a Link or an <a>) instead of a <button>. */
  asChild?: boolean;
  /** Plain CSS button, no glass: for buttons repeated in every row of a long list, where
   *  hundreds of glass surfaces would overload the glass engine (seen with 82 supervisors). */
  flat?: boolean;
  className?: string;
  children: ReactNode;
} & Omit<GlassButtonProps, 'className' | 'children' | 'material' | 'size' | 'tint' | 'icon' | 'asChild'>;

const BTN_LOOK = {
  default: { material: 'clear', className: 'text-[var(--ink)]' },
  primary: { material: 'tinted', className: 'bg-[var(--accent)] text-[var(--accent-ink)]' },
  quiet: { material: 'clear', tint: 0.35, className: 'text-[var(--ink-2)]' },
  danger: { material: 'clear', className: 'text-[var(--red)]' },
} as const;

/** Every button in the app: a Liquid Glass button (sizes keep 40–48px touch targets). */
export function Btn({ variant = 'default', size = 'md', icon = false, asChild = false, flat = false, className, children, type, ...rest }: BtnProps) {
  const look = BTN_LOOK[variant];
  if (flat) {
    const cls = cn(icon ? 'icon-btn' : 'btn', !icon && variant !== 'default' && `btn-${variant}`, !icon && size === 'sm' && 'btn-sm', className);
    if (asChild) {
      const child = Children.only(children) as ReactElement<{ className?: string }>;
      return cloneElement(child, { ...rest, className: cn(cls, child.props.className) } as Record<string, unknown>);
    }
    return <button type={type ?? 'submit'} className={cls} {...(rest as Record<string, unknown>)}>{children}</button>;
  }
  return (
    <GlassButton
      material={look.material}
      tint={'tint' in look ? look.tint : undefined}
      size={size === 'sm' ? 'md' : 'lg'}
      asChild={asChild}
      // Same default as a plain <button>: inside a form it submits (GlassButton's own default is "button").
      type={asChild ? undefined : type ?? 'submit'}
      className={cn(look.className, icon && (size === 'sm' ? 'w-10 px-0' : 'w-12 px-0'), className)}
      {...rest}
    >
      {children}
    </GlassButton>
  );
}

// Classes that place the card in the page stay on the glass; the rest (padding, grid,
// gaps) go on the inner element, so layouts and list semantics are unchanged.
const OUTER = /^(?:[a-z]+:)*(?:-?m[trblxy]?-|hidden$|block$|flex-1$|min-w-0$|w-full$|self-|order-|col-span-|row-span-|lift$)/;

/** A card of the app (formerly `.panel`): Liquid Glass, with its own element inside. */
// Any attribute of the inner element passes through (a form's action, a list's aria-label).
export function Panel({ as: Tag = 'div', className = '', flat = false, children, ...rest }: {
  as?: ElementType; className?: string; children?: ReactNode;
  /** Plain CSS card, no glass: for open-ended data lists. A card thousands of pixels tall
   *  (82 supervisors ≈ 28,000px) is beyond what a phone's GPU can draw as one glass surface. */
  flat?: boolean;
} & HTMLAttributes<HTMLElement> & Record<string, unknown>) {
  if (flat) return <Tag className={cn('panel', className)} {...rest}>{children}</Tag>;
  const tokens = className.split(/\s+/).filter(Boolean);
  const outer = tokens.filter(t => OUTER.test(t) || t === 'overflow-hidden');
  const inner = tokens.filter(t => !OUTER.test(t));
  return (
    <GlassCard className={cn('panel-glass rounded-[22px] text-[var(--ink)]', outer.join(' '))}>
      <Tag className={inner.join(' ') || undefined} {...rest}>{children}</Tag>
    </GlassCard>
  );
}
