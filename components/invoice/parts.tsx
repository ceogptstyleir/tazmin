import type { ReactNode } from 'react'
import { AlertTriangle, CalendarDays, Check, MapPin, Phone, UserRound } from 'lucide-react'
import { formatJalali } from '@/lib/dates'
import { formatRial, rialToWords, toPersianDigits } from '@/lib/money'

/* ────────────────────────── پوستهٔ برگهٔ فاکتور ────────────────────────── */

/** برگهٔ فاکتور — در نمایش صفحه گرد و سایه‌دار، در چاپ تمام‌عرض و بدون حاشیه */
export function InvoiceSheet({ children }: { children: ReactNode }) {
  return (
    <div className="invoice-sheet relative mx-auto w-full max-w-[860px] overflow-hidden rounded-[26px] border border-[#e1e8e5] bg-white text-[#13201c] shadow-[0_24px_60px_-32px_rgba(15,60,52,0.45)]">
      <div className="h-1.5 w-full bg-[linear-gradient(90deg,#0b5a54_0%,#0f766e_38%,#1aa394_72%,#9fdccf_100%)]" />
      {children}
    </div>
  )
}

/* ────────────────────────── سربرگ ────────────────────────── */

export type InvoiceHeaderProps = {
  orgName: string
  orgPhone?: string | null
  orgAddress?: string | null
  /** عنوان اصلی فاکتور: «صافی فروش حق‌العمل»، «فاکتور خرید» و ... */
  title: string
  /** برچسب کوچک بالای عنوان: نوع سند */
  eyebrow?: string
  number: number
  date: string
  copyLabel: string
  voided?: boolean
}

export function InvoiceHeader({
  orgName,
  orgPhone,
  orgAddress,
  title,
  eyebrow,
  number,
  date,
  copyLabel,
  voided = false,
}: InvoiceHeaderProps) {
  const initial = orgName.trim().charAt(0) || 'ت'
  const paddedNumber = toPersianDigits(String(number).padStart(4, '0'))

  return (
    <div className="px-5 pt-6 sm:px-9 sm:pt-8">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-5">
        {/* برند مجموعه */}
        <div className="flex min-w-0 items-start gap-3.5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#0f766e,#0b4f4a)] text-xl font-black text-white shadow-[0_8px_18px_-8px_rgba(15,118,110,0.8)]">
            {initial}
          </span>
          <div className="min-w-0">
            <div className="truncate text-lg font-black leading-6 sm:text-xl">{orgName}</div>
            <div className="mt-1.5 space-y-1 text-[11px] leading-5 text-[#5f6f6a]">
              {orgAddress ? (
                <div className="flex items-start gap-1.5">
                  <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#0f766e]" strokeWidth={1.8} />
                  <span>{orgAddress}</span>
                </div>
              ) : null}
              {orgPhone ? (
                <div className="flex items-center gap-1.5">
                  <Phone className="size-3.5 shrink-0 text-[#0f766e]" strokeWidth={1.8} />
                  <span dir="ltr" className="tabular-nums">
                    {toPersianDigits(orgPhone)}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* عنوان و شمارهٔ سند */}
        <div className="flex flex-col items-start gap-2 sm:items-end sm:text-left">
          <div className="flex flex-wrap items-center gap-1.5">
            {eyebrow ? (
              <span className="rounded-full bg-[#e9f5f2] px-2.5 py-1 text-[10px] font-bold text-[#0b5a54]">
                {eyebrow}
              </span>
            ) : null}
            <span className="rounded-full border border-[#d8e3df] px-2.5 py-1 text-[10px] font-bold text-[#4c5f5a]">
              {copyLabel}
            </span>
          </div>
          <div className="text-xl font-black leading-7 sm:text-2xl">{title}</div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5f6f6a]">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#f3f7f5] px-2 py-1 font-bold text-[#13201c]">
              شمارهٔ <span className="tabular-nums tracking-wide">{paddedNumber}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5 text-[#0f766e]" strokeWidth={1.8} />
              {formatJalali(date)}
            </span>
          </div>
        </div>
      </div>

      {voided ? (
        <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#f2c9c9] bg-[#fdf1f1] px-3.5 py-2.5 text-[11px] font-bold text-[#b3261e]">
          <AlertTriangle className="size-4 shrink-0" strokeWidth={1.9} />
          این سند ابطال شده است و در دفاتر با سند معکوس ثبت شده؛ نسخهٔ فاقد اعتبار است.
        </div>
      ) : null}
    </div>
  )
}

/* ────────────────────────── کارت‌های طرفین سند ────────────────────────── */

export type PartyCardProps = {
  label: string
  name: string
  phone?: string | null
  address?: string | null
  tone?: 'default' | 'brand'
  extra?: { label: string; value: string }[]
  icon?: ReactNode
}

export function PartyCard({ label, name, phone, address, tone = 'default', extra, icon }: PartyCardProps) {
  const brand = tone === 'brand'
  return (
    <div
      className={`rounded-2xl border p-4 ${
        brand ? 'border-[#cfe7e1] bg-[linear-gradient(180deg,#f1faf8,#ffffff)]' : 'border-[#e5ebe8] bg-[#fafcfb]'
      }`}
    >
      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold tracking-wide text-[#0f766e]">
        {icon ?? <UserRound className="size-3.5" strokeWidth={1.9} />}
        {label}
      </div>
      <div className="text-sm font-extrabold leading-6">{name}</div>
      <div className="mt-1.5 space-y-0.5 text-[11px] leading-5 text-[#5f6f6a]">
        {phone ? (
          <div className="flex items-center gap-1.5">
            <Phone className="size-3 text-[#7a8b86]" strokeWidth={1.8} />
            <span dir="ltr" className="tabular-nums">
              {toPersianDigits(phone)}
            </span>
          </div>
        ) : null}
        {address ? (
          <div className="flex items-start gap-1.5">
            <MapPin className="mt-0.5 size-3 shrink-0 text-[#7a8b86]" strokeWidth={1.8} />
            <span>{address}</span>
          </div>
        ) : null}
        {extra?.map((e) => (
          <div key={e.label} className="flex items-center gap-1.5">
            <span className="text-[#7a8b86]">{e.label}:</span>
            <span className="font-semibold text-[#33433f]">{e.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/** ردیف چیپ‌های اطلاعات تکمیلی سند (نوع فروش، روش محاسبه و ...) */
export function MetaChips({ items }: { items: { label: string; value: string; accent?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map((m) => (
        <span
          key={m.label}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] ${
            m.accent ? 'bg-[#e9f5f2] text-[#0b5a54]' : 'bg-[#f4f7f6] text-[#42524e]'
          }`}
        >
          <span className="opacity-70">{m.label}:</span>
          <span className="font-bold">{m.value}</span>
        </span>
      ))}
    </div>
  )
}

/* ────────────────────────── جدول اقلام ────────────────────────── */

export type InvoiceColumn = {
  key: string
  label: string
  /** توضیح کوچک زیر عنوان ستون (مثلاً «ریال») */
  hint?: string
  align?: 'start' | 'center' | 'end'
  className?: string
}

export type InvoiceRow = {
  key: string | number
  cells: ReactNode[]
}

export function InvoiceTable({
  columns,
  rows,
  emptyText = 'ردیفی ثبت نشده است.',
}: {
  columns: InvoiceColumn[]
  rows: InvoiceRow[]
  emptyText?: string
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#e1e8e5]">
      <table className="w-full min-w-[640px] border-collapse text-right text-xs">
        <thead>
          <tr className="bg-[#f3f8f6]">
            {columns.map((c, idx) => (
              <th
                key={c.key}
                className={`whitespace-nowrap px-3 py-3 align-bottom text-[10px] font-bold text-[#4c5f5a] ${
                  idx === 0 ? 'w-10 text-center' : alignClass(c.align)
                } ${c.className ?? ''}`}
              >
                <span className="block leading-4">{c.label}</span>
                {c.hint ? <span className="mt-0.5 block text-[9px] font-medium text-[#8a9a95]">{c.hint}</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-8 text-center text-[11px] text-[#7a8b86]">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row.key} className="invoice-avoid-break border-t border-[#eef2f0] even:bg-[#fbfdfc]">
                {row.cells.map((cell, idx) => (
                  <td
                    key={`${row.key}-${columns[idx]?.key ?? idx}`}
                    className={`px-3 py-3 align-middle ${
                      idx === 0 ? 'text-center' : alignClass(columns[idx]?.align)
                    } ${columns[idx]?.className ?? ''}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}

function alignClass(align: InvoiceColumn['align']): string {
  if (align === 'center') return 'text-center'
  if (align === 'end') return 'text-left'
  return 'text-right'
}

/** نشانگر شمارهٔ ردیف */
export function RowIndex({ index }: { index: number }) {
  return (
    <span className="inline-flex size-6 items-center justify-center rounded-lg bg-[#eef4f2] text-[10px] font-bold text-[#4c5f5a] tabular-nums">
      {toPersianDigits(index)}
    </span>
  )
}

/* ────────────────────────── خلاصهٔ مبالغ ────────────────────────── */

export type SummaryRow = { label: string; value: string; negative?: boolean; strong?: boolean }

export function SummaryPanel({
  title = 'خلاصهٔ محاسبات',
  rows,
  highlight,
  highlightLabel,
  children,
}: {
  title?: string
  rows: SummaryRow[]
  highlight: string
  highlightLabel: string
  children?: ReactNode
}) {
  return (
    <div className="rounded-2xl border border-[#e1e8e5] bg-white p-5">
      <div className="mb-3 text-[10px] font-bold tracking-wide text-[#0f766e]">{title}</div>
      <div className="space-y-2.5 text-xs">
        {rows.map((r) => (
          <div
            key={r.label}
            className={`flex items-baseline justify-between gap-3 ${
              r.strong ? 'border-t border-dashed border-[#dbe4e0] pt-2.5 text-[13px] font-extrabold' : ''
            }`}
          >
            <span className={r.strong ? 'text-[#13201c]' : 'text-[#5f6f6a]'}>{r.label}</span>
            <span
              className={`tabular-nums ${r.negative ? 'text-[#b3261e]' : ''} ${r.strong ? 'font-extrabold' : 'font-semibold'}`}
            >
              {r.value}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-xl bg-[linear-gradient(135deg,#0f766e,#0b4f4a)] px-4 py-4 text-white">
        <div className="text-[10px] font-medium text-white/80">{highlightLabel}</div>
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-1">
          <span className="text-xl font-black tabular-nums leading-7 sm:text-[22px]">{highlight}</span>
          <span className="text-[10px] text-white/70">ریال</span>
        </div>
      </div>
      {children}
    </div>
  )
}

/** کارت «مبلغ به حروف» و توضیحات */
export function WordsCard({ amount, notes }: { amount: number; notes?: string | null }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl border border-[#d8ece6] bg-[#f3faf8] p-4">
        <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold text-[#0f766e]">
          <Check className="size-3.5" strokeWidth={2} />
          مبلغ به حروف
        </div>
        <p className="text-[13px] font-bold leading-7 text-[#13201c]">
          {rialToWords(amount)} <span className="text-[11px] font-medium text-[#5f6f6a]">ریال</span>
        </p>
      </div>
      {notes ? (
        <div className="rounded-2xl border border-[#e5ebe8] bg-[#fafcfb] p-4">
          <div className="mb-1 text-[10px] font-bold text-[#5f6f6a]">توضیحات</div>
          <p className="whitespace-pre-line text-[11px] leading-6 text-[#33433f]">{notes}</p>
        </div>
      ) : null}
    </div>
  )
}

/* ────────────────────────── کرایه و مخارج ────────────────────────── */

export function ExpensesPanel({
  items,
}: {
  items: { id: string | number; title: string; amount: number; date: string; methodLabel?: string }[]
}) {
  if (items.length === 0) return null
  return (
    <div className="rounded-2xl border border-[#e5ebe8] bg-[#fafcfb] p-4">
      <div className="mb-2 text-[10px] font-bold text-[#0f766e]">کرایه و مخارج</div>
      <div className="space-y-1.5 text-[11px]">
        {items.map((e) => (
          <div key={e.id} className="flex items-baseline justify-between gap-3">
            <span className="text-[#42524e]">
              {e.title}
              <span className="text-[#8a9a95]"> · {formatJalali(e.date)}</span>
              {e.methodLabel ? (
                <span className="mr-1.5 rounded bg-white px-1.5 py-0.5 text-[9px] text-[#5f6f6a] ring-1 ring-[#e1e8e5]">
                  {e.methodLabel}
                </span>
              ) : null}
            </span>
            <span className="font-semibold tabular-nums">{formatRial(e.amount, { unit: false })}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ────────────────────────── امضا و پانویس ────────────────────────── */

export function SignatureStrip({
  labels = ['مهر و امضای فروشنده', 'مهر و امضای خریدار', 'تاریخ و محل تحویل'],
}: {
  labels?: string[]
}) {
  return (
    <div className="invoice-avoid-break grid grid-cols-1 gap-4 sm:grid-cols-3">
      {labels.map((label) => (
        <div key={label} className="text-center">
          <div className="h-12" />
          <div className="border-t border-dashed border-[#c5d2ce] pt-2 text-[10px] font-medium text-[#6b7b76]">
            {label}
          </div>
        </div>
      ))}
    </div>
  )
}

export function InvoiceFooter({ text }: { text?: string | null }) {
  return (
    <div className="border-t border-[#eef2f0] bg-[#fbfdfc] px-5 py-4 text-center sm:px-9">
      {text ? <p className="text-[11px] font-medium leading-6 text-[#4c5f5a]">{text}</p> : null}
      <p className="mt-0.5 text-[9px] tracking-wide text-[#9aa9a5]">صادرشده با نرم‌افزار تضمین</p>
    </div>
  )
}
