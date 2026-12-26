import Link from 'next/link'
import { requirePagePermission } from '@/lib/auth-guards'
import { listParties, listProducts } from '@/lib/services/parties'
import { listMoneyAccounts } from '@/lib/services/org'
import { PurchaseForm } from '@/components/purchase-form'
import { PageHeader } from '@/components/ui'

export const metadata = { title: 'خرید جدید' }

export default async function NewPurchasePage() {
  const ctx = await requirePagePermission('purchases.create')
  const [suppliers, products, partners, moneyAccounts] = await Promise.all([
    listParties(ctx.orgId, { kind: 'supplier', onlyActive: true }),
    listProducts(ctx.orgId, true),
    listParties(ctx.orgId, { kind: 'partner', onlyActive: true }),
    listMoneyAccounts(ctx.orgId),
  ])

  return (
    <div className="space-y-4">
      <PageHeader
        title="ثبت سند خرید"
        subtitle="خرید عادی یا خرید به سردخانه"
        back={{ href: '/app/purchases', label: 'خریدها' }}
      />

      {suppliers.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          ابتدا یک «فروشنده / بارفرست» در بخش{' '}
          <Link href="/app/parties?new=1" className="font-bold underline">
            طرف‌حساب‌ها
          </Link>{' '}
          ثبت کنید.
        </div>
      ) : null}

      <PurchaseForm
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        products={products.map((p) => ({ id: p.id, name: p.name }))}
        partners={partners.map((p) => ({ id: p.id, name: p.name }))}
        accounts={moneyAccounts.map((a) => ({ id: a.id, name: a.name, subtype: a.subtype }))}
      />
    </div>
  )
}
