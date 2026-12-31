'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'

import { contarDestinatarios, enviarCampanha, enviarTeste, salvarCampanha, type DadosCampanha } from '@/app/email/actions'
import { SeletorTags } from '@/components/email/construtor-segmento'
import { AvisoDeVariaveis, EditorBlocos } from '@/components/email/editor-blocos'
import { useAvisoDeSaida } from '@/components/email/escolha'
import { Modelos, type ModeloItem } from '@/components/email/modelos'
import { Button } from '@/components/ui/button'
import { blocoPadrao, blocosParaHtml, normalizarBlocos, type Bloco } from '@/lib/email/blocos'

type Item = { id: number; nome: string }
const entrada = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring'
const fNum = (n: number) => new Intl.NumberFormat('pt-BR').format(n)

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h3 className="rotulo mb-3">{titulo}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  )
}
function Campo({ rotulo, children, ajuda }: { rotulo: string; children: React.ReactNode; ajuda?: string }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="font-medium">{rotulo}</span>
      {children}
      {ajuda ? <span className="block text-xs text-muted-foreground">{ajuda}</span> : null}
    </label>
  )
}

export function EditorCampanha(props: { id: number; inicial: DadosCampanha; agendadaPara: string; listas: Item[]; segmentos: Item[]; variaveis: string[]; meuEmail: string; destinatarios: number | null; modelos: ModeloItem[] }) {
  const router = useRouter()
  // Campanha nova (sem conteúdo) já abre no editor de blocos.
  const [d, setD] = useState<DadosCampanha>(() => {
    const blocos = normalizarBlocos(props.inicial.blocos) ?? (props.inicial.html.trim() ? null : [blocoPadrao('texto')])
    return { ...props.inicial, blocos, html: blocos ? blocosParaHtml(blocos) : props.inicial.html }
  })
  const blocos = d.blocos as Bloco[] | null
  const mudarBlocos = (b: Bloco[]) => mudar({ blocos: b, html: blocosParaHtml(b) })
  const [quando, setQuando] = useState(props.agendadaPara)
  const [modo, setModo] = useState<'agora' | 'agendar'>(props.agendadaPara ? 'agendar' : 'agora')
  const [teste, setTeste] = useState(props.meuEmail)
  const [total, setTotal] = useState<number | null>(props.destinatarios)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [pendente, iniciar] = useTransition()
  const [sujo, setSujo] = useState(false)
  const [trocando, setTrocando] = useState<'blocos' | 'html' | null>(null)
  useAvisoDeSaida(sujo)
  const mudar = (parte: Partial<DadosCampanha>) => { setD((v) => ({ ...v, ...parte })); setConfirmando(false); setSujo(true) }

  const recontar = (listas: number[], segmento: number | null) => {
    mudar({ listas, segmento_id: segmento })
    if (!listas.length) return setTotal(null)
    iniciar(async () => {
      const r = await contarDestinatarios(listas, segmento)
      setTotal(r.ok ? (r.n ?? 0) : null)
    })
  }

  const rodar = (acao: 'salvar' | 'sair' | 'teste' | 'enviar') => {
    setErro(null)
    setAviso(null)
    iniciar(async () => {
      const s = await salvarCampanha(props.id, d)
      if (!s.ok) return setErro(s.erro)
      setSujo(false)
      if (acao === 'salvar') return setAviso('Salvo.')
      if (acao === 'sair') return router.push('/email/campanhas')
      if (acao === 'teste') {
        const r = await enviarTeste(props.id, teste)
        return r.ok ? setAviso(`Teste enviado para ${teste}.`) : setErro(r.erro)
      }
      const r = await enviarCampanha(props.id, modo === 'agendar' ? quando : '')
      if (!r.ok) { setConfirmando(false); return setErro(r.erro) }
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="O que falta para enviar">
        {([['Assunto', Boolean(d.assunto.trim())], ['Destinatários', d.listas.length > 0 && total !== 0], ['Conteúdo', Boolean(d.html.trim())]] as [string, boolean][]).map(([rotulo, ok]) => (
          <li key={rotulo} className={`flex items-center gap-1.5 ${ok ? '' : 'text-muted-foreground'}`}>
            <span aria-hidden className={`inline-block size-2 rounded-full ${ok ? 'bg-emerald-500' : 'border border-muted-foreground'}`} />
            {rotulo}<span className="sr-only">{ok ? ': pronto' : ': falta preencher'}</span>
          </li>
        ))}
      </ul>
      <Secao titulo="E-mail">
        <Campo rotulo="Nome da campanha" ajuda="Só a equipe vê."><input value={d.nome} onChange={(e) => mudar({ nome: e.target.value })} className={entrada} /></Campo>
        <Campo rotulo="Linha de assunto"><input value={d.assunto} onChange={(e) => mudar({ assunto: e.target.value })} className={entrada} /><AvisoDeVariaveis texto={d.assunto} variaveis={props.variaveis} /></Campo>
        <Campo rotulo="Pré-cabeçalho" ajuda="Texto que aparece ao lado do assunto na caixa de entrada."><input value={d.pre_cabecalho} onChange={(e) => mudar({ pre_cabecalho: e.target.value })} className={entrada} /></Campo>
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Nome do remetente"><input value={d.remetente_nome} onChange={(e) => mudar({ remetente_nome: e.target.value })} className={entrada} /></Campo>
          <Campo rotulo="E-mail do remetente"><input type="email" value={d.remetente_email} onChange={(e) => mudar({ remetente_email: e.target.value })} className={entrada} /></Campo>
          <Campo rotulo="Responder para"><input type="email" value={d.responder_para} placeholder="O mesmo do remetente" onChange={(e) => mudar({ responder_para: e.target.value })} className={entrada} /></Campo>
        </div>
      </Secao>

      <Secao titulo="Destinatários">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 text-sm">
            <span className="block font-medium">Listas</span>
            <div className="flex"><SeletorTags nome="lista" tags={props.listas} ids={d.listas} aoMudar={(ids) => recontar(ids, d.segmento_id)} /></div>
          </div>
          <Campo rotulo="Segmento">
            <select value={d.segmento_id ?? ''} onChange={(e) => recontar(d.listas, e.target.value ? Number(e.target.value) : null)} className={entrada}>
              <option value="">Todos os contatos das listas</option>
              {props.segmentos.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </Campo>
        </div>
        <p className="text-sm tabular" role="status">
          {total == null ? <span className="text-muted-foreground">Escolha as listas para ver quantos contatos recebem.</span> : <><span className="font-medium">{fNum(total)}</span> contatos ativos recebem. Descadastrados e devolvidos ficam de fora.</>}
        </p>
      </Secao>

      <Secao titulo="Conteúdo">
        <Modelos modelos={props.modelos} atual={{ html: d.html, blocos: d.blocos }} temConteudo={Boolean(d.html.trim())} aoUsar={(m) => mudar({ blocos: normalizarBlocos(m.blocos), html: m.html })} />
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <button type="button" onClick={() => { if (!blocos) { if (d.html.trim()) setTrocando('blocos'); else mudarBlocos([blocoPadrao('texto')]) } }}
                className={`h-8 rounded-md px-3 font-medium ${blocos ? 'bg-accent' : 'text-muted-foreground hover:bg-accent'}`}>Blocos</button>
              <button type="button" onClick={() => { if (blocos) setTrocando('html') }}
                className={`h-8 rounded-md px-3 font-medium ${blocos ? 'text-muted-foreground hover:bg-accent' : 'bg-accent'}`}>HTML</button>
              {trocando ? (
                <span className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground">{trocando === 'html' ? 'Os blocos viram HTML e não voltam a ser blocos. Trocar?' : 'O HTML atual vira um bloco de HTML. Trocar?'}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => { if (trocando === 'html') mudar({ blocos: null }); else mudarBlocos([{ tipo: 'html', html: d.html }]); setTrocando(null) }}>Sim</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setTrocando(null)}>Não</Button>
                </span>
              ) : null}
            </div>
            {blocos ? (
              <EditorBlocos blocos={blocos} aoMudar={mudarBlocos} variaveis={props.variaveis} />
            ) : (
              <textarea value={d.html} onChange={(e) => mudar({ html: e.target.value })} spellCheck={false} aria-label="HTML do e-mail" placeholder="Cole aqui o HTML do e-mail" className="h-96 w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-ring" />
            )}
            <p className="text-xs text-muted-foreground">
              Personalização: {['%FIRSTNAME%', '%EMAIL%', '%UNSUBSCRIBELINK%', ...props.variaveis.slice(0, 3).map((v) => `%${v}%`)].join(' · ')}. Sem link de descadastro no texto, o Hub coloca o rodapé sozinho.
            </p>
          </div>
          <iframe title="Prévia do e-mail" sandbox="" srcDoc={d.html || '<p style="font:14px Arial;color:#888;padding:16px">A prévia aparece aqui.</p>'} className="h-[32rem] w-full rounded-md border border-border bg-white lg:sticky lg:top-4" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="email" value={teste} onChange={(e) => setTeste(e.target.value)} aria-label="E-mail para o teste" className={`${entrada} max-w-64`} />
          <Button type="button" variant="outline" size="sm" disabled={pendente} onClick={() => rodar('teste')}>Enviar teste</Button>
        </div>
      </Secao>

      <Secao titulo="Cronograma">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="modo" checked={modo === 'agora'} onChange={() => { setModo('agora'); setConfirmando(false) }} /> Enviar imediatamente</label>
          <label className="flex items-center gap-2"><input type="radio" name="modo" checked={modo === 'agendar'} onChange={() => { setModo('agendar'); setConfirmando(false) }} /> Agendar</label>
          {modo === 'agendar' ? <input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} aria-label="Data e hora (horário de Brasília)" className={`${entrada} max-w-56`} /> : null}
        </div>
      </Secao>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-2 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
        {confirmando ? (
          <>
            <span className="text-sm">{modo === 'agendar' ? 'Agendar' : 'Enviar agora'} para <b className="tabular">{total != null ? fNum(total) : '?'}</b> contatos?</span>
            <Button type="button" disabled={pendente} onClick={() => rodar('enviar')}>{pendente ? 'Enviando…' : 'Sim, confirmar'}</Button>
            <Button type="button" variant="ghost" onClick={() => setConfirmando(false)}>Voltar</Button>
          </>
        ) : (
          <>
            <Button type="button" disabled={pendente} onClick={() => { setErro(null); setAviso(null); setConfirmando(true) }}>{modo === 'agendar' ? 'Agendar' : 'Enviar agora'}</Button>
            <Button type="button" variant="outline" disabled={pendente} onClick={() => rodar('sair')}>Salvar e sair</Button>
            <Button type="button" variant="ghost" disabled={pendente} onClick={() => rodar('salvar')}>Salvar</Button>
          </>
        )}
        {erro ? <span className="text-sm text-destructive" role="alert">{erro}</span> : null}
        {aviso ? <span className="text-sm" role="status">{aviso}</span> : null}
      </div>
    </div>
  )
}
