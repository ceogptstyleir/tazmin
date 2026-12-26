import Link from 'next/link'
import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { listPartiesPage } from '@/lib/services/parties'
import { PartyForm } from '@/components/forms/party-forms'
import { Badge, EmptyState, PageHeader } from '@/components/ui'
import { Pagination } from '@/components/pagination'
import { canSeePartyLedger, partyKindLabels, partyKinds, type PartyKind } from '@/lib/domain'
import { formatRial } from '@/lib/money'
import { pageParamSchema } from '@/lib/validation/schemas'

export const metadata = { title: 'طرف‌حساب‌ها' }

type SearchParams = Promise<{ kind?: string; q?: string; new?: string; page?: string }>

export default async function PartiesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('parties.view')
  const params = await searchParams
  const kind = partyKinds.includes(params.kind as PartyKind) ? (params.kind as PartyKind) : undefined
  const q = (params.q ?? '').trim().slice(0, 100)
  const showNew = params.new === '1' && hasPermission(ctx, 'parties.manage')
  const page = pageParamSchema.parse(params.page)
  // ماندهٔ طرف‌حساب دادهٔ دفتر کل است؛ فقط دارندگان مجوز دریافت‌وپرداخت آن را می‌بینند
  const canSeeBalances = canSeePartyLedger(ctx.permissions)

  const result = await listPartiesPage(ctx.orgId, { kind, q, page })
  const { rows } = result

  const tabs: { key: string; label: string }[] = [
    { key: '', label: 'همه' },
    ...partyKinds.map((k) => ({ key: k, label: partyKindLabels[k] })),
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="طرف‌حساب‌ها"
        subtitle={`مشتریان، فروشندگان بار، شرکا و کارکنان · ${result.total} طرف‌حساب`}
        action={
          hasPermission(ctx, 'parties.manage') ? (
            <Link href={showNew ? '/app/parties' : '/app/parties?new=1'} className="btn-primary h-10 px-4 text-xs">
              {showNew ? 'بستن فرم' : '＋ طرف‌حساب جدید'}
            </Link>
          ) : null
        }
      />

      {showNew ? (
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold">ثبت طرف‌حساب جدید</h2>
          <PartyForm canPostOpeningBalance={hasPermission(ctx, 'finance.create')} />
        </div>
      ) : null}

      <div className="card p-3">
        <form method="get" className="flex flex-wrap items-center gap-2">
          {kind ? <input type="hidden" name="kind" value={kind} /> : null}
          <input name="q" defaultValue={q} placeholder="جستجو با نام یا تلفن…" className="field-input h-10 flex-1" />
          <button type="submit" className="btn-secondary h-10 px-4 text-xs">
            جستجو
          </button>
        </form>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const active = (kind ?? '') === t.key
            const href = t.key ? `/app/parties?kind=${t.key}${q ? `&q=${encodeURIComponent(q)}` : ''}` : '/app/parties'
            return (
              <Link
                key={t.key}
                href={href}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  active ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
                }`}
              >
                {t.label}
              </Link>
            )
          })}
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="طرف‌حسابی پیدا نشد"
          description="با دکمهٔ «طرف‌حساب جدید» اولین مشتری یا فروشنده را ثبت کنید."
        />
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {rows.map((p) => {
            // net = بدهکار منهای بستانکار، برای هر نوع طرف‌حساب یکسان: مثبت = بدهکار به ما، منفی = طلبکار از ما
            const owesUs = p.net
            return (
              <Link
                key={p.id}
                href={`/app/parties/${p.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--secondary)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold">{p.name}</span>
                    <Badge tone="primary">{partyKindLabels[p.kind]}</Badge>
                    {!p.isActive ? <Badge tone="danger">غیرفعال</Badge> : null}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">{p.phone || 'بدون شماره'}</div>
                </div>
                {canSeeBalances ? (
                  <div className="shrink-0 text-left">
                    <div
                      className={`text-sm font-bold tabular-nums ${owesUs > 0 ? 'text-[var(--destructive)]' : owesUs < 0 ? 'text-[var(--success)]' : 'text-[var(--muted-foreground)]'}`}
                    >
                      {formatRial(Math.abs(owesUs))}
                    </div>
                    <div className="text-[10px] text-[var(--muted-foreground)]">
                      {owesUs > 0 ? 'بدهکار به ما' : owesUs < 0 ? 'طلبکار از ما' : 'تسویه'}
                    </div>
                  </div>
                ) : null}
              </Link>
            )
          })}
        </div>
      )}

      {result.totalPages > 1 ? (
        <Pagination result={result} basePath="/app/parties" params={{ kind, q, new: showNew ? '1' : undefined }} />
      ) : null}
    </div>
  )
}
