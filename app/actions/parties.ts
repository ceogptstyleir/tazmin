'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import {
  createParty,
  createProduct,
  setPartyActive,
  updateParty,
  updateProduct,
} from '@/lib/services/parties'

export async function createPartyAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('parties.manage')
    const result = await createParty(ctx, input)
    revalidatePath('/app/parties')
    return result
  })
}

export async function updatePartyAction(partyId: string, input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('parties.manage')
    await updateParty(ctx, partyId, input)
    revalidatePath('/app/parties')
    revalidatePath(`/app/parties/${partyId}`)
    return undefined
  })
}

export async function setPartyActiveAction(partyId: string, isActive: boolean): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('parties.manage')
    await setPartyActive(ctx, partyId, isActive)
    revalidatePath('/app/parties')
    return undefined
  })
}

export async function createProductAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('products.manage')
    const result = await createProduct(ctx, input)
    revalidatePath('/app/products')
    return result
  })
}

export async function updateProductAction(productId: string, input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('products.manage')
    await updateProduct(ctx, productId, input)
    revalidatePath('/app/products')
    return undefined
  })
}
