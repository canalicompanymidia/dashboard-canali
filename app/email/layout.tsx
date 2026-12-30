import type { Metadata } from 'next'

import { EmailNav } from '@/components/email/email-nav'
import { requireColaborador } from '@/lib/auth'

export const metadata: Metadata = { title: 'E-mail' }

export default async function EmailLayout({ children }: { children: React.ReactNode }) {
  // Cobre todas as páginas de /email: nenhuma abre sem colaborador ativo.
  await requireColaborador()
  return (
    <div className="hero-surface em-modulo">
      <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-6 lg:px-8">
        <h1 className="rotulo">E-mail Marketing</h1>
        <div className="mt-3 grid gap-5 md:grid-cols-[180px_minmax(0,1fr)]">
          <EmailNav />
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </div>
  )
}
