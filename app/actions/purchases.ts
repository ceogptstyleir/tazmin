'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import { createPurchase, voidPurchase } from '@/lib/services/purchases'

export async function createPurchaseAction(
  input: unknown,
): Promise<ActionResult<{ id: string; number: number }>> {
  return runAction(async () => {
    const ctx = await requirePermission('purchases.create')
    const result = await createPurchase(ctx, input)
    revalidatePath('/app')
    revalidatePath('/app/purchases')
    revalidatePath('/app/storage')
    return result
  })
}

export async function voidPurchaseAction(purchaseId: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('purchases.void')
    await voidPurchase(ctx, purchaseId, reason)
    revalidatePath('/app')
    revalidatePath('/app/purchases')
    revalidatePath(`/app/purchases/${purchaseId}`)
    return undefined
  })
}
