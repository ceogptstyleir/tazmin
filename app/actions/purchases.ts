'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import { createPurchase, voidPurchase } from '@/lib/services/purchases'
import { throttle } from '@/lib/throttle'

function refresh() {
  revalidatePath('/app')
  revalidatePath('/app/purchases')
  revalidatePath('/app/storage')
}

export async function createPurchaseAction(input: unknown): Promise<ActionResult<{ id: string; number: number }>> {
  return runAction(async () => {
    const ctx = await requirePermission('purchases.create')
    const result = await createPurchase(ctx, input)
    refresh()
    return result
  })
}

export async function voidPurchaseAction(purchaseId: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('purchases.void')
    throttle(`void:${ctx.userId}`, 60, 3600)
    await voidPurchase(ctx, purchaseId, reason)
    refresh()
    return undefined
  })
}
