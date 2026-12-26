'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import { createSale, regenerateShareToken, voidSale } from '@/lib/services/sales'

export async function createSaleAction(input: unknown): Promise<ActionResult<{ id: string; number: number }>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.create')
    const result = await createSale(ctx, input)
    revalidatePath('/app')
    revalidatePath('/app/sales')
    revalidatePath('/app/reports')
    return result
  })
}

export async function voidSaleAction(saleId: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.void')
    await voidSale(ctx, saleId, reason)
    revalidatePath('/app')
    revalidatePath('/app/sales')
    revalidatePath(`/app/sales/${saleId}`)
    return undefined
  })
}

export async function shareSaleAction(saleId: string): Promise<ActionResult<{ token: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('sales.view')
    const token = await regenerateShareToken(ctx, saleId)
    return { token }
  })
}
