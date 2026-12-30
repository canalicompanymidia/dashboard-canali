'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import { iniciarImportacao } from '@/app/email/actions'
import { Button } from '@/components/ui/button'

const FASES: Record<string, string> = {
  meta: 'Lendo listas, tags e campos',
  contatos: 'Importando contatos ativos',
  bloq2: 'Importando descadastrados',
  bloq3: 'Importando devolvidos',
}

export function Importacao(props: { fase: string; contatos: number; bloqueios: number; erro: string | null; admin: boolean; temChave: boolean }) {
  const router = useRouter()
  const [pendente, iniciar] = useTransition()
  const [erro, setErro] = useState<string | null>(null)
  const rodando = props.fase in FASES

  // Enquanto a carga roda, a tela se atualiza sozinha a cada 20 segundos.
  useEffect(() => {
    if (!rodando) return
    const t = setInterval(() => router.refresh(), 20_000)
    return () => clearInterval(t)
  }, [rodando, router])

  if (props.fase === 'fim' && !props.erro) return null
  const n = new Intl.NumberFormat('pt-BR')

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm" role="status">
      {rodando ? (
        <p className="min-w-0 flex-1">
          <span className="font-medium">{FASES[props.fase]}…</span>{' '}
          <span className="tabular text-muted-foreground">
            {n.format(props.contatos)} contatos · {n.format(props.bloqueios)} bloqueios
          </span>
        </p>
      ) : (
        <p className="min-w-0 flex-1 text-muted-foreground">
          {props.temChave ? 'A base da ActiveCampaign ainda não foi importada.' : 'Falta cadastrar a chave da ActiveCampaign na Vercel para importar a base.'}
        </p>
      )}
      {props.erro || erro ? <p className="w-full text-destructive">{erro ?? `Última tentativa falhou: ${props.erro}`}</p> : null}
      {!rodando && props.admin && props.temChave ? (
        <Button
          size="sm"
          disabled={pendente}
          onClick={() => iniciar(async () => { const r = await iniciarImportacao(); setErro(r.ok ? null : (r.erro ?? 'Não foi possível iniciar.')); router.refresh() })}
        >
          {pendente ? 'Iniciando…' : 'Importar da ActiveCampaign'}
        </Button>
      ) : null}
    </div>
  )
}
