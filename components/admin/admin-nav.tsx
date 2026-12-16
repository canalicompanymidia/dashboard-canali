'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Download, FolderOpen, HandCoins, KeyRound, LayoutGrid, Layers, Target, Users } from 'lucide-react'

import { cn } from '@/lib/utils'

const LINKS = [
  { href: '/admin', label: 'Início', icon: LayoutGrid },
  { href: '/admin/metas', label: 'Metas', icon: Target },
  { href: '/admin/vendas', label: 'Vendas', icon: HandCoins },
  { href: '/admin/acoes', label: 'Ações', icon: Layers },
  { href: '/admin/documentos', label: 'Documentos', icon: FolderOpen },
  { href: '/admin/cofre', label: 'Cofre', icon: KeyRound },
  { href: '/admin/colaboradores', label: 'Acessos', icon: Users },
  { href: '/admin/clickup', label: 'ClickUp', icon: Download },
]

export function AdminNav() {
  const pathname = usePathname()

  return (
    <nav className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label="Seções do admin">
      <ul className="inline-flex min-w-full gap-1 rounded-lg border border-border bg-card p-1">
        {LINKS.map((link) => {
          // '/admin' só fica ativo na rota exata; as demais aceitam subrotas.
          const isActive =
            link.href === '/admin' ? pathname === '/admin' : pathname.startsWith(link.href)

          return (
            <li key={link.href} className="shrink-0 sm:flex-1">
              <Link
                href={link.href}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <link.icon className="size-4" />
                <span>{link.label}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
