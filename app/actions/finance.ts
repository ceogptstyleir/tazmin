'use server'

import { revalidatePath } from 'next/cache'
import { requirePermission } from '@/lib/auth-guards'
import { runAction, type ActionResult } from '@/lib/action-result'
import {
  changeChequeStatus,
  createCashEntry,
  createLoan,
  createSettlement,
  createTransfer,
  payLoanInstallment,
  undoChequeEvent,
  undoInstallmentPayment,
  voidCashEntry,
  voidLoan,
  voidSettlement,
  voidTransfer,
} from '@/lib/services/finance'
import { throttle } from '@/lib/throttle'

function refresh() {
  revalidatePath('/app')
  revalidatePath('/app/finance')
  revalidatePath('/app/cheques')
  revalidatePath('/app/reports')
}

export async function createSettlementAction(input: unknown): Promise<ActionResult<{ id: string; number: number }>> {
  return runAction(async () => {
    const ctx = await requirePermission('finance.create')
    const result = await createSettlement(ctx, input)
    refresh()
    return result
  })
}

export async function createTransferAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('finance.create')
    const result = await createTransfer(ctx, input)
    refresh()
    return result
  })
}

export async function createCashEntryAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('finance.create')
    const result = await createCashEntry(ctx, input)
    refresh()
    return result
  })
}

export async function createLoanAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const ctx = await requirePermission('finance.create')
    const result = await createLoan(ctx, input)
    refresh()
    return result
  })
}

export async function payInstallmentAction(installmentId: string, input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('finance.create')
    await payLoanInstallment(ctx, installmentId, input)
    refresh()
    return undefined
  })
}

export async function changeChequeStatusAction(chequeId: string, input: unknown): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requirePermission('cheques.manage')
    await changeChequeStatus(ctx, chequeId, input)
    refresh()
    return undefined
  })
}

/* ────────────────────────── ابطال و برگرداندن (سند معکوس) ────────────────────────── */

async function voidContext(permission: 'finance.void' | 'cheques.manage') {
  const ctx = await requirePermission(permission)
  throttle(`void:${ctx.userId}`, 60, 3600)
  return ctx
}

export async function voidSettlementAction(id: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await voidContext('finance.void')
    await voidSettlement(ctx, id, reason)
    refresh()
    return undefined
  })
}

export async function voidTransferAction(id: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await voidContext('finance.void')
    await voidTransfer(ctx, id, reason)
    refresh()
    return undefined
  })
}

export async function voidCashEntryAction(id: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await voidContext('finance.void')
    await voidCashEntry(ctx, id, reason)
    refresh()
    return undefined
  })
}

export async function voidLoanAction(id: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await voidContext('finance.void')
    await voidLoan(ctx, id, reason)
    refresh()
    return undefined
  })
}

export async function undoInstallmentAction(id: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await voidContext('finance.void')
    await undoInstallmentPayment(ctx, id, reason)
    refresh()
    return undefined
  })
}

export async function undoChequeEventAction(id: string, reason: string): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await voidContext('cheques.manage')
    await undoChequeEvent(ctx, id, reason)
    refresh()
    return undefined
  })
}
