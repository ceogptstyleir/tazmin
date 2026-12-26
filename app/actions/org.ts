'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import { throttle } from '@/lib/throttle'
import {
  createMoneyAccount,
  inviteMember,
  revokeInvitation,
  setPeriodLock,
  transferOwnership,
  updateMember,
  updateOrgSettings,
  type InviteResult,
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

/** قفل/بازکردن دورهٔ مالی */
export async function setPeriodLockAction(input: unknown): Promise<ActionResult<{ closedBefore: string | null }>> {
  return runAction(async () => {
    const ctx = await requirePermission('settings.manage')
    throttle(`period-lock:${ctx.userId}`, 20, 3600)
    const result = await setPeriodLock(ctx, input)
    revalidatePath('/app/settings')
    revalidatePath('/app')
    return result
  })
}

/**
 * دعوت کاربر: اگر ثبت‌نام کرده باشد مستقیماً عضو می‌شود؛ وگرنه لینک دعوت برمی‌گردد
 * (توکن خام فقط همین یک بار نمایش داده می‌شود).
 */
export async function inviteMemberAction(input: unknown): Promise<ActionResult<InviteResult>> {
  return runAction(async () => {
    const ctx = await requirePermission('users.manage')
    throttle(`invite-create:${ctx.orgId}`, 30, 3600)
    const result = await inviteMember(ctx, input)
    revalidatePath('/app/settings')
    return result
  })
}

export async function revokeInvitationAction(invitationId: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('users.manage')
    await revokeInvitation(ctx, invitationId)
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

/** انتقال مالکیت مجموعه — فقط مالک فعلی */
export async function transferOwnershipAction(input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('users.manage')
    await transferOwnership(ctx, input)
    revalidatePath('/app', 'layout')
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
