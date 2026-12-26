'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { toUserMessage } from '@/lib/errors'
import { registerOrgSchema } from '@/lib/validation/schemas'
import { provisionOrganization } from '@/lib/services/org'

export type AuthFormState = { error: string } | undefined

function field(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === 'string' ? value : ''
}

export async function registerAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = registerOrgSchema.safeParse({
    name: field(formData, 'name'),
    email: field(formData, 'email'),
    password: field(formData, 'password'),
    orgName: field(formData, 'orgName'),
  })
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'اطلاعات واردشده معتبر نیست.' }
  const { name, email, password, orgName } = parsed.data

  try {
    const result = await auth.api.signUpEmail({ body: { name, email, password } })
    const userId = result.user.id
    await db.transaction(async (tx) => {
      await provisionOrganization(tx, { userId, orgName })
    })
  } catch (error) {
    return { error: toUserMessage(error) }
  }

  redirect('/app')
}

export async function loginAction(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = field(formData, 'email').trim().toLowerCase()
  const password = field(formData, 'password')
  if (!email || !password) return { error: 'ایمیل و رمز عبور را وارد کنید.' }

  try {
    await auth.api.signInEmail({ body: { email, password } })
  } catch {
    return { error: 'ایمیل یا رمز عبور نادرست است.' }
  }

  redirect('/app')
}

export async function logoutAction(): Promise<void> {
  try {
    await auth.api.signOut({ headers: await headers() })
  } catch {
    // سشن نامعتبر است؛ خروج همچنان انجام می‌شود
  }
  redirect('/login')
}
