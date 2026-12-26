import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getSessionContext } from '@/lib/auth-guards'
import { AppShell } from '@/components/app-shell'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await getSessionContext()
  if (!ctx) redirect('/login')
  return <AppShell ctx={ctx}>{children}</AppShell>
}
