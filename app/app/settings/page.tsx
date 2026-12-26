import Link from 'next/link'
import { getSessionContext, hasPermission } from '@/lib/auth-guards'
import { listAuditLogs, listInvitations, listMembers, listMoneyAccounts } from '@/lib/services/org'
import { listCurrentUserSessions } from '@/lib/services/security'
import { getAccountBalances } from '@/lib/services/reports'
import { getOrgById, getOrgSettingsById } from '@/lib/services/common'
import { publicAppUrl } from '@/lib/env'
import {
  ChangePasswordForm,
  InviteForm,
  MemberRowActions,
  MoneyAccountForm,
  OrgSettingsForm,
  PeriodLockForm,
  RevokeInvitationButton,
  SessionsPanel,
  TransferOwnershipForm,
} from '@/components/forms/org-forms'
import { Badge, Card, PageHeader } from '@/components/ui'
import { formatJalaliDateTime } from '@/lib/dates'
import { formatRial } from '@/lib/money'
import { roleLabels } from '@/lib/domain'

export const metadata = { title: 'تنظیمات' }

type SearchParams = Promise<{ tab?: string }>

export default async function SettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await getSessionContext()
  if (!ctx) return null
  const sp = await searchParams

  const allowed = {
    org: hasPermission(ctx, 'settings.manage'),
    users: hasPermission(ctx, 'users.manage'),
    accounts: hasPermission(ctx, 'settings.manage'),
    audit: hasPermission(ctx, 'audit.view'),
  }

  // تب «امنیت حساب» برای هر عضو فعال است؛ بقیه بر اساس مجوز
  const tabs = [
    { key: 'org', label: 'مجموعه و دورهٔ مالی', ok: allowed.org },
    { key: 'users', label: 'کاربران و دعوت‌ها', ok: allowed.users },
    { key: 'accounts', label: 'صندوق‌ها و بانک‌ها', ok: allowed.accounts },
    { key: 'audit', label: 'رویدادنگار', ok: allowed.audit },
    { key: 'security', label: 'امنیت حساب', ok: true },
  ].filter((t) => t.ok)
  type TabKey = (typeof tabs)[number]['key']

  const requested = tabs.find((t) => t.key === sp.tab)?.key
  const tab: TabKey = requested ?? tabs[0]!.key

  const [org, orgSettings, members, invitations, accounts, balances, audit, sessions] = await Promise.all([
    tab === 'org' ? getOrgById(ctx.orgId) : Promise.resolve(null),
    tab === 'org' ? getOrgSettingsById(ctx.orgId) : Promise.resolve(null),
    tab === 'users' ? listMembers(ctx.orgId) : Promise.resolve([]),
    tab === 'users' ? listInvitations(ctx.orgId) : Promise.resolve([]),
    tab === 'accounts' ? listMoneyAccounts(ctx.orgId) : Promise.resolve([]),
    tab === 'accounts' ? getAccountBalances(ctx.orgId) : Promise.resolve([]),
    tab === 'audit' ? listAuditLogs(ctx.orgId, 150) : Promise.resolve([]),
    tab === 'security' ? listCurrentUserSessions(ctx.userId) : Promise.resolve([]),
  ])

  const balanceMap = new Map(balances.map((b) => [b.account.id, b.balance]))
  const transferCandidates = members.filter((m) => m.userId !== ctx.userId && m.isActive && m.role !== 'owner')

  return (
    <div className="space-y-4">
      <PageHeader title="تنظیمات" subtitle={`${ctx.orgName} · نقش شما: ${roleLabels[ctx.role]}`} />

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/app/settings?tab=${t.key}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              tab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)]'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === 'org' && org && orgSettings ? (
        <div className="space-y-4">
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
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-bold">قفل دورهٔ مالی</h2>
            <p className="mb-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
              برای جلوگیری از تغییر اسناد دوره‌های بسته‌شده (مثلاً پس از تسویهٔ سالانه)، تاریخ را روی آخرین روزِ دوره‌ای که
              باید بسته شود بگذارید. ثبت یا ابطال سند با تاریخِ قبل از آن با پیام خطا رد می‌شود؛ این محدودیت برای همهٔ
              نقش‌ها از جمله مالک برقرار است.
            </p>
            <PeriodLockForm closedBefore={orgSettings.closedBefore ?? null} />
          </Card>
        </div>
      ) : null}

      {tab === 'users' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-bold">دعوت کاربر به مجموعه</h2>
            <p className="mb-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
              اگر کاربر قبلاً در سامانه ثبت‌نام کرده باشد مستقیماً عضو می‌شود؛ در غیر این صورت یک لینک دعوت یک‌بارمصرف (۷
              روز اعتبار) ساخته می‌شود که فقط از طریق همان ایمیل قابل استفاده است. سطح دسترسی هر نقش در سرور اعمال
              می‌شود.
            </p>
            <InviteForm appUrl={publicAppUrl()} />
          </Card>

          {invitations.length > 0 ? (
            <div>
              <h2 className="mb-2 text-sm font-bold">دعوت‌های در انتظار</h2>
              <div className="card divide-y divide-[var(--border)]">
                {invitations.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold" dir="ltr">
                        {inv.email}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
                        نقش: {roleLabels[inv.role]} · اعتبار تا {formatJalaliDateTime(inv.expiresAt)}
                      </div>
                    </div>
                    <RevokeInvitationButton invitationId={inv.id} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <h2 className="mb-2 text-sm font-bold">اعضای مجموعه</h2>
            <div className="card divide-y divide-[var(--border)]">
              {members.map((m) => (
                <div key={m.membershipId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{m.name}</span>
                      <Badge tone={m.role === 'owner' ? 'primary' : 'neutral'}>{roleLabels[m.role]}</Badge>
                      <Badge tone={m.isActive ? 'success' : 'danger'}>{m.isActive ? 'فعال' : 'غیرفعال'}</Badge>
                      {m.userId === ctx.userId ? <Badge tone="warning">شما</Badge> : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]" dir="ltr">
                      {m.email}
                    </div>
                  </div>
                  <MemberRowActions
                    membershipId={m.membershipId}
                    role={m.role}
                    isActive={m.isActive}
                    isSelf={m.userId === ctx.userId}
                    isOwner={m.role === 'owner'}
                  />
                </div>
              ))}
            </div>
          </div>

          {ctx.role === 'owner' ? (
            <Card className="border-amber-200 p-4">
              <h2 className="mb-1 text-sm font-bold">انتقال مالکیت مجموعه</h2>
              <p className="mb-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
                فقط مالک می‌تواند مالکیت را واگذار کند. هر مجموعه در هر لحظه فقط یک مالک دارد.
              </p>
              <TransferOwnershipForm candidates={transferCandidates} />
            </Card>
          ) : null}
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
                    <Badge tone={a.subtype === 'cash' ? 'primary' : 'neutral'}>
                      {a.subtype === 'cash' ? 'صندوق' : 'بانک'}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--muted-foreground)]" dir="ltr">
                    {a.code}
                  </div>
                </div>
                <span
                  className={`text-sm font-bold tabular-nums ${(balanceMap.get(a.id) ?? 0) < 0 ? 'text-[var(--destructive)]' : ''}`}
                >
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
                <span className="shrink-0 text-[11px] text-[var(--muted-foreground)]">
                  {formatJalaliDateTime(a.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'security' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-bold">تغییر رمز عبور</h2>
            <p className="mb-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
              پس از تغییر رمز، همهٔ نشست‌های دیگر خودکار پایان می‌یابند و باید در دستگاه‌های دیگر دوباره وارد شوید.
            </p>
            <ChangePasswordForm />
          </Card>
          <div>
            <h2 className="mb-2 text-sm font-bold">نشست‌های فعال</h2>
            <SessionsPanel
              sessions={sessions.map((s) => ({
                id: s.id,
                createdAt: s.createdAt.toISOString(),
                expiresAt: s.expiresAt.toISOString(),
                ipAddress: s.ipAddress,
                userAgent: s.userAgent,
                current: s.current,
              }))}
            />
            <p className="mt-2 text-[11px] leading-5 text-[var(--muted-foreground)]">
              ورود: {ctx.userName} · <span dir="ltr">{ctx.userEmail}</span> — اگر دستگاهی را نمی‌شناسید، نشست آن را
              پایان دهید و رمز را تغییر دهید.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
