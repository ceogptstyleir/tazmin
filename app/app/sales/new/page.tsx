import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth-guards'
import { listParties, listProducts } from '@/lib/services/parties'
import { listLots } from '@/lib/services/storage'
import { listMoneyAccounts } from '@/lib/services/org'
import { getOrgSettings } from '@/lib/services/common'
import { SaleForm } from '@/components/sale-form'
import { PageHeader } from '@/components/ui'
import { saleKindLabels, saleKinds, type SaleKind } from '@/lib/domain'
import { db } from '@/lib/db'

export const metadata = { title: 'فروش جدید' }

type SearchParams = Promise<{ kind?: string }>

export default async function NewSalePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePagePermission('sales.create')
  const sp = await searchParams
  const kind: SaleKind = saleKinds.includes(sp.kind as SaleKind) ? (sp.kind as SaleKind) : 'commission'

  const [customers, suppliers, partners, products, lots, moneyAccounts, settings] = await Promise.all([
    listParties(ctx.orgId, { kind: 'customer', onlyActive: true }),
    listParties(ctx.orgId, { kind: 'supplier', onlyActive: true }),
    listParties(ctx.orgId, { kind: 'partner', onlyActive: true }),
    listProducts(ctx.orgId, true),
    kind === 'storage' ? listLots(ctx.orgId, { status: 'open' }) : Promise.resolve([]),
    listMoneyAccounts(ctx.orgId),
    getOrgSettings(db, ctx.orgId),
  ])

  return (
    <div className="space-y-4">
      <PageHeader
        title="ثبت سند فروش"
        subtitle={saleKindLabels[kind]}
        back={{ href: '/app/sales', label: 'فروش‌ها' }}
      />

      <div className="flex flex-wrap gap-1.5">
        {saleKinds.map((k) => (
          <Link
            key={k}
            href={`/app/sales/new?kind=${k}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              k === kind ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {saleKindLabels[k]}
          </Link>
        ))}
      </div>

      {kind === 'commission' && suppliers.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          برای فروش حق‌العمل ابتدا یک «فروشنده / بارفرست» در بخش{' '}
          <Link href="/app/parties?new=1" className="font-bold underline">
            طرف‌حساب‌ها
          </Link>{' '}
          ثبت کنید.
        </div>
      ) : null}
      {kind === 'storage' && lots.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          بار بازی در سردخانه نیست. ابتدا از بخش{' '}
          <Link href="/app/purchases/new" className="font-bold underline">
            ثبت خرید
          </Link>{' '}
          «خرید به سردخانه» ثبت کنید.
        </div>
      ) : null}

      <SaleForm
        kind={kind}
        customers={customers.map((c) => ({ id: c.id, name: c.name }))}
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        partners={partners.map((p) => ({ id: p.id, name: p.name }))}
        products={products.map((p) => ({
          id: p.id,
          name: p.name,
          defaultCommissionBps: p.defaultCommissionBps,
          defaultLaborPerKg: p.defaultLaborPerKg,
        }))}
        lots={lots.map((l) => ({ id: l.id, title: l.title, remainingWeightG: l.remainingWeightG, avgCostPerKg: l.avgCostPerKg }))}
        accounts={moneyAccounts.map((a) => ({ id: a.id, name: a.name, subtype: a.subtype }))}
        rounding={settings.rounding}
      />
    </div>
  )
}
