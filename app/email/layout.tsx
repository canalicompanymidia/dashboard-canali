import type { Metadata } from 'next'

import { EmailNav } from '@/components/email/email-nav'
import { requireColaborador } from '@/lib/auth'

export const metadata: Metadata = { title: 'E-mail' }

export default async function EmailLayout({ children }: { children: React.ReactNode }) {
  // Cobre todas as páginas de /email: nenhuma abre sem colaborador ativo.
  await requireColaborador()
  return (
    <div className="hero-surface">
      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <h1 className="pt-4 font-serif text-3xl leading-tight font-normal tracking-[-0.01em] sm:pt-6 sm:text-4xl">E-mail</h1>
        <div className="mt-5 grid gap-5 md:grid-cols-[180px_minmax(0,1fr)]">
          <EmailNav />
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </div>
  )
}
