import Link from 'next/link'

import { cn } from '@/lib/utils'

/** Cabeçalho de página: título com contagem à esquerda, ação à direita. */
export function Cabecalho({ titulo, total, children }: { titulo: string; total?: number; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-serif text-2xl font-normal">
        {titulo}
        {total != null ? <span className="tabular text-muted-foreground"> ({new Intl.NumberFormat('pt-BR').format(total)})</span> : null}
      </h2>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  )
}

export function Quadro({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('overflow-x-auto rounded-xl border border-border bg-card', className)}>{children}</div>
}

export const TH = 'px-4 py-2.5 text-left text-[11px] font-semibold tracking-[0.12em] uppercase text-muted-foreground whitespace-nowrap'
export const TD = 'px-4 py-2.5 border-t border-border align-middle'

export function Vazio({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{children}</p>
}

/** Paginação por link: funciona sem JavaScript e o endereço pode ser compartilhado. */
export function Paginacao({ pagina, total, porPagina, href }: { pagina: number; total: number; porPagina: number; href: (p: number) => string }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina))
  if (paginas <= 1) return null
  const botao = 'rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent'
  return (
    <div className="mt-3 flex items-center justify-between gap-3 text-sm text-muted-foreground">
      <span className="tabular">Página {pagina} de {new Intl.NumberFormat('pt-BR').format(paginas)}</span>
      <div className="flex gap-2">
        {pagina > 1 ? <Link className={botao} href={href(pagina - 1)}>Anterior</Link> : null}
        {pagina < paginas ? <Link className={botao} href={href(pagina + 1)}>Próxima</Link> : null}
      </div>
    </div>
  )
}
