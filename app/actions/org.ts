'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import {
  addMember,
  createMoneyAccount,
  updateMember,
  updateOrgSettings,
} from '@/lib/services/org'

export async function updateOrgSettingsAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('settings.manage')
    await updateOrgSettings(ctx, input)
    revalidatePath('/app/settings')
    revalidatePath('/app')
    return undefined
  })
}

export async function addMemberAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('users.manage')
    await addMember(ctx, input)
    revalidatePath('/app/settings')
    return undefined
  })
}

export async function updateMemberAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('users.manage')
    await updateMember(ctx, input)
    revalidatePath('/app/settings')
    return undefined
  })
}

export async function createMoneyAccountAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('settings.manage')
    const result = await createMoneyAccount(ctx, input)
    revalidatePath('/app/settings')
    revalidatePath('/app/finance')
    return result
  })
}
