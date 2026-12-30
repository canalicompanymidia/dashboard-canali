'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { cn } from '@/lib/utils'

// Mesma ordem e os mesmos nomes do menu que a equipe já usa.
const GRUPOS: { titulo?: string; itens: { href: string; rotulo: string }[] }[] = [
  { itens: [{ href: '/email/campanhas', rotulo: 'Campanhas' }, { href: '/email/automacoes', rotulo: 'Automações' }] },
  { titulo: 'Público', itens: [{ href: '/email/contatos', rotulo: 'Contatos' }, { href: '/email/listas', rotulo: 'Listas' }, { href: '/email/segmentos', rotulo: 'Segmentos' }] },
  { titulo: 'Gerenciar', itens: [{ href: '/email/tags', rotulo: 'Tags' }, { href: '/email/campos', rotulo: 'Campos' }, { href: '/email/integracoes', rotulo: 'Integrações' }] },
]

export function EmailNav() {
  const caminho = usePathname()
  return (
    <nav aria-label="E-mail" className="flex gap-1 overflow-x-auto pb-1 md:block md:space-y-4 md:overflow-visible md:pb-0">
      {GRUPOS.map((g, i) => (
        <div key={i} className="flex gap-1 md:block md:space-y-0.5">
          {g.titulo ? <p className="rotulo hidden px-3 pb-1 md:block">{g.titulo}</p> : null}
          {g.itens.map((item) => {
            const ativo = caminho === item.href || caminho.startsWith(item.href + '/')
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={ativo ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center rounded-md px-3 text-sm whitespace-nowrap transition-colors md:min-h-10',
                  ativo ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {item.rotulo}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
