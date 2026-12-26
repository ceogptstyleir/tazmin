import { requirePagePermission, hasPermission } from '@/lib/auth-guards'
import { listProducts } from '@/lib/services/parties'
import { ProductForm } from '@/components/forms/party-forms'
import { Badge, EmptyState, PageHeader } from '@/components/ui'
import { formatBps, formatRial } from '@/lib/money'
import { productUnitLabels } from '@/lib/domain'

export const metadata = { title: 'کالاها' }

export default async function ProductsPage() {
  const ctx = await requirePagePermission('products.view')
  const products = await listProducts(ctx.orgId)
  const canManage = hasPermission(ctx, 'products.manage')

  return (
    <div className="space-y-4">
      <PageHeader title="کالاها" subtitle="کالاهای پرتکرار با کارمزد و دستمزد پیش‌فرض" />

      {canManage ? (
        <div className="card p-4">
          <h2 className="mb-3 text-sm font-bold">ثبت کالای جدید</h2>
          <ProductForm />
        </div>
      ) : null}

      {products.length === 0 ? (
        <EmptyState
          title="کالایی ثبت نشده است"
          description="کالاها فقط برای پرکردن سریع‌تر ردیف‌های فروش و خرید استفاده می‌شوند؛ ثبت آن‌ها اختیاری است."
        />
      ) : (
        <div className="card divide-y divide-[var(--border)]">
          {products.map((p) => (
            <div key={p.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold">{p.name}</span>
                  <Badge tone="primary">{productUnitLabels[p.unit]}</Badge>
                </div>
                <div className="text-[11px] text-[var(--muted-foreground)]">
                  کارمزد {formatBps(p.defaultCommissionBps)} · کارگری {formatRial(p.defaultLaborPerKg)} / کیلو
                </div>
              </div>
              {canManage ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[11px] font-medium text-[var(--primary)]">ویرایش</summary>
                  <div className="mt-3">
                    <ProductForm product={p} />
                  </div>
                </details>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
