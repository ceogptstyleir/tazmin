import Link from 'next/link'
import type { ReactNode } from 'react'
import { formatRial } from '@/lib/money'

export function PageHeader({
  title,
  subtitle,
  action,
  back,
}: {
  title: string
  subtitle?: string
  action?: ReactNode
  back?: { href: string; label: string }
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back ? (
          <Link
            href={back.href}
            className="mb-1 inline-block text-xs text-[var(--muted-foreground)] hover:text-[var(--primary)]"
          >
            → {back.label}
          </Link>
        ) : null}
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-[var(--muted-foreground)]">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>
}

export function SectionTitle({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-sm font-bold text-[var(--foreground)]">{children}</h2>
      {extra}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
  href,
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'success' | 'danger' | 'warning' | 'primary'
  href?: string
}) {
  const toneClass = {
    default: 'text-[var(--foreground)]',
    success: 'text-[var(--success)]',
    danger: 'text-[var(--destructive)]',
    warning: 'text-[var(--warning)]',
    primary: 'text-[var(--primary)]',
  }[tone]

  const inner = (
    <div className="card h-full p-4">
      <div className="text-xs text-[var(--muted-foreground)]">{label}</div>
      <div className={`mt-1.5 text-lg font-extrabold tracking-tight sm:text-xl ${toneClass}`}>{value}</div>
      {hint ? <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">{hint}</div> : null}
    </div>
  )
  return href ? (
    <Link href={href} className="block transition hover:opacity-90">
      {inner}
    </Link>
  ) : (
    inner
  )
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'success' | 'danger' | 'warning' | 'primary'
}) {
  const cls = {
    neutral: 'bg-[var(--muted)] text-[var(--muted-foreground)]',
    success: 'bg-emerald-50 text-emerald-700',
    danger: 'bg-red-50 text-red-700',
    warning: 'bg-amber-50 text-amber-700',
    primary: 'bg-[var(--accent)] text-[var(--accent-foreground)]',
  }[tone]
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>
      {children}
    </span>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="card flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="text-3xl">📄</div>
      <div className="text-sm font-bold">{title}</div>
      {description ? <div className="max-w-sm text-xs text-[var(--muted-foreground)]">{description}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}

export function Money({ value, className = '' }: { value: number; className?: string }) {
  return (
    <span className={`tabular-nums ${value < 0 ? 'text-[var(--destructive)]' : ''} ${className}`}>
      {formatRial(value)}
    </span>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">{hint}</span> : null}
    </label>
  )
}

export function ErrorBox({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
      {message}
    </div>
  )
}

export function SuccessBox({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <div
      className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
      role="status"
    >
      {message}
    </div>
  )
}
