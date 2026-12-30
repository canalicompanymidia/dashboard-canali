'use client'

import { useEffect, useMemo, useState } from 'react'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

type Item = { id: number; nome: string }

/**
 * Escolha de UM item com busca, para listas longas (são centenas de tags).
 * Com `nome`, leva o valor em um campo oculto: funciona dentro de <form>.
 */
export function EscolhaComBusca(p: { itens: Item[]; valor?: number; aoMudar?: (v: number | undefined) => void; vazio: string; rotulo: string; nome?: string; className?: string }) {
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const [interno, setInterno] = useState(p.valor)
  const valor = p.aoMudar ? p.valor : interno
  const termo = busca.trim().toLowerCase()
  const visiveis = useMemo(() => (termo ? p.itens.filter((i) => i.nome.toLowerCase().includes(termo)) : p.itens).slice(0, 80), [p.itens, termo])
  const atual = p.itens.find((i) => i.id === valor)
  const escolher = (v: number | undefined) => { setInterno(v); p.aoMudar?.(v); setAberto(false); setBusca('') }
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      {p.nome ? <input type="hidden" name={p.nome} value={valor ?? ''} /> : null}
      <PopoverTrigger asChild>
        <button type="button" aria-label={p.rotulo} className={`h-11 min-w-0 truncate rounded-md border border-input bg-background px-2.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring sm:h-9 ${atual ? '' : 'text-muted-foreground'} ${p.className ?? ''}`}>
          {atual?.nome ?? p.vazio}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-2">
        <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar" aria-label="Pesquisar" className="mb-2 h-11 w-full rounded-md border border-input bg-background px-2.5 text-sm sm:h-9" />
        <ul className="max-h-64 overflow-y-auto">
          {valor != null ? <li><button type="button" onClick={() => escolher(undefined)} className="flex min-h-10 w-full items-center rounded px-2 text-left text-sm text-muted-foreground hover:bg-accent">{p.vazio}</button></li> : null}
          {visiveis.map((i) => (
            <li key={i.id}><button type="button" onClick={() => escolher(i.id)} className={`flex min-h-10 w-full items-center rounded px-2 text-left text-sm hover:bg-accent ${i.id === valor ? 'bg-accent font-medium' : ''}`}><span className="truncate">{i.nome}</span></button></li>
          ))}
          {!visiveis.length ? <li className="px-2 py-3 text-sm text-muted-foreground">Nada encontrado.</li> : null}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** Avisa antes de fechar ou recarregar a página com alterações não salvas. */
export function useAvisoDeSaida(sujo: boolean) {
  useEffect(() => {
    if (!sujo) return
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', aviso)
    return () => window.removeEventListener('beforeunload', aviso)
  }, [sujo])
}
