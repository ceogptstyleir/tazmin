import 'server-only'
import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '@/lib/db'
import {
  accounts,
  cashEntries,
  chequeEvents,
  cheques,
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
import { chequeTransitions, type ChequeStatus, type PartyKind } from '@/lib/domain'
import { addMonthsISO } from '@/lib/dates'
import { loadChart, nextDocumentNumber, postJournalEntry } from '@/lib/accounting/ledger'
import {
  insertCheque,
  parseInput,
  requireMoneyAccount,
  requireParty,
} from '@/lib/services/common'
import {
  chequeActionSchema,
  createCashEntrySchema,
  createLoanSchema,
  createSettlementSchema,
  createTransferSchema,
  payInstallmentSchema,
  type CreateSettlementInput,
} from '@/lib/validation/schemas'

/* ────────────────────────── دریافت و پرداخت ────────────────────────── */

export async function createSettlement(
  ctx: SessionContext,
  rawInput: unknown,
): Promise<{ id: string; number: number }> {
  const input = parseInput(createSettlementSchema, rawInput) as CreateSettlementInput

  return db.transaction(async (tx) => {
    const chart = await loadChart(tx, ctx.orgId)
    const allowedKinds: readonly PartyKind[] =
      input.kind === 'receipt' ? ['customer', 'partner'] : ['supplier', 'partner', 'employee', 'other']
    const party = await requireParty(tx, ctx.orgId, input.partyId, allowedKinds)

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

    const partyKey =
      input.kind === 'receipt'
        ? partyAccountKey(party.kind === 'customer' ? 'customer' : 'partner')
        : partyAccountKey(party.kind === 'partner' ? 'partner' : 'supplier')

    const lines = settlementPosting({
      kind: input.kind,
      partyId: party.id,
      cashAmount: input.cashAmount,
      chequeAmount: input.chequeAmount,
      transferAmount: input.transferAmount,
      cashAccountId: cashAccount.id,
      bankAccountId,
      partyAccountKey: partyKey,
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

    // چک بعد از ثبت سند دریافت/پرداخت درج می‌شود تا کلید خارجی settlementId معتبر باشد.
    if (input.chequeAmount > 0 && input.cheque) {
      await insertCheque(tx, {
        orgId: ctx.orgId,
        userId: ctx.userId,
        direction: input.kind === 'receipt' ? 'received' : 'issued',
        partyId: party.id,
        settlementId,
        cheque: input.cheque,
        amount: input.chequeAmount,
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
      meta: { kind: input.kind, total },
    })

    return { id: settlementId, number }
  })
}

/* ────────────────────────── انتقال وجه ────────────────────────── */

export async function createTransfer(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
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

/* ────────────────────────── رویداد نقدی (سود بانکی، حقوق، هزینه) ────────────────────────── */

export async function createCashEntry(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
  const input = parseInput(createCashEntrySchema, rawInput)
  if (input.kind === 'salary' && input.partyId) {
    await requireParty(db, ctx.orgId, input.partyId, ['employee'])
  }

  return db.transaction(async (tx) => {
    await requireMoneyAccount(tx, ctx.orgId, input.accountId)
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

/* ────────────────────────── تسهیلات ────────────────────────── */

export async function createLoan(ctx: SessionContext, rawInput: unknown): Promise<{ id: string }> {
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

export async function payLoanInstallment(
  ctx: SessionContext,
  installmentId: string,
  rawInput: unknown,
): Promise<void> {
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
    if (row.inst.status === 'paid') throw new ConflictError('این قسط قبلاً پرداخت شده است.')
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

/* ────────────────────────── چک ────────────────────────── */

export async function changeChequeStatus(ctx: SessionContext, chequeId: string, rawInput: unknown): Promise<void> {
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

/* ────────────────────────── خواندن ────────────────────────── */

export type SettlementRow = Settlement & { partyName: string }

export async function listSettlements(
  orgId: string,
  filters: { from?: string; to?: string; kind?: Settlement['kind']; limit?: number } = {},
): Promise<SettlementRow[]> {
  const conditions = [eq(settlements.orgId, orgId)]
  if (filters.from) conditions.push(gte(settlements.date, filters.from))
  if (filters.to) conditions.push(lte(settlements.date, filters.to))
  if (filters.kind) conditions.push(eq(settlements.kind, filters.kind))
  const rows = await db
    .select({ s: settlements, partyName: parties.name })
    .from(settlements)
    .innerJoin(parties, eq(parties.id, settlements.partyId))
    .where(and(...conditions))
    .orderBy(desc(settlements.date), desc(settlements.number))
    .limit(filters.limit ?? 100)
  return rows.map((r) => ({ ...r.s, partyName: r.partyName }))
}

export type ChequeRow = Cheque & { partyName: string }

export async function listCheques(
  orgId: string,
  filters: { status?: ChequeStatus | 'all'; direction?: Cheque['direction']; limit?: number } = {},
): Promise<ChequeRow[]> {
  const conditions = [eq(cheques.orgId, orgId)]
  if (filters.status && filters.status !== 'all') conditions.push(eq(cheques.status, filters.status))
  if (filters.direction) conditions.push(eq(cheques.direction, filters.direction))
  const rows = await db
    .select({ c: cheques, partyName: parties.name })
    .from(cheques)
    .innerJoin(parties, eq(parties.id, cheques.partyId))
    .where(and(...conditions))
    .orderBy(asc(cheques.dueDate), desc(cheques.createdAt))
    .limit(filters.limit ?? 200)
  return rows.map((r) => ({ ...r.c, partyName: r.partyName }))
}

export async function getChequeEvents(orgId: string, chequeId: string) {
  return db
    .select()
    .from(chequeEvents)
    .where(and(eq(chequeEvents.orgId, orgId), eq(chequeEvents.chequeId, chequeId)))
    .orderBy(desc(chequeEvents.createdAt))
}

export type TransferRow = Transfer & { fromName: string; toName: string }

export async function listTransfers(orgId: string, limit = 50): Promise<TransferRow[]> {
  const fromAcc = alias(accounts, 'from_acc')
  const toAcc = alias(accounts, 'to_acc')
  const rows = await db
    .select({ t: transfers, fromName: fromAcc.name, toName: toAcc.name })
    .from(transfers)
    .innerJoin(fromAcc, eq(fromAcc.id, transfers.fromAccountId))
    .innerJoin(toAcc, eq(toAcc.id, transfers.toAccountId))
    .where(eq(transfers.orgId, orgId))
    .orderBy(desc(transfers.date), desc(transfers.number))
    .limit(limit)
  return rows.map((r) => ({ ...r.t, fromName: r.fromName, toName: r.toName }))
}

export async function listCashEntries(orgId: string, limit = 50): Promise<CashEntry[]> {
  return db
    .select()
    .from(cashEntries)
    .where(eq(cashEntries.orgId, orgId))
    .orderBy(desc(cashEntries.date), desc(cashEntries.number))
    .limit(limit)
}

export type LoanRow = Loan & { paidCount: number; totalCount: number; nextDueDate: string | null }

export async function listLoans(orgId: string): Promise<LoanRow[]> {
  const rows = await db.select().from(loans).where(eq(loans.orgId, orgId)).orderBy(desc(loans.date))
  const result: LoanRow[] = []
  for (const loan of rows) {
    const installments = await db
      .select()
      .from(loanInstallments)
      .where(eq(loanInstallments.loanId, loan.id))
      .orderBy(asc(loanInstallments.seq))
    const pending = installments.find((i) => i.status === 'pending')
    result.push({
      ...loan,
      paidCount: installments.filter((i) => i.status === 'paid').length,
      totalCount: installments.length,
      nextDueDate: pending?.dueDate ?? null,
    })
  }
  return result
}

export type InstallmentRow = LoanInstallment & { loanTitle: string; lender: string }

export async function listPendingInstallments(orgId: string): Promise<InstallmentRow[]> {
  const rows = await db
    .select({ inst: loanInstallments, loanTitle: loans.title, lender: loans.lender })
    .from(loanInstallments)
    .innerJoin(loans, eq(loans.id, loanInstallments.loanId))
    .where(and(eq(loanInstallments.orgId, orgId), eq(loanInstallments.status, 'pending')))
    .orderBy(asc(loanInstallments.dueDate))
  return rows.map((r) => ({ ...r.inst, loanTitle: r.loanTitle, lender: r.lender }))
}
