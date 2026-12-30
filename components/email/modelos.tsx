'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import { carregarModelo, excluirModelo, salvarModelo } from '@/app/email/actions'
import { Button } from '@/components/ui/button'

export type ModeloItem = { id: number; nome: string }
const entrada = 'h-9 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring'

/**
 * Modelos de e-mail: usar um salvo no lugar do conteúdo atual, ou salvar o
 * conteúdo atual como modelo. Fica acima do editor do e-mail.
 */
export function Modelos(p: { modelos: ModeloItem[]; atual: { html: string; blocos: unknown }; temConteudo: boolean; aoUsar: (m: { html: string; blocos: unknown }) => void }) {
  const router = useRouter()
  const [escolhido, setEscolhido] = useState('')
  const [nome, setNome] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  const usar = () => iniciar(async () => {
    const r = await carregarModelo(Number(escolhido))
    if (!r.ok) return setAviso(r.erro)
    p.aoUsar({ html: r.html, blocos: r.blocos })
    setEscolhido('')
    setAviso('Modelo aplicado.')
  })
  const salvar = () => iniciar(async () => {
    const r = await salvarModelo(nome ?? '', p.atual.html, p.atual.blocos)
    if (!r.ok) return setAviso(r.erro)
    setNome(null)
    setAviso('Modelo salvo.')
    router.refresh()
  })
  const excluir = () => iniciar(async () => {
    const r = await excluirModelo(Number(escolhido))
    setAviso(r.ok ? 'Modelo excluído.' : r.erro)
    if (r.ok) { setEscolhido(''); router.refresh() }
  })

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {p.modelos.length ? (
        <>
          <select aria-label="Modelos de e-mail" value={escolhido} onChange={(e) => { setEscolhido(e.target.value); setAviso(null) }} className={`${entrada} max-w-56`}>
            <option value="">Usar um modelo</option>
            {p.modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </select>
          {escolhido ? (
            <>
              <Button type="button" size="sm" variant="outline" disabled={pendente} onClick={usar}>{p.temConteudo ? 'Substituir o conteúdo' : 'Aplicar'}</Button>
              <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" disabled={pendente} onClick={excluir}>Excluir modelo</Button>
            </>
          ) : null}
        </>
      ) : null}
      {nome == null ? (
        p.temConteudo && !escolhido ? <Button type="button" size="sm" variant="ghost" onClick={() => { setNome(''); setAviso(null) }}>Salvar como modelo</Button> : null
      ) : (
        <>
          <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); salvar() } }} placeholder="Nome do modelo" aria-label="Nome do modelo" className={`${entrada} w-48`} />
          <Button type="button" size="sm" disabled={pendente || !nome.trim()} onClick={salvar}>Salvar</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setNome(null)}>Cancelar</Button>
        </>
      )}
      {aviso ? <span className="text-xs text-muted-foreground" role="status">{aviso}</span> : null}
    </div>
  )
}
