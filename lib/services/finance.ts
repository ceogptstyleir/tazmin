import 'server-only'
import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/lib/db'
import {
  accounts,
  cashEntries,
  chequeEvents,
  cheques,
  journalEntries,
  loanInstallments,
  loans,
  parties,
  settlements,
  transfers,
  type CashEntry,
  type Cheque,
  type Loan,
  type LoanInstallment,
  type Settlement,
  type Transfer,
} from '@/lib/db/schema'
import type { SessionContext } from '@/lib/auth-guards'
import { writeAudit } from '@/lib/audit'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import { partyAccountKey } from '@/lib/accounting/chart'
import {
  cashEntryPosting,
  chequeEventPosting,
  loanInstallmentPosting,
  loanPosting,
  settlementPosting,
  transferPosting,
} from '@/lib/accounting/postings'
import { chequeTransitions, partyKinds, type ChequeStatus } from '@/lib/domain'
import { addMonthsISO } from '@/lib/dates'
import { loadChart, nextDocumentNumber, postJournalEntry, reverseDocument } from '@/lib/accounting/ledger'
import { cancelCheques, insertCheque, parseInput, requireMoneyAccount, requireParty } from '@/lib/services/common'
import {
  chequeActionSchema,
  createCashEntrySchema,
  createLoanSchema,
  createSettlementSchema,
  createTransferSchema,
  payInstallmentSchema,
  type ChequeRowInput,
  type CreateSettlementInput,
} from '@/lib/validation/schemas'
import { pageBounds, pageResult, type PageInput, type PageResult } from '@/lib/pagination'
import { assertPermission } from '@/lib/auth-guards'

/** دلیل ابطال/برگرداندن را پاک و بررسی می‌کند */
function cleanReason(reason: unknown): string {
  if (typeof reason !== 'string') throw new ValidationError('دلیل را بنویسید.')
  const cleaned = reason.trim()
  if (cleaned.length < 3 || cleaned.length > 255) throw new ValidationError('دلیل را بنویسید (حداقل ۳ کاراکتر).')
  return cleaned
}

/* ────────────────────────── دریافت و پرداخت ────────────────────────── */

/**
 * دریافت/پرداخت برای هر نوع طرف‌حساب: مشتری (حساب دریافتی)، فروشنده/کارمند/متفرقه (حساب پرداختنی)
 * و شریک (حساب شرکا). بنابراین «پرداخت به مشتری» (بازگرداندن وجه) و «دریافت از فروشنده» هم ثبت می‌شود.
 * یک یا چند چک (دسته‌چک) در همان سند درج می‌شود.
 */
export async function createSettlement(
  ctx: SessionContext,
  rawInput: unknown,
): Promise<{ id: string; number: number }> {
  assertPermission(ctx, 'finance.create')
  const input = parseInput(createSettlementSchema, rawInput) as CreateSettlementInput

  return db.transaction(async (tx) => {
    const chart = await loadChart(tx, ctx.orgId)
    const party = await requireParty(tx, ctx.orgId, input.partyId, partyKinds)

    const cashAccount = chart.money.find((m) => m.subtype === 'cash')
    if (!cashAccount) throw new ValidationError('حساب صندوق تعریف نشده است.')
    const defaultBank = chart.money.find((m) => m.subtype === 'bank') ?? null

    let bankAccountId: string | null = null
    if (input.transferAmount > 0) {
      if (!input.accountId) throw new ValidationError('حساب بانکی را انتخاب کنید.')
      bankAccountId = (await requireMoneyAccount(tx, ctx.orgId, input.accountId, 'bank')).id
    }

    const settlementId = crypto.randomUUID()
    const number = await nextDocumentNumber(tx, ctx.orgId, 'settlement')

    const lines = settlementPosting({
      kind: input.kind,
      partyId: party.id,
      cashAmount: input.cashAmount,
      chequeAmount: input.chequeAmount,
      transferAmount: input.transferAmount,
      cashAccountId: cashAccount.id,
      bankAccountId,
      partyAccountKey: partyAccountKey(party.kind),
    })

    const total = input.cashAmount + input.chequeAmount + input.transferAmount
    const label = `${input.kind === 'receipt' ? 'دریافت' : 'پرداخت'} شماره ${number}`

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: input.kind,
      date: input.date,
      description: `${label} — ${party.name}`,
      refType: 'settlement',
      refId: settlementId,
      lines,
    })

    await tx.insert(settlements).values({
      id: settlementId,
      orgId: ctx.orgId,
      number,
      kind: input.kind,
      partyId: party.id,
      date: input.date,
      cashAmount: input.cashAmount,
      chequeAmount: input.chequeAmount,
      transferAmount: input.transferAmount,
      accountId: bankAccountId ?? defaultBank?.id ?? null,
      description: input.description || null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    // چک‌ها بعد از ثبت سند درج می‌شوند تا کلید خارجی settlementId معتبر باشد.
    const chequeRows: ChequeRowInput[] =
      (input.cheques?.length ?? 0) > 0
        ? input.cheques!
        : input.chequeAmount > 0 && input.cheque
          ? [{ ...input.cheque, amount: input.chequeAmount }]
          : []
    for (const cheque of chequeRows) {
      await insertCheque(tx, {
        orgId: ctx.orgId,
        userId: ctx.userId,
        direction: input.kind === 'receipt' ? 'received' : 'issued',
        partyId: party.id,
        settlementId,
        cheque,
        amount: cheque.amount,
        accountId: defaultBank?.id ?? null,
        description: label,
      })
    }

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'settlement.create',
      entityType: 'settlement',
      entityId: settlementId,
      summary: `${label} — ${party.name} — ${total} ریال`,
      meta: { kind: input.kind, total, cheques: chequeRows.length },
    })

    return { id: settlementId, number }
  })
}

/** ابطال دریافت/پرداخت: سند معکوس + ابطال چک‌های سند (فقط اگر هنوز در وضعیت اولیه باشند) */
export async function voidSettlement(ctx: SessionContext, settlementId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'finance.void')
  const why = cleanReason(reason)
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(settlements)
      .where(and(eq(settlements.orgId, ctx.orgId), eq(settlements.id, settlementId)))
      .for('update')
    const doc = rows[0]
    if (!doc) throw new NotFoundError('سند دریافت/پرداخت پیدا نشد.')
    if (doc.status === 'void') throw new ConflictError('این سند قبلاً ابطال شده است.')
    if (!doc.journalEntryId) throw new ConflictError('سند دفتر کل یافت نشد.')

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: doc.journalEntryId,
      originalDate: doc.date,
      description: `ابطال ${doc.kind === 'receipt' ? 'دریافت' : 'پرداخت'} شماره ${doc.number} — ${why}`,
    })

    const linked = await tx
      .select({ id: cheques.id })
      .from(cheques)
      .where(and(eq(cheques.orgId, ctx.orgId), eq(cheques.settlementId, doc.id)))
    await cancelCheques(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      chequeIds: linked.map((c) => c.id),
      journalEntryId: voidEntryId,
      note: `ابطال سند شماره ${doc.number}`,
    })

    await tx.update(settlements).set({ status: 'void', voidEntryId }).where(eq(settlements.id, doc.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'settlement.void',
      entityType: 'settlement',
      entityId: doc.id,
      summary: `ابطال ${doc.kind === 'receipt' ? 'دریافت' : 'پرداخت'} شماره ${doc.number} — ${why}`,
    })
  })
}

/* ────────────────────────── انتقال وجه ────────────────────────── */

export async function createTransfer(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  assertPermission(ctx, 'finance.create')
  const input = parseInput(createTransferSchema, rawInput)
  if (input.fromAccountId === input.toAccountId) throw new ValidationError('حساب مبدأ و مقصد نباید یکی باشد.')

  return db.transaction(async (tx) => {
    await requireMoneyAccount(tx, ctx.orgId, input.fromAccountId)
    await requireMoneyAccount(tx, ctx.orgId, input.toAccountId)

    const transferId = crypto.randomUUID()
    const number = await nextDocumentNumber(tx, ctx.orgId, 'transfer')

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: 'transfer',
      date: input.date,
      description: `انتقال وجه شماره ${number}`,
      refType: 'transfer',
      refId: transferId,
      lines: transferPosting({
        fromAccountId: input.fromAccountId,
        toAccountId: input.toAccountId,
        amount: input.amount,
      }),
    })

    await tx.insert(transfers).values({
      id: transferId,
      orgId: ctx.orgId,
      number,
      date: input.date,
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amount: input.amount,
      description: input.description || null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'transfer.create',
      entityType: 'transfer',
      entityId: transferId,
      summary: `انتقال وجه شماره ${number} — ${input.amount} ریال`,
    })

    return { id: transferId }
  })
}

export async function voidTransfer(ctx: SessionContext, transferId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'finance.void')
  const why = cleanReason(reason)
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(transfers)
      .where(and(eq(transfers.orgId, ctx.orgId), eq(transfers.id, transferId)))
      .for('update')
    const doc = rows[0]
    if (!doc) throw new NotFoundError('سند انتقال وجه پیدا نشد.')
    if (doc.status === 'void') throw new ConflictError('این سند قبلاً ابطال شده است.')
    if (!doc.journalEntryId) throw new ConflictError('سند دفتر کل یافت نشد.')

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: doc.journalEntryId,
      originalDate: doc.date,
      description: `ابطال انتقال وجه شماره ${doc.number} — ${why}`,
    })

    await tx.update(transfers).set({ status: 'void', voidEntryId }).where(eq(transfers.id, doc.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'transfer.void',
      entityType: 'transfer',
      entityId: doc.id,
      summary: `ابطال انتقال وجه شماره ${doc.number} — ${why}`,
    })
  })
}

/* ────────────────────────── رویداد نقدی (سود بانکی، حقوق، هزینه) ────────────────────────── */

export async function createCashEntry(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  assertPermission(ctx, 'finance.create')
  const input = parseInput(createCashEntrySchema, rawInput)

  return db.transaction(async (tx) => {
    await requireMoneyAccount(tx, ctx.orgId, input.accountId)
    // طرف‌حساب (مثلاً کارمند برای حقوق) باید متعلق به همین مجموعه باشد — برای هر نوع رویداد
    if (input.partyId) {
      await requireParty(tx, ctx.orgId, input.partyId, input.kind === 'salary' ? ['employee'] : partyKinds)
    }

    const id = crypto.randomUUID()
    const number = await nextDocumentNumber(tx, ctx.orgId, 'cash_entry')

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: 'cash_entry',
      date: input.date,
      description: `${input.title} (سند نقدی ${number})`,
      refType: 'cash_entry',
      refId: id,
      lines: cashEntryPosting({
        kind: input.kind,
        amount: input.amount,
        accountId: input.accountId,
        partyId: input.partyId ?? null,
        title: input.title,
      }),
    })

    await tx.insert(cashEntries).values({
      id,
      orgId: ctx.orgId,
      number,
      kind: input.kind,
      title: input.title,
      amount: input.amount,
      date: input.date,
      accountId: input.accountId,
      partyId: input.partyId ?? null,
      description: input.description || null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'cash_entry.create',
      entityType: 'cash_entry',
      entityId: id,
      summary: `${input.title} — ${input.amount} ریال`,
    })

    return { id }
  })
}

export async function voidCashEntry(ctx: SessionContext, cashEntryId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'finance.void')
  const why = cleanReason(reason)
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(cashEntries)
      .where(and(eq(cashEntries.orgId, ctx.orgId), eq(cashEntries.id, cashEntryId)))
      .for('update')
    const doc = rows[0]
    if (!doc) throw new NotFoundError('سند نقدی پیدا نشد.')
    if (doc.status === 'void') throw new ConflictError('این سند قبلاً ابطال شده است.')
    if (!doc.journalEntryId) throw new ConflictError('سند دفتر کل یافت نشد.')

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: doc.journalEntryId,
      originalDate: doc.date,
      description: `ابطال سند نقدی شماره ${doc.number} — ${why}`,
    })

    await tx.update(cashEntries).set({ status: 'void', voidEntryId }).where(eq(cashEntries.id, doc.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'cash_entry.void',
      entityType: 'cash_entry',
      entityId: doc.id,
      summary: `ابطال سند نقدی شماره ${doc.number} — ${why}`,
    })
  })
}

/* ────────────────────────── تسهیلات ────────────────────────── */

export async function createLoan(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  assertPermission(ctx, 'finance.create')
  const input = parseInput(createLoanSchema, rawInput)

  return db.transaction(async (tx) => {
    await requireMoneyAccount(tx, ctx.orgId, input.accountId, 'bank')
    const loanId = crypto.randomUUID()

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: 'loan',
      date: input.date,
      description: `دریافت تسهیلات ${input.title} — ${input.lender}`,
      refType: 'loan',
      refId: loanId,
      lines: loanPosting({ amount: input.principal, accountId: input.accountId, lender: input.lender }),
    })

    await tx.insert(loans).values({
      id: loanId,
      orgId: ctx.orgId,
      title: input.title,
      lender: input.lender,
      principal: input.principal,
      installmentCount: input.installmentCount,
      accountId: input.accountId,
      date: input.date,
      description: input.description || null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    // تقسیم اصل و سود به اقساط مساوی؛ اختلاف گردکردن به قسط آخر می‌رود
    const principalBase = Math.floor(input.principal / input.installmentCount)
    const interestBase = Math.floor(input.interestTotal / input.installmentCount)
    const rows: (typeof loanInstallments.$inferInsert)[] = []
    for (let i = 0; i < input.installmentCount; i++) {
      const last = i === input.installmentCount - 1
      rows.push({
        id: crypto.randomUUID(),
        orgId: ctx.orgId,
        loanId,
        seq: i + 1,
        dueDate: addMonthsISO(input.firstDueDate, i),
        principalAmount: last ? input.principal - principalBase * (input.installmentCount - 1) : principalBase,
        interestAmount: last ? input.interestTotal - interestBase * (input.installmentCount - 1) : interestBase,
        status: 'pending',
      })
    }
    await tx.insert(loanInstallments).values(rows)

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'loan.create',
      entityType: 'loan',
      entityId: loanId,
      summary: `تسهیلات ${input.title} — ${input.principal} ریال`,
    })

    return { id: loanId }
  })
}

export async function payLoanInstallment(ctx: SessionContext, installmentId: string, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'finance.create')
  const input = parseInput(payInstallmentSchema, rawInput)

  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ inst: loanInstallments, loan: loans })
      .from(loanInstallments)
      .innerJoin(loans, eq(loans.id, loanInstallments.loanId))
      .where(and(eq(loanInstallments.orgId, ctx.orgId), eq(loanInstallments.id, installmentId)))
      .for('update')
    const row = rows[0]
    if (!row) throw new NotFoundError('قسط پیدا نشد.')
    if (row.inst.status !== 'pending') throw new ConflictError('این قسط قبلاً پرداخت شده است.')
    if (input.amount !== row.inst.principalAmount + row.inst.interestAmount) {
      throw new ValidationError('مبلغ پرداختی با مبلغ قسط برابر نیست.')
    }

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: 'loan_payment',
      date: input.date,
      description: `پرداخت قسط ${row.inst.seq} تسهیلات ${row.loan.title}`,
      refType: 'loan_installment',
      refId: row.inst.id,
      lines: loanInstallmentPosting({
        principal: row.inst.principalAmount,
        interest: row.inst.interestAmount,
        accountId: row.loan.accountId,
      }),
    })

    await tx
      .update(loanInstallments)
      .set({ status: 'paid', paidDate: input.date, journalEntryId, accountId: row.loan.accountId })
      .where(eq(loanInstallments.id, row.inst.id))

    const pending = await tx
      .select({ n: sql<string>`count(*)` })
      .from(loanInstallments)
      .where(and(eq(loanInstallments.loanId, row.loan.id), eq(loanInstallments.status, 'pending')))
    if (Number(pending[0]?.n ?? 0) === 0) {
      await tx.update(loans).set({ status: 'settled' }).where(eq(loans.id, row.loan.id))
    }

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'loan_installment.pay',
      entityType: 'loan_installment',
      entityId: row.inst.id,
      summary: `پرداخت قسط ${row.inst.seq} تسهیلات ${row.loan.title}`,
    })
  })
}

/** برگرداندن پرداخت یک قسط: سند معکوس + قسط دوباره «در انتظار» و تسهیلات دوباره «در جریان» */
export async function undoInstallmentPayment(
  ctx: SessionContext,
  installmentId: string,
  reason: unknown,
): Promise<void> {
  assertPermission(ctx, 'finance.void')
  const why = cleanReason(reason)
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ inst: loanInstallments, loan: loans })
      .from(loanInstallments)
      .innerJoin(loans, eq(loans.id, loanInstallments.loanId))
      .where(and(eq(loanInstallments.orgId, ctx.orgId), eq(loanInstallments.id, installmentId)))
      .for('update')
    const row = rows[0]
    if (!row) throw new NotFoundError('قسط پیدا نشد.')
    if (row.inst.status !== 'paid' || !row.inst.journalEntryId || !row.inst.paidDate) {
      throw new ConflictError('این قسط پرداخت‌شده نیست.')
    }

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: row.inst.journalEntryId,
      originalDate: row.inst.paidDate,
      description: `برگرداندن پرداخت قسط ${row.inst.seq} تسهیلات ${row.loan.title} — ${why}`,
    })

    await tx
      .update(loanInstallments)
      .set({ status: 'pending', paidDate: null, journalEntryId: null, accountId: null })
      .where(eq(loanInstallments.id, row.inst.id))
    await tx.update(loans).set({ status: 'active' }).where(eq(loans.id, row.loan.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'loan_installment.undo',
      entityType: 'loan_installment',
      entityId: row.inst.id,
      summary: `برگرداندن پرداخت قسط ${row.inst.seq} تسهیلات ${row.loan.title} — ${why}`,
      // شناسهٔ سند معکوس برای ردیابی در دفتر کل (خود قسط دیگر journalEntryId ندارد)
      meta: { voidEntryId },
    })
  })
}

/** ابطال تسهیلات: فقط وقتی هیچ قسطی پرداخت نشده باشد */
export async function voidLoan(ctx: SessionContext, loanId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'finance.void')
  const why = cleanReason(reason)
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(loans)
      .where(and(eq(loans.orgId, ctx.orgId), eq(loans.id, loanId)))
      .for('update')
    const loan = rows[0]
    if (!loan) throw new NotFoundError('تسهیلات پیدا نشد.')
    if (loan.status === 'void') throw new ConflictError('این تسهیلات قبلاً ابطال شده است.')
    if (!loan.journalEntryId) throw new ConflictError('سند دفتر کل یافت نشد.')

    const paid = await tx
      .select({ n: sql<string>`count(*)` })
      .from(loanInstallments)
      .where(and(eq(loanInstallments.loanId, loan.id), eq(loanInstallments.status, 'paid')))
    if (Number(paid[0]?.n ?? 0) > 0) {
      throw new ConflictError('از این تسهیلات قسطی پرداخت شده؛ ابتدا پرداخت قسط‌ها را برگردانید.')
    }

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: loan.journalEntryId,
      originalDate: loan.date,
      description: `ابطال تسهیلات ${loan.title} — ${why}`,
    })

    await tx
      .update(loanInstallments)
      .set({ status: 'void' })
      .where(and(eq(loanInstallments.orgId, ctx.orgId), eq(loanInstallments.loanId, loan.id)))
    await tx.update(loans).set({ status: 'void', voidEntryId }).where(eq(loans.id, loan.id))

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'loan.void',
      entityType: 'loan',
      entityId: loan.id,
      summary: `ابطال تسهیلات ${loan.title} — ${why}`,
    })
  })
}

/* ────────────────────────── چک ────────────────────────── */

export async function changeChequeStatus(ctx: SessionContext, chequeId: string, rawInput: unknown): Promise<void> {
  assertPermission(ctx, 'cheques.manage')
  const input = parseInput(chequeActionSchema, rawInput)

  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(cheques)
      .where(and(eq(cheques.orgId, ctx.orgId), eq(cheques.id, chequeId)))
      .for('update')
    const cheque = rows[0]
    if (!cheque) throw new NotFoundError('چک پیدا نشد.')

    const from = cheque.status
    const to = input.toStatus as ChequeStatus
    if (!chequeTransitions[from].includes(to)) {
      throw new ConflictError('این تغییر وضعیت برای چک مجاز نیست.')
    }

    const needsBank = ['cleared', 'cashed', 'paid'].includes(to)
    const chart = needsBank ? await loadChart(tx, ctx.orgId) : null
    let bankAccountId: string | null = null
    if (needsBank) {
      const candidate = input.accountId ?? cheque.accountId ?? chart!.money.find((m) => m.subtype === 'bank')?.id
      if (!candidate) throw new ValidationError('حساب بانکی را انتخاب کنید.')
      bankAccountId = (await requireMoneyAccount(tx, ctx.orgId, candidate, 'bank')).id
    }

    const lines = chequeEventPosting({
      direction: cheque.direction,
      partyId: cheque.partyId,
      amount: cheque.amount,
      from,
      to,
      bankAccountId,
    })

    const journalEntryId = await postJournalEntry(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      type: 'cheque',
      date: input.date,
      description: `چک ${cheque.chequeNo} — ${from} → ${to}`,
      refType: 'cheque',
      refId: cheque.id,
      lines,
    })

    await tx
      .update(cheques)
      .set({ status: to, accountId: bankAccountId ?? cheque.accountId, updatedAt: new Date() })
      .where(eq(cheques.id, cheque.id))

    await tx.insert(chequeEvents).values({
      orgId: ctx.orgId,
      chequeId: cheque.id,
      fromStatus: from,
      toStatus: to,
      date: input.date,
      note: input.note || null,
      journalEntryId,
      createdBy: ctx.userId,
    })

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'cheque.status',
      entityType: 'cheque',
      entityId: cheque.id,
      summary: `چک ${cheque.chequeNo}: ${from} → ${to}`,
      meta: { amount: cheque.amount },
    })
  })
}

/**
 * برگرداندن آخرین تغییر وضعیت چک (ثبت اشتباه): سند معکوس + بازگشت به وضعیت قبلی.
 * چک‌های ابطال‌شده (مثلاً همراه با ابطال سند) قابل برگشت نیستند.
 */
export async function undoChequeEvent(ctx: SessionContext, chequeId: string, reason: unknown): Promise<void> {
  assertPermission(ctx, 'cheques.manage')
  const why = cleanReason(reason)
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(cheques)
      .where(and(eq(cheques.orgId, ctx.orgId), eq(cheques.id, chequeId)))
      .for('update')
    const cheque = rows[0]
    if (!cheque) throw new NotFoundError('چک پیدا نشد.')

    const events = await tx
      .select({ event: chequeEvents, entryType: journalEntries.type })
      .from(chequeEvents)
      .leftJoin(journalEntries, eq(journalEntries.id, chequeEvents.journalEntryId))
      .where(and(eq(chequeEvents.orgId, ctx.orgId), eq(chequeEvents.chequeId, cheque.id)))
      .orderBy(desc(chequeEvents.createdAt), desc(chequeEvents.id))
      .limit(1)
    const latest = events[0]
    if (!latest) throw new ConflictError('این چک هنوز تغییر وضعیت نداشته است.')
    const { event, entryType } = latest
    if (event.toStatus === 'canceled') {
      throw new ConflictError('چک ابطال‌شده قابل برگشت نیست؛ ابتدا سند مرتبط را بررسی کنید.')
    }
    if (!event.journalEntryId || !event.fromStatus || entryType !== 'cheque') {
      throw new ConflictError('آخرین تغییر وضعیت این چک قابل برگشت نیست.')
    }

    const voidEntryId = await reverseDocument(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      entryId: event.journalEntryId,
      originalDate: event.date,
      description: `برگرداندن چک ${cheque.chequeNo}: ${event.toStatus} → ${event.fromStatus} — ${why}`,
    })

    await tx.update(cheques).set({ status: event.fromStatus, updatedAt: new Date() }).where(eq(cheques.id, cheque.id))

    await tx.insert(chequeEvents).values({
      orgId: ctx.orgId,
      chequeId: cheque.id,
      fromStatus: event.toStatus,
      toStatus: event.fromStatus,
      date: event.date,
      note: `برگرداندن: ${why}`,
      journalEntryId: voidEntryId,
      createdBy: ctx.userId,
    })

    await writeAudit(tx, {
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: 'cheque.undo',
      entityType: 'cheque',
      entityId: cheque.id,
      summary: `برگرداندن چک ${cheque.chequeNo}: ${event.toStatus} → ${event.fromStatus}`,
      meta: { amount: cheque.amount, reason: why },
    })
  })
}

/* ────────────────────────── خواندن ────────────────────────── */

export type SettlementRow = Settlement & { partyName: string }

export async function listSettlements(
  orgId: string,
  filters: { from?: string; to?: string; kind?: Settlement['kind'] } & PageInput = {},
): Promise<PageResult<SettlementRow>> {
  const conditions = [eq(settlements.orgId, orgId)]
  if (filters.from) conditions.push(gte(settlements.date, filters.from))
  if (filters.to) conditions.push(lte(settlements.date, filters.to))
  if (filters.kind) conditions.push(eq(settlements.kind, filters.kind))
  const where = and(...conditions)
  const bounds = pageBounds(filters)

  const [rows, totals] = await Promise.all([
    db
      .select({ s: settlements, partyName: parties.name })
      .from(settlements)
      .innerJoin(parties, eq(parties.id, settlements.partyId))
      .where(where)
      .orderBy(desc(settlements.date), desc(settlements.number))
      .limit(bounds.limit)
      .offset(bounds.offset),
    db
      .select({ total: sql<string>`count(*)` })
      .from(settlements)
      .where(where),
  ])
  return pageResult(
    rows.map((r) => ({ ...r.s, partyName: r.partyName })),
    Number(totals[0]?.total ?? 0),
    bounds,
  )
}

export type ChequeRow = Cheque & { partyName: string }

export async function listCheques(
  orgId: string,
  filters: { status?: ChequeStatus | 'all'; direction?: Cheque['direction'] } & PageInput = {},
): Promise<PageResult<ChequeRow>> {
  const conditions = [eq(cheques.orgId, orgId)]
  if (filters.status && filters.status !== 'all') conditions.push(eq(cheques.status, filters.status))
  else if (!filters.status) conditions.push(inArray(cheques.status, ['in_hand', 'deposited', 'issued']))
  if (filters.direction) conditions.push(eq(cheques.direction, filters.direction))
  const where = and(...conditions)
  const bounds = pageBounds(filters)

  const [rows, totals] = await Promise.all([
    db
      .select({ c: cheques, partyName: parties.name })
      .from(cheques)
      .innerJoin(parties, eq(parties.id, cheques.partyId))
      .where(where)
      .orderBy(asc(cheques.dueDate), desc(cheques.createdAt))
      .limit(bounds.limit)
      .offset(bounds.offset),
    db
      .select({ total: sql<string>`count(*)` })
      .from(cheques)
      .where(where),
  ])
  return pageResult(
    rows.map((r) => ({ ...r.c, partyName: r.partyName })),
    Number(totals[0]?.total ?? 0),
    bounds,
  )
}

export async function getChequeEvents(orgId: string, chequeId: string) {
  return db
    .select()
    .from(chequeEvents)
    .where(and(eq(chequeEvents.orgId, orgId), eq(chequeEvents.chequeId, chequeId)))
    .orderBy(desc(chequeEvents.createdAt), desc(chequeEvents.id))
}

export type TransferRow = Transfer & { fromName: string; toName: string }

export async function listTransfers(orgId: string, page: PageInput = {}): Promise<PageResult<TransferRow>> {
  const fromAcc = alias(accounts, 'from_acc')
  const toAcc = alias(accounts, 'to_acc')
  const where = eq(transfers.orgId, orgId)
  const bounds = pageBounds(page)
  const [rows, totals] = await Promise.all([
    db
      .select({ t: transfers, fromName: fromAcc.name, toName: toAcc.name })
      .from(transfers)
      .innerJoin(fromAcc, eq(fromAcc.id, transfers.fromAccountId))
      .innerJoin(toAcc, eq(toAcc.id, transfers.toAccountId))
      .where(where)
      .orderBy(desc(transfers.date), desc(transfers.number))
      .limit(bounds.limit)
      .offset(bounds.offset),
    db
      .select({ total: sql<string>`count(*)` })
      .from(transfers)
      .where(where),
  ])
  return pageResult(
    rows.map((r) => ({ ...r.t, fromName: r.fromName, toName: r.toName })),
    Number(totals[0]?.total ?? 0),
    bounds,
  )
}

export async function listCashEntries(orgId: string, page: PageInput = {}): Promise<PageResult<CashEntry>> {
  const where = eq(cashEntries.orgId, orgId)
  const bounds = pageBounds(page)
  const [rows, totals] = await Promise.all([
    db
      .select()
      .from(cashEntries)
      .where(where)
      .orderBy(desc(cashEntries.date), desc(cashEntries.number))
      .limit(bounds.limit)
      .offset(bounds.offset),
    db
      .select({ total: sql<string>`count(*)` })
      .from(cashEntries)
      .where(where),
  ])
  return pageResult(rows, Number(totals[0]?.total ?? 0), bounds)
}

export type LoanRow = Loan & { paidCount: number; totalCount: number; nextDueDate: string | null }

/** یک پرس‌وجو با تجمیع اقساط (به‌جای پرس‌وجوی جدا برای هر تسهیلات) */
export async function listLoans(orgId: string): Promise<LoanRow[]> {
  const rows = await db
    .select({
      loan: loans,
      paidCount: sql<string>`coalesce(sum(case when ${loanInstallments.status} = 'paid' then 1 else 0 end), 0)`,
      totalCount: sql<string>`count(${loanInstallments.id})`,
      nextDueDate: sql<string>`min(case when ${loanInstallments.status} = 'pending' then ${loanInstallments.dueDate} end)`,
    })
    .from(loans)
    .leftJoin(loanInstallments, eq(loanInstallments.loanId, loans.id))
    .where(eq(loans.orgId, orgId))
    .groupBy(loans.id)
    .orderBy(desc(loans.date))
  return rows.map((r) => ({
    ...r.loan,
    paidCount: Number(r.paidCount),
    totalCount: Number(r.totalCount),
    nextDueDate: r.nextDueDate ?? null,
  }))
}

export type InstallmentRow = LoanInstallment & { loanTitle: string; lender: string }

export async function listPendingInstallments(orgId: string): Promise<InstallmentRow[]> {
  return listInstallmentsOf(orgId, 'pending')
}

/** اقساط پرداخت‌شده — برای «برگرداندن پرداخت» */
export async function listPaidInstallments(orgId: string, limit = 100): Promise<InstallmentRow[]> {
  return listInstallmentsOf(orgId, 'paid', limit)
}

async function listInstallmentsOf(orgId: string, status: 'pending' | 'paid', limit = 1000): Promise<InstallmentRow[]> {
  const rows = await db
    .select({ inst: loanInstallments, loanTitle: loans.title, lender: loans.lender })
    .from(loanInstallments)
    .innerJoin(loans, eq(loans.id, loanInstallments.loanId))
    .where(and(eq(loanInstallments.orgId, orgId), eq(loanInstallments.status, status)))
    .orderBy(asc(loanInstallments.dueDate))
    .limit(limit)
  return rows.map((r) => ({ ...r.inst, loanTitle: r.loanTitle, lender: r.lender }))
}
