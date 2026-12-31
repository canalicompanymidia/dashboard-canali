'use client'

import { useState, useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'

import type { Resposta } from '@/app/email/actions'
import { Button, type ButtonProps } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

export type CampoForm = {
  nome: string
  rotulo: string
  tipo?: 'text' | 'email' | 'tel' | 'textarea' | 'select' | 'date' | 'datetime-local'
  opcoes?: { valor: string; rotulo: string }[]
  valor?: string
  obrigatorio?: boolean
  ajuda?: string
  /** Só aparece quando o campo `de` tem um dos valores em `em`. */
  quando?: { de: string; em: string[] }
  lista?: string[]
}

const entrada = 'w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring'

/**
 * Formulário curto em modal: Cancelar e o botão principal no canto
 * inferior direito, como a equipe já conhece. O erro aparece junto ao
 * formulário e o modal só fecha quando a ação dá certo.
 */
export function DialogoForm(props: {
  gatilho: React.ReactNode
  variante?: ButtonProps['variant']
  tamanho?: ButtonProps['size']
  titulo: string
  campos: CampoForm[]
  salvar?: string
  acao: (dados: Record<string, string>) => Promise<Resposta>
  /** Mensagem mostrada no lugar de fechar; {n} vira a quantidade alterada. */
  sucesso?: string
  /** Para onde ir depois de salvar; {id} vira o id criado. */
  irPara?: string
}) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [valores, setValores] = useState<Record<string, string>>({})
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  const valor = (c: CampoForm) => valores[c.nome] ?? c.valor ?? ''
  const visiveis = props.campos.filter((c) => !c.quando || c.quando.em.includes(valores[c.quando.de] ?? props.campos.find((x) => x.nome === c.quando!.de)?.valor ?? ''))

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(null)
    const dados = Object.fromEntries(props.campos.map((c) => [c.nome, valor(c)]))
    iniciar(async () => {
      const r = await props.acao(dados)
      if (!r.ok) return setErro(r.erro)
      // Atualiza também a lista que ficou para trás: ao voltar, o item novo já está lá.
      if (props.irPara && r.id != null) router.push(props.irPara.replace('{id}', String(r.id)))
      router.refresh()
      if (props.sucesso) return setAviso(props.sucesso.replace('{n}', new Intl.NumberFormat('pt-BR').format(r.n ?? 0)).replace('{texto}', r.texto ?? ''))
      setAberto(false)
      setValores({})
    })
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => { setAberto(v); if (!v) { setErro(null); setAviso(null); setValores({}) } }}>
      <DialogTrigger asChild>
        <Button variant={props.variante ?? 'default'} size={props.tamanho ?? 'sm'}>{props.gatilho}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{props.titulo}</DialogTitle>
        </DialogHeader>
        {aviso ? (
          <>
            <p className="text-sm break-all whitespace-pre-line" role="status">{aviso}</p>
            <DialogFooter>
              <Button onClick={() => { setAberto(false); setAviso(null); setValores({}) }}>Fechar</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={enviar} className="space-y-4">
            {visiveis.map((c) => {
              const id = `f-${c.nome}`
              const comum = { id, name: c.nome, required: c.obrigatorio, value: valor(c), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setValores((v) => ({ ...v, [c.nome]: e.target.value })) }
              return (
                <div key={c.nome} className="space-y-1.5">
                  <label htmlFor={id} className="block text-sm font-medium">
                    {c.rotulo}{c.obrigatorio ? <span className="text-destructive"> *</span> : null}
                  </label>
                  {c.tipo === 'textarea' ? (
                    <textarea {...comum} rows={3} className={`${entrada} py-2`} />
                  ) : c.tipo === 'select' ? (
                    <select {...comum} className={`${entrada} h-11 sm:h-9`}>
                      <option value="">Selecione</option>
                      {c.opcoes?.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                    </select>
                  ) : (
                    <>
                      <input {...comum} type={c.tipo ?? 'text'} list={c.lista ? `${id}-l` : undefined} autoComplete="off" className={`${entrada} h-11 sm:h-9`} />
                      {c.lista ? <datalist id={`${id}-l`}>{c.lista.map((o) => <option key={o} value={o} />)}</datalist> : null}
                    </>
                  )}
                  {c.ajuda ? <p className="text-xs text-muted-foreground">{c.ajuda}</p> : null}
                </div>
              )
            })}
            {erro ? <p className="text-sm text-destructive" role="alert">{erro}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
              <Button type="submit" disabled={pendente}>{pendente ? 'Salvando…' : (props.salvar ?? 'Salvar')}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Botão que executa uma ação direta. Com `confirmar`, o primeiro clique
 * só pergunta; o segundo executa. Usado para excluir e remover.
 */
export function BotaoAcao(props: {
  children: React.ReactNode
  acao: () => Promise<Resposta>
  confirmar?: string
  variante?: ButtonProps['variant']
  className?: string
  rotulo?: string
  irPara?: string
  /** Mostra só o ícone de lixeira (para linhas de tabela); o rótulo vai para leitores de tela. */
  lixeira?: boolean
}) {
  const router = useRouter()
  const [pedindo, setPedindo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  const executar = () =>
    iniciar(async () => {
      const r = await props.acao()
      setPedindo(false)
      if (!r.ok) return setErro(r.erro)
      setErro(null)
      if (props.irPara) router.push(props.irPara)
      else router.refresh()
    })

  if (pedindo) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs">
        <span className="text-muted-foreground">{props.confirmar}</span>
        <Button size="sm" variant="destructive" disabled={pendente} onClick={executar}>Sim</Button>
        <Button size="sm" variant="ghost" onClick={() => setPedindo(false)}>Não</Button>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant={props.variante ?? 'ghost'} className={props.lixeira ? 'text-muted-foreground hover:text-destructive' : props.className} disabled={pendente} aria-label={props.rotulo ?? (props.lixeira ? 'Excluir' : undefined)} title={props.lixeira ? 'Excluir' : undefined}
        onClick={() => (props.confirmar ? setPedindo(true) : executar())}>
        {props.lixeira ? <Trash2 className="size-4" aria-hidden /> : props.children}
      </Button>
      {erro ? <span className="text-xs text-destructive" role="alert">{erro}</span> : null}
    </span>
  )
}
