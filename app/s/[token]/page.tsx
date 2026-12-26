import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getSharedSale } from '@/lib/services/sales'
import { SaleInvoice } from '@/components/invoice/sale-invoice'
import { PrintButton } from '@/components/print-button'

export const metadata: Metadata = {
  title: 'صافی فروش',
  robots: { index: false, follow: false, nocache: true },
}

type Params = Promise<{ token: string }>

/**
 * صفحهٔ عمومی سند با لینک اشتراک — بدون نیاز به ورود، فقط خواندنی.
 * کارمزد، دستمزد، مخارج و یادداشت داخلی اصلاً از دیتابیس خوانده نمی‌شوند؛ نه اینکه فقط با CSS پنهان شده باشند.
 */
export default async function SharedSalePage({ params }: { params: Params }) {
  const { token } = await params
  const data = await getSharedSale(token)
  if (!data) notFound()

  return (
    <div className="min-h-dvh bg-[radial-gradient(circle_at_top,#e7f2ef_0%,#f6f6f2_55%)] px-3 py-6 sm:px-6">
      <div className="no-print mx-auto mb-4 flex max-w-[860px] items-center justify-between gap-2">
        <span className="text-xs text-[var(--muted-foreground)]">نمای اشتراک‌شدهٔ سند — فقط خواندنی</span>
        <PrintButton label="چاپ / ذخیرهٔ PDF" />
      </div>
      <SaleInvoice
        data={{
          sale: data.sale,
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          customerAddress: data.customerAddress,
          items: data.items,
          orgName: data.orgName,
          orgPhone: data.orgPhone,
          orgAddress: data.orgAddress,
          footer: data.footer,
          publicView: true,
        }}
      />
      <p className="no-print mx-auto mt-4 max-w-[860px] text-center text-[11px] text-[var(--muted-foreground)]">
        این صفحه فقط برای مشاهده و چاپ سند است؛ اطلاعات داخلی مجموعه در آن نمایش داده نمی‌شود.
      </p>
    </div>
  )
}
