import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionContext } from '@/lib/auth-guards'
import { registrationMode } from '@/lib/env'
import { BarChart3, Boxes, CreditCard, FileText, ShieldCheck, Smartphone, Wallet } from 'lucide-react'

const features = [
  {
    icon: FileText,
    title: 'فروش حق‌العمل',
    desc: 'ریز بار نامحدود، کارمزد درصدی یا مبلغی، کرایه و مخارج، شراکت موقت و صافی قابل چاپ و اشتراک با لینک.',
  },
  {
    icon: Boxes,
    title: 'سردخانه',
    desc: 'ثبت بار هر ماشین، میانگین بهای تمام‌شده و فروش تفکیک‌شده با سود واقعی هر بار.',
  },
  {
    icon: Wallet,
    title: 'دریافت و پرداخت',
    desc: 'نقد، کارت‌به‌کارت، ساتنا، پایا و چک؛ انتقال بین صندوق و بانک‌ها و تسهیلات با اقساط.',
  },
  {
    icon: CreditCard,
    title: 'مدیریت چک',
    desc: 'چرخهٔ کامل چک: نزد صندوق، در جریان وصول، وصول، برگشتی، نقد و پرداخت دسته‌چک.',
  },
  {
    icon: BarChart3,
    title: 'گزارش‌های دقیق',
    desc: 'صورتحساب طرف‌حساب، سود و زیان، ترازنامه، گردش صندوق و گزارش روزانه — همه از دفتر کل دوطرفه.',
  },
  {
    icon: Smartphone,
    title: 'موبایل‌اول و همیشه همراه',
    desc: 'طراحی راست‌چین و سریع روی موبایل و دسکتاپ؛ ثبت فروش و صافی در چند ثانیه.',
  },
  {
    icon: ShieldCheck,
    title: 'امنیت چندلایه',
    desc: 'دسترسی نقش‌محور، جداسازی دادهٔ هر مجموعه، رویدادنگار کامل و ابطال اسناد فقط با ثبت سند معکوس در دفتر کل.',
  },
]

export default async function LandingPage() {
  const ctx = await getSessionContext()
  if (ctx) redirect('/app')

  // در حالت «دعوت» ثبت‌نام عمومی وجود ندارد و دکمه‌های ساخت حساب نمایش داده نمی‌شوند
  const inviteOnly = registrationMode() === 'invite'

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-[var(--primary)] text-base font-black text-white">
            ت
          </span>
          <span className="text-base font-extrabold">تضمین وب</span>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/login" className="btn-ghost h-10 px-3 text-xs">
            ورود
          </Link>
          {inviteOnly ? null : (
            <Link href="/register" className="btn-primary h-10 px-4 text-xs">
              شروع رایگان
            </Link>
          )}
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-10 pt-6 text-center sm:pt-14">
        <span className="inline-flex items-center rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] font-bold text-[var(--accent-foreground)]">
          نسخهٔ ابری و موبایلی نرم‌افزار تضمین
        </span>
        <h1 className="mx-auto mt-4 max-w-3xl text-3xl font-black leading-tight tracking-tight sm:text-5xl">
          حسابداری حق‌العمل میوه و تره‌بار،
          <br />
          <span className="text-[var(--primary)]">ساده، سریع، دقیق</span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-sm leading-7 text-[var(--muted-foreground)] sm:text-base">
          فروش حق‌العمل، خرید و فروش، سردخانه، دریافت و پرداخت، چک و گزارش‌ها — همه روی یک دفتر کل دوطرفه که ریالی
          اشتباه نمی‌کند. از مغازه با موبایل کار کنید و از دفتر با دسکتاپ.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {inviteOnly ? (
            <Link href="/login" className="btn-primary px-6">
              ورود به حساب
            </Link>
          ) : (
            <>
              <Link href="/register" className="btn-primary px-6">
                ساخت حساب و مجموعه
              </Link>
              <Link href="/login" className="btn-secondary px-6">
                ورود به حساب
              </Link>
            </>
          )}
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-3 px-5 pb-16 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="card p-5">
            <div className="mb-3 flex size-10 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-foreground)]">
              <f.icon className="size-5" strokeWidth={1.8} />
            </div>
            <h2 className="text-sm font-bold">{f.title}</h2>
            <p className="mt-1.5 text-xs leading-6 text-[var(--muted-foreground)]">{f.desc}</p>
          </div>
        ))}
      </section>

      <footer className="border-t border-[var(--border)] py-6 text-center text-[11px] text-[var(--muted-foreground)]">
        تضمین وب — نسخهٔ تحت وب نرم‌افزار حسابداری تضمین
      </footer>
    </div>
  )
}
