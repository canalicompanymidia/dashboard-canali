import { ChevronDown, Info, Plus } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Explicação recolhida por padrão: quem já sabe usar não precisa ler a
 * regra toda vez; quem tem dúvida abre com um clique.
 */
export function ComoFunciona({
  titulo = 'Como funciona',
  children,
  className,
}: {
  titulo?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <details className={cn('group rounded-lg border border-border bg-muted/30 text-xs text-muted-foreground', className)}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 font-medium text-foreground select-none [&::-webkit-details-marker]:hidden">
        <Info className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="flex-1">{titulo}</span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-1.5 border-t border-border px-3 py-3 leading-relaxed">{children}</div>
    </details>
  )
}

/**
 * Formulário de "novo item" escondido atrás de um botão: a página mostra
 * a lista primeiro, e os campos só aparecem quando a pessoa pede.
 */
export function NovoItem({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border border-dashed border-border open:bg-muted/30">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-4 py-3 text-sm font-semibold select-none hover:bg-accent/40 [&::-webkit-details-marker]:hidden">
        <Plus className="size-4 transition-transform group-open:rotate-45" />
        {titulo}
      </summary>
      <div className="border-t border-border p-4">{children}</div>
    </details>
  )
}
