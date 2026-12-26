'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import { revokeShareToken, createSale, regenerateShareToken, voidSale } from '@/lib/services/sales'
import { throttle } from '@/lib/throttle'

function refresh() {
  revalidatePath('/app')
  revalidatePath('/app/sales')
  revalidatePath('/app/reports')
}

export async function createSaleAction(input: unknown): Promise<ActionResult<{ id: string; number: number }>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.create')
    const result = await createSale(ctx, input)
    refresh()
    return result
  })
}

export async function voidSaleAction(saleId: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.void')
    throttle(`void:${ctx.userId}`, 60, 3600)
    await voidSale(ctx, saleId, reason)
    refresh()
    return undefined
  })
}

/** ساخت/جایگزینی لینک عمومی صافی — مجوز جدا از «مشاهده»، چون لینک قبلی را باطل می‌کند */
export async function shareSaleAction(saleId: string): Promise<ActionResult<{ token: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.share')
    throttle(`share:${ctx.userId}`, 30, 3600)
    const token = await regenerateShareToken(ctx, saleId)
    return { token }
  })
}

export async function revokeShareSaleAction(saleId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.share')
    await revokeShareToken(ctx, saleId)
    return undefined
  })
}
