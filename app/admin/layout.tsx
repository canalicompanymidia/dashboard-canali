import type { Metadata } from 'next'

import { AdminNav } from '@/components/admin/admin-nav'
import { requireAdmin } from '@/lib/auth'

export const metadata: Metadata = {
  title: 'Painel Administrativo',
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Barreira do admin. O layout cobre TODAS as subrotas de /admin de uma
  // vez — incluindo qualquer página futura, que nasce protegida sem
  // ninguém precisar lembrar de adicionar a checagem.
  const admin = await requireAdmin()

  return (
    <div className="hero-surface">
    <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-2 pt-4 sm:pt-6">
        <h1 className="font-serif text-3xl leading-tight font-normal tracking-[-0.01em] sm:text-4xl">Admin</h1>
        <p className="text-xs text-muted-foreground">{admin.nome ?? admin.email}</p>
      </header>

      <AdminNav />

      <div className="mt-5">{children}</div>
    </div>
    </div>
  )
}
