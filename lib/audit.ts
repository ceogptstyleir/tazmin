import 'server-only'
import { auditLogs } from '@/lib/db/schema'
import type { DbTx } from '@/lib/db'

export type AuditInput = {
  orgId: string
  userId: string | null
  action: string
  entityType: string
  entityId?: string | null
  summary: string
  meta?: Record<string, unknown>
}

/**
 * ثبت رویداد در همان تراکنش عمل مالی: اگر عمل برگردد (rollback)، رویداد هم برنمی‌گردد
 * و اگر ثبت شود، رویداد قطعاً ثبت شده است.
 */
export async function writeAudit(tx: DbTx, input: AuditInput): Promise<void> {
  await tx.insert(auditLogs).values({
    id: crypto.randomUUID(),
    orgId: input.orgId,
    userId: input.userId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    summary: input.summary.slice(0, 500),
    meta: input.meta ?? null,
  })
}
