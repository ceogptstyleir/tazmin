import Link from 'next/link'
import { hasPermission, requireContext } from '@/lib/auth-guards'
import { ForbiddenError } from '@/lib/errors'
import { listAuditLogs, listMembers, listMoneyAccounts } from '@/lib/services/org'
import { getAccountBalances } from '@/lib/services/reports'
import { getOrg, getOrgSettings } from '@/lib/services/common'
import { db } from '@/lib/db'
import { MemberForm, MemberRowActions, MoneyAccountForm, OrgSettingsForm } from '@/components/forms/org-forms'
import { Badge, Card, PageHeader } from '@/components/ui'
import { formatJalaliDateTime } from '@/lib/dates'
import { formatRial } from '@/lib/money'
import { roleLabels } from '@/lib/domain'

export const metadata = { title: 'تنظیمات' }

type SearchParams = Promise<{ tab?: string }>

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requireContext()
  const sp = await searchParams

  const allowed = {
    org: hasPermission(ctx, 'settings.manage'),
    users: hasPermission(ctx, 'users.manage'),
    accounts: hasPermission(ctx, 'settings.manage'),
    audit: hasPermission(ctx, 'audit.view'),
  }
  if (!allowed.org && !allowed.users && !allowed.audit) throw new ForbiddenError()

  const tabs = [
    { key: 'org' as const, label: 'تنظیمات مجموعه', ok: allowed.org },
    { key: 'users' as const, label: 'کاربران و نقش‌ها', ok: allowed.users },
    { key: 'accounts' as const, label: 'صندوق‌ها و بانک‌ها', ok: allowed.accounts },
    { key: 'audit' as const, label: 'رویدادنگار', ok: allowed.audit },
  ].filter((t) => t.ok)

  const tab = tabs.some((t) => t.key === sp.tab) ? (sp.tab as (typeof tabs)[number]['key']) : tabs[0]!.key

  const [org, orgSettings, members, accounts, balances, audit] = await Promise.all([
    tab === 'org' ? getOrg(db, ctx.orgId) : Promise.resolve(null),
    tab === 'org' ? getOrgSettings(db, ctx.orgId) : Promise.resolve(null),
    tab === 'users' ? listMembers(ctx.orgId) : Promise.resolve([]),
    tab === 'accounts' ? listMoneyAccounts(ctx.orgId) : Promise.resolve([]),
    tab === 'accounts' ? getAccountBalances(ctx.orgId) : Promise.resolve([]),
    tab === 'audit' ? listAuditLogs(ctx.orgId, 150) : Promise.resolve([]),
  ])

  const balanceMap = new Map(balances.map((b) => [b.account.id, b.balance]))

  return (
    <div className="space-y-4">
      <PageHeader title="تنظیمات" subtitle={`${ctx.orgName} · نقش شما: ${roleLabels[ctx.role]}`} />

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === tabs[0]!.key ? '/app/settings' : `/app/settings?tab=${t.key}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              tab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === 'org' && org && orgSettings ? (
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-bold">مشخصات مجموعه و قواعد رُند</h2>
          <OrgSettingsForm
            org={{
              name: org.name,
              phone: org.phone,
              address: org.address,
              rounding: orgSettings.rounding,
              printFooter: orgSettings.printFooter,
            }}
          />
        </Card>
      ) : null}

      {tab === 'users' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-bold">افزودن کاربر به مجموعه</h2>
            <p className="mb-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
              کاربر ابتدا باید در همین سامانه ثبت‌نام کند، سپس با ایمیل او را به مجموعه اضافه کنید. دسترسی هر نقش در سرور
              اعمال می‌شود.
            </p>
            <MemberForm />
          </Card>
          <div className="card divide-y divide-[var(--border)]">
            {members.map((m) => (
              <div key={m.membershipId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{m.name}</span>
                    <Badge tone={m.isActive ? 'success' : 'danger'}>{m.isActive ? 'فعال' : 'غیرفعال'}</Badge>
                    {m.userId === ctx.userId ? <Badge tone="primary">شما</Badge> : null}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]" dir="ltr">
                    {m.email}
                  </div>
                </div>
                <MemberRowActions
                  membershipId={m.membershipId}
                  role={m.role}
                  isActive={m.isActive}
                  isOwner={m.role === 'owner'}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'accounts' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-3 text-sm font-bold">افزودن صندوق یا حساب بانکی</h2>
            <MoneyAccountForm />
          </Card>
          <div className="card divide-y divide-[var(--border)]">
            {accounts.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{a.name}</span>
                    <Badge tone={a.subtype === 'cash' ? 'primary' : 'neutral'}>{a.subtype === 'cash' ? 'صندوق' : 'بانک'}</Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]" dir="ltr">
                    {a.code}
                  </div>
                </div>
                <span className={`text-sm font-bold tabular-nums ${(balanceMap.get(a.id) ?? 0) < 0 ? 'text-[var(--destructive)]' : ''}`}>
                  {formatRial(balanceMap.get(a.id) ?? 0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'audit' ? (
        <div className="card divide-y divide-[var(--border)]">
          {audit.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--muted-foreground)]">رویدادی ثبت نشده است.</p>
          ) : (
            audit.map((a) => (
              <div key={a.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium">{a.summary}</div>
                  <div className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                    {a.userName ?? 'سیستم'} · <span dir="ltr">{a.action}</span>
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--muted-foreground)]">{formatJalaliDateTime(a.createdAt)}</span>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  )
}
