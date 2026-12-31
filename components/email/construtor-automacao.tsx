'use client'

import { Fragment, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Clock, CornerDownRight, Flag, GitBranch, List, Mail, Play, Plus, Sheet, Square, Tag, Target, Trash2, UserCog, Webhook, Zap } from 'lucide-react'

import { enviarTesteAvulso, salvarAutomacao } from '@/app/email/actions'
import { EditorCondicoes, type Opcoes } from '@/components/email/construtor-segmento'
import { AvisoDeVariaveis, EditorBlocos } from '@/components/email/editor-blocos'
import { EscolhaComBusca, useAvisoDeSaida } from '@/components/email/escolha'
import { Modelos, type ModeloItem } from '@/components/email/modelos'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ROTULO_DO_PASSO, TIPOS_DE_PASSO, achatar, passoPadrao, type Gatilho, type Passo } from '@/lib/email/automacao-tipos'
import { blocosParaHtml, type Bloco } from '@/lib/email/blocos'
import type { ResumoAutomacao } from '@/lib/email/dados'

type Item = { id: number; nome: string }
type Ctx = Opcoes & { automacoes: Item[]; resumo: ResumoAutomacao; todos: Passo[]; editar: (id: string) => void; modelos: ModeloItem[]; variaveis?: string[]; arrastando: string | null; arrastar: (id: string | null) => void; soltar: (pai: string | null, ramo: 'sim' | 'nao' | null, indice: number) => void }

const entrada = 'h-9 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring'
const icone = 'flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30'
const fNum = (n: number) => new Intl.NumberFormat('pt-BR').format(n)
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const GRUPOS = [...new Set(TIPOS_DE_PASSO.map((t) => t.grupo))]

function Escolher({ valor, itens, aoMudar, vazio, rotulo }: { valor?: number; itens: Item[]; aoMudar: (v: number | undefined) => void; vazio: string; rotulo: string }) {
  if (itens.length > 15) return <EscolhaComBusca rotulo={rotulo} vazio={vazio} valor={valor} itens={itens} aoMudar={aoMudar} className="w-full max-w-md" />
  return (
    <select aria-label={rotulo} value={valor ?? ''} onChange={(e) => aoMudar(e.target.value ? Number(e.target.value) : undefined)} className={`${entrada} w-full max-w-md`}>
      <option value="">{vazio}</option>
      {itens.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}
    </select>
  )
}

function Email({ p, mudar, modelos, variaveis }: { p: Passo; mudar: (parte: Partial<Passo>) => void; modelos: ModeloItem[]; variaveis?: string[] }) {
  const [para, setPara] = useState('')
  const [teste, setTeste] = useState<string | null>(null)
  const [enviando, iniciar] = useTransition()
  const testar = () => iniciar(async () => {
    const r = await enviarTesteAvulso({ assunto: p.assunto ?? '', pre_cabecalho: p.pre_cabecalho ?? '', html: p.html ?? '', remetente_nome: p.remetente_nome ?? '', remetente_email: p.remetente_email ?? '' }, para)
    setTeste(r.ok ? `Teste enviado para ${para}.` : r.erro)
  })
  const [paraHtml, setParaHtml] = useState(false)
  const blocos = (p.blocos ?? null) as Bloco[] | null
  return (
    <div className="space-y-2">
      <input value={p.assunto ?? ''} onChange={(e) => mudar({ assunto: e.target.value })} placeholder="Linha de assunto" aria-label="Linha de assunto" className={`${entrada} w-full`} />
      <AvisoDeVariaveis texto={p.assunto ?? ''} variaveis={variaveis} />
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <input value={p.pre_cabecalho ?? ''} onChange={(e) => mudar({ pre_cabecalho: e.target.value })} placeholder="Pré-cabeçalho" aria-label="Pré-cabeçalho" className={entrada} />
            <input value={p.remetente_nome ?? ''} onChange={(e) => mudar({ remetente_nome: e.target.value })} placeholder="Nome do remetente" aria-label="Nome do remetente" className={entrada} />
            <input type="email" value={p.remetente_email ?? ''} onChange={(e) => mudar({ remetente_email: e.target.value })} placeholder="E-mail do remetente" aria-label="E-mail do remetente" className={entrada} />
          </div>
          <Modelos modelos={modelos} atual={{ html: p.html ?? '', blocos: p.blocos ?? null }} temConteudo={Boolean((p.html ?? '').trim())} aoUsar={(m) => mudar({ html: m.html, blocos: (m.blocos as Bloco[] | null) ?? null })} />
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {blocos ? (
              <div className="space-y-2">
                <EditorBlocos blocos={blocos} aoMudar={(b) => mudar({ blocos: b, html: blocosParaHtml(b) })} variaveis={variaveis} />
                {paraHtml ? (
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">Os blocos viram HTML e não voltam a ser blocos. Trocar?</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => { mudar({ blocos: null }); setParaHtml(false) }}>Sim</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setParaHtml(false)}>Não</Button>
                  </span>
                ) : (
                  <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => setParaHtml(true)}>Editar como HTML</button>
                )}
              </div>
            ) : (
              <textarea value={p.html ?? ''} onChange={(e) => mudar({ html: e.target.value })} spellCheck={false} aria-label="HTML do e-mail" className="h-72 w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-ring" />
            )}
            <iframe title="Prévia do e-mail" sandbox="" srcDoc={p.html || ''} className="h-72 w-full rounded-md border border-border bg-white" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="email" value={para} onChange={(e) => setPara(e.target.value)} placeholder="E-mail para o teste" aria-label="E-mail para o teste" className={`${entrada} w-64 max-w-full`} />
            <Button type="button" variant="outline" size="sm" disabled={enviando || !para} onClick={testar}>{enviando ? 'Enviando…' : 'Enviar teste'}</Button>
            {teste ? <span className="text-xs text-muted-foreground" role="status">{teste}</span> : null}
          </div>
        </div>
    </div>
  )
}

function Corpo({ p, mudar, ctx }: { p: Passo; mudar: (parte: Partial<Passo>) => void; ctx: Ctx }) {
  switch (p.tipo) {
    case 'email': return <Email p={p} mudar={mudar} modelos={ctx.modelos} variaveis={ctx.variaveis} />
    case 'esperar':
      return (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select aria-label="Tipo de espera" value={p.modo ?? 'tempo'} onChange={(e) => mudar(e.target.value === 'hora' ? { modo: 'hora', hora: '09:00', dias: [] } : e.target.value === 'condicao' ? { modo: 'condicao', condicoes: { op: 'e', grupos: [{ op: 'e', cond: [] }] }, limite_dias: 0 } : { modo: 'tempo', valor: 1, unidade: 'dias' })} className={entrada}>
              <option value="tempo">Por um período</option>
              <option value="hora">Até um dia e hora</option>
              <option value="condicao">Até que as condições sejam atendidas</option>
            </select>
            {p.modo === 'hora' ? (
              <>
                <input type="time" aria-label="Horário (Brasília)" value={p.hora ?? '09:00'} onChange={(e) => mudar({ hora: e.target.value })} className={entrada} />
                <label className="flex items-center gap-1.5">até <input type="time" aria-label="Fim da janela (opcional)" value={p.ate ?? ''} onChange={(e) => mudar({ ate: e.target.value || undefined })} className={entrada} /></label>
                <span className="flex flex-wrap gap-1">
                  {DIAS.map((d, i) => {
                    const on = (p.dias ?? []).includes(i)
                    return <button key={d} type="button" aria-pressed={on} onClick={() => mudar({ dias: on ? (p.dias ?? []).filter((x) => x !== i) : [...(p.dias ?? []), i] })} className={`h-8 rounded-md border px-2 text-xs ${on ? 'border-foreground/50 bg-accent font-medium' : 'border-input text-muted-foreground'}`}>{d}</button>
                  })}
                </span>
              </>
            ) : p.modo === 'condicao' ? (
              <label className="flex items-center gap-1.5">no máximo <input type="number" min={0} value={p.limite_dias ?? 0} onChange={(e) => mudar({ limite_dias: Number(e.target.value) || 0 })} className={`${entrada} w-20`} /> dias (0 = sem limite)</label>
            ) : (
              <>
                <input type="number" min={1} aria-label="Quanto tempo" value={p.valor ?? 1} onChange={(e) => mudar({ valor: Number(e.target.value) || 1 })} className={`${entrada} w-20`} />
                <select aria-label="Unidade" value={p.unidade ?? 'dias'} onChange={(e) => mudar({ unidade: e.target.value as Passo['unidade'] })} className={entrada}>
                  <option value="minutos">minutos</option><option value="horas">horas</option><option value="dias">dias</option>
                </select>
              </>
            )}
          </div>
          {p.modo === 'hora' ? <p className="text-xs text-muted-foreground">Horário de Brasília. Sem dia marcado, vale qualquer dia. Com "até", quem chegar dentro do horário segue sem esperar.</p> : null}
          {p.modo === 'condicao' && p.condicoes ? <EditorCondicoes def={p.condicoes} aoMudar={(condicoes) => mudar({ condicoes })} {...ctx} /> : null}
        </div>
      )
    case 'se': return p.condicoes ? <EditorCondicoes def={p.condicoes} aoMudar={(condicoes) => mudar({ condicoes })} {...ctx} /> : null
    case 'objetivo':
      return (
        <div className="space-y-2">
          <input value={p.texto ?? ''} onChange={(e) => mudar({ texto: e.target.value })} placeholder="Nome do objetivo (ex.: Comprou)" aria-label="Nome do objetivo" className={`${entrada} w-full`} />
          <p className="text-xs text-muted-foreground">Quem está em qualquer passo acima e atingir estas condições pula direto para cá.</p>
          {p.condicoes ? <EditorCondicoes def={p.condicoes} aoMudar={(condicoes) => mudar({ condicoes })} {...ctx} /> : null}
        </div>
      )
    case 'tag_add': case 'tag_rem': return <Escolher rotulo="Tag" vazio="Escolha a tag" valor={p.alvo} itens={ctx.tags} aoMudar={(alvo) => mudar({ alvo })} />
    case 'lista_add': case 'lista_rem': return <Escolher rotulo="Lista" vazio={p.tipo === 'lista_rem' ? 'Todas as listas' : 'Escolha a lista'} valor={p.alvo || undefined} itens={ctx.listas} aoMudar={(alvo) => mudar({ alvo: alvo ?? 0 })} />
    case 'iniciar': case 'encerrar_outra': return <Escolher rotulo="Automação" vazio="Escolha a automação" valor={p.alvo} itens={ctx.automacoes} aoMudar={(alvo) => mudar({ alvo })} />
    case 'campo':
      return (
        <div className="flex flex-wrap gap-2">
          <Escolher rotulo="Campo" vazio="Escolha o campo" valor={p.alvo} itens={ctx.campos} aoMudar={(alvo) => mudar({ alvo })} />
          <input value={p.texto ?? ''} onChange={(e) => mudar({ texto: e.target.value })} placeholder="Novo valor (em branco apaga)" aria-label="Novo valor" className={`${entrada} flex-1 basis-48`} />
        </div>
      )
    case 'planilha':
      return (
        <div className="space-y-2">
          <input value={p.url ?? ''} onChange={(e) => mudar({ url: e.target.value })} placeholder="Endereço da planilha (docs.google.com/spreadsheets/d/...)" aria-label="Endereço da planilha" className={`${entrada} w-full`} />
          <input value={p.texto ?? ''} onChange={(e) => mudar({ texto: e.target.value })} placeholder="Aba (em branco = primeira)" aria-label="Aba" className={`${entrada} w-full max-w-xs`} />
          <p className="text-xs text-muted-foreground">Acrescenta uma linha com: data e hora, e-mail, nome, sobrenome e telefone. A planilha precisa estar compartilhada como Editor com a conta de serviço do Google.</p>
        </div>
      )
    case 'webhook': return <input value={p.url ?? ''} onChange={(e) => mudar({ url: e.target.value })} placeholder="https://..." aria-label="Endereço do webhook" className={`${entrada} w-full`} />
    case 'ir_para':
      return (
        <select aria-label="Passo de destino" value={p.destino ?? ''} onChange={(e) => mudar({ destino: e.target.value })} className={`${entrada} w-full max-w-md`}>
          <option value="">Escolha o passo de destino</option>
          {ctx.todos.filter((x) => x.id !== p.id).map((x) => <option key={x.id} value={x.id}>{ctx.todos.indexOf(x) + 1}. {ROTULO_DO_PASSO[x.tipo]}{x.assunto ? `: ${x.assunto}` : ''}</option>)}
        </select>
      )
    default: return null
  }
}

/** O passo em uma linha, para o fluxo caber na tela. */
function resumo(p: Passo, ctx: Ctx): string {
  const nome = (itens: Item[]) => itens.find((x) => x.id === p.alvo)?.nome ?? 'escolha'
  switch (p.tipo) {
    case 'email': return p.assunto || 'sem assunto'
    case 'esperar':
      if (p.modo === 'hora') return `até ${p.hora}${p.ate ? `–${p.ate}` : ''}${p.dias?.length ? ` (${p.dias.map((d) => DIAS[d]).join(', ')})` : ''}`
      if (p.modo === 'condicao') return 'até que as condições sejam atendidas'
      return `${p.valor} ${p.valor === 1 ? (p.unidade ?? 'dias').slice(0, -1) : p.unidade}`
    case 'se': { const n = p.condicoes?.grupos.reduce((t, g) => t + g.cond.length, 0) ?? 0; return n ? `${n} ${n === 1 ? 'condição' : 'condições'}` : 'sem condição: escolha' }
    case 'tag_add': case 'tag_rem': return nome(ctx.tags)
    case 'lista_add': return nome(ctx.listas)
    case 'lista_rem': return p.alvo ? nome(ctx.listas) : 'todas as listas'
    case 'iniciar': case 'encerrar_outra': return nome(ctx.automacoes)
    case 'campo': return `${nome(ctx.campos)} = ${p.texto || '(em branco)'}`
    case 'webhook': return (p.url ?? '').replace(/^https:\/\//, '').split(/[/?]/)[0] || 'informe o endereço'
    case 'planilha': return p.texto ? `aba ${p.texto}` : p.url ? 'primeira aba' : 'informe a planilha'
    case 'objetivo': return p.texto || 'sem nome'
    case 'ir_para': { const i = ctx.todos.findIndex((x) => x.id === p.destino); return i === -1 ? 'escolha o destino' : `passo ${i + 1}` }
    default: return ''
  }
}

const VISUAL: Record<string, { Icone: typeof Mail; cor: string }> = {
  email: { Icone: Mail, cor: 'bg-blue-500/15 text-blue-600 dark:text-blue-400' },
  esperar: { Icone: Clock, cor: 'bg-foreground/10 text-foreground' },
  se: { Icone: GitBranch, cor: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  tag_add: { Icone: Tag, cor: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  tag_rem: { Icone: Tag, cor: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  lista_add: { Icone: List, cor: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  lista_rem: { Icone: List, cor: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  campo: { Icone: UserCog, cor: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  webhook: { Icone: Webhook, cor: 'bg-pink-500/15 text-pink-600 dark:text-pink-400' },
  iniciar: { Icone: Play, cor: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
  encerrar_outra: { Icone: Square, cor: 'bg-foreground/10 text-foreground' },
  ir_para: { Icone: CornerDownRight, cor: 'bg-foreground/10 text-foreground' },
  fim: { Icone: Flag, cor: 'bg-foreground/10 text-foreground' },
  planilha: { Icone: Sheet, cor: 'bg-green-500/15 text-green-600 dark:text-green-400' },
  objetivo: { Icone: Target, cor: 'bg-orange-500/15 text-orange-600 dark:text-orange-400' },
}

const Linha = () => <div className="h-5 w-px shrink-0 bg-border" aria-hidden />

/** O "+" entre dois passos: abre a lista de ações para inserir ali. */
function Mais({ aoEscolher, aoSoltar, arrastando }: { aoEscolher: (tipo: Passo['tipo']) => void; aoSoltar: () => void; arrastando: boolean }) {
  const [aberto, setAberto] = useState(false)
  const [sobre, setSobre] = useState(false)
  // Com um cartão no ar, o "+" vira o lugar de soltar.
  if (arrastando) {
    return (
      <div onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setSobre(true) }} onDragLeave={() => setSobre(false)} onDrop={(e) => { e.preventDefault(); setSobre(false); aoSoltar() }}
        className={`flex h-9 w-64 shrink-0 items-center justify-center rounded-lg border border-dashed text-xs transition-colors ${sobre ? 'border-foreground bg-accent text-foreground' : 'border-border bg-card/60 text-muted-foreground'}`}>
        Solte aqui
      </div>
    )
  }
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Adicionar uma ação aqui" className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-sm hover:border-foreground/40 hover:text-foreground">
          <Plus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="max-h-[70vh] w-64 overflow-y-auto p-2">
        {GRUPOS.map((g) => (
          <div key={g} className="mb-1.5 last:mb-0">
            <p className="rotulo px-2 py-1">{g}</p>
            {TIPOS_DE_PASSO.filter((t) => t.grupo === g).map((t) => {
              const v = VISUAL[t.tipo]
              return (
                <button key={t.tipo} type="button" onClick={() => { setAberto(false); aoEscolher(t.tipo) }} className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-accent">
                  <span className={`flex size-6 shrink-0 items-center justify-center rounded ${v.cor}`}><v.Icone className="size-3.5" /></span>
                  {t.rotulo}
                </button>
              )
            })}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  )
}

/** Um passo no fluxo: cartão compacto. Clicar abre a edição. */
function No({ p, ctx }: { p: Passo; ctx: Ctx }) {
  const v = VISUAL[p.tipo]
  const parados = ctx.resumo.parados[p.id]
  const passaram = ctx.resumo.passos[p.id]
  const texto = resumo(p, ctx)
  return (
    <button type="button" onClick={() => ctx.editar(p.id)} title={passaram ? `${fNum(passaram)} contatos passaram por aqui` : 'Clique para editar; arraste para mover'}
      draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.id); setTimeout(() => ctx.arrastar(p.id), 0) }} onDragEnd={() => ctx.arrastar(null)}
      className={`relative flex w-64 shrink-0 cursor-grab items-center gap-3 rounded-lg border border-border bg-card p-2.5 text-left shadow-sm transition-colors hover:border-foreground/40 focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing ${ctx.arrastando === p.id ? 'opacity-40' : ''}`}>
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-md ${v.cor}`}><v.Icone className="size-4" /></span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{ROTULO_DO_PASSO[p.tipo]}</span>
        {texto ? <span className="block truncate text-xs text-muted-foreground">{texto}</span> : null}
      </span>
      {parados ? <span className="tabular absolute -top-2 -right-2 rounded-full border border-border bg-background px-1.5 text-[11px] font-medium">{fNum(parados)} aqui</span> : null}
    </button>
  )
}

/** Uma sequência do fluxo, de cima para baixo, com "+" entre os passos. O Se/Senão abre dois ramos lado a lado. */
function Sequencia({ passos, aoMudar, ctx, pai = null, ramo = null }: { passos: Passo[]; aoMudar: (p: Passo[]) => void; ctx: Ctx; pai?: string | null; ramo?: 'sim' | 'nao' | null }) {
  // Não se solta um Se/Senão dentro dele mesmo.
  const dentroDoArrastado = Boolean(ctx.arrastando && pai && achatar(ctx.todos.filter((x) => x.id === ctx.arrastando)).some((x) => x.id === pai))
  const alvo = (i: number) => ({ arrastando: Boolean(ctx.arrastando) && !dentroDoArrastado, aoSoltar: () => ctx.soltar(pai, ramo, i) })
  const inserir = (i: number, tipo: Passo['tipo']) => { const novo = passoPadrao(tipo); aoMudar([...passos.slice(0, i), novo, ...passos.slice(i)]); ctx.editar(novo.id) }
  const trocar = (i: number, parte: Partial<Passo>) => aoMudar(passos.map((p, j) => (j === i ? { ...p, ...parte } : p)))
  return (
    <div className="flex flex-col items-center">
      <Linha />
      <Mais aoEscolher={(t) => inserir(0, t)} {...alvo(0)} />
      {passos.map((p, i) => (
        <Fragment key={p.id}>
          <Linha />
          <No p={p} ctx={ctx} />
          {p.tipo === 'se' ? (
            <>
              <Linha />
              <div className="flex">
                {(['sim', 'nao'] as const).map((r, k) => (
                  <div key={r} className={`relative flex min-w-72 flex-col items-center px-4 pt-5 before:absolute before:top-0 before:h-px before:bg-border ${k === 0 ? 'before:right-0 before:left-1/2' : 'before:right-1/2 before:left-0'}`}>
                    <div className="absolute top-0 left-1/2 h-5 w-px bg-border" aria-hidden />
                    <span className={`rounded-full border bg-card px-2.5 py-0.5 text-xs font-medium ${r === 'sim' ? 'border-emerald-500/50 text-emerald-600 dark:text-emerald-400' : 'border-rose-500/50 text-rose-600 dark:text-rose-400'}`}>{r === 'sim' ? 'Sim' : 'Não'}</span>
                    <Sequencia passos={p[r] ?? []} aoMudar={(n) => trocar(i, { [r]: n })} ctx={ctx} pai={p.id} ramo={r} />
                  </div>
                ))}
              </div>
            </>
          ) : p.tipo === 'fim' || p.tipo === 'ir_para' ? null : (
            <>
              <Linha />
              <Mais aoEscolher={(t) => inserir(i + 1, t)} {...alvo(i + 1)} />
            </>
          )}
        </Fragment>
      ))}
    </div>
  )
}

const GATILHOS: { tipo: Gatilho['tipo']; rotulo: string }[] = [
  { tipo: 'tag', rotulo: 'Tag é adicionada' },
  { tipo: 'lista', rotulo: 'Inscreve-se em uma lista' },
  { tipo: 'campo', rotulo: 'Campo é alterado' },
  { tipo: 'form', rotulo: 'Envia um formulário' },
  { tipo: 'abriu', rotulo: 'Abre um e-mail' },
  { tipo: 'clicou', rotulo: 'Clica em um link de e-mail' },
]
const ESTADOS = [['inativa', 'Inativa', 'bg-muted-foreground'], ['ensaio', 'Ensaio', 'bg-amber-500'], ['ativa', 'Ativa', 'bg-emerald-500']] as const

/** Aplica uma mudança em todas as sequências da árvore (a principal e os ramos). */
function emTodas(ps: Passo[], f: (lista: Passo[]) => Passo[]): Passo[] {
  return f(ps).map((p) => (p.tipo === 'se' ? { ...p, sim: emTodas(p.sim ?? [], f), nao: emTodas(p.nao ?? [], f) } : p))
}

/** Tira o passo de onde está e o coloca na posição `indice` da sequência (pai, ramo); pai nulo = fluxo principal. */
function moverPasso(ps: Passo[], id: string, pai: string | null, ramo: 'sim' | 'nao' | null, indice: number): Passo[] {
  const lista = (arv: Passo[]) => (pai == null ? arv : (achatar(arv).find((p) => p.id === pai)?.[ramo ?? 'sim'] ?? null))
  const antes = lista(ps)
  if (!antes) return ps
  const de = antes.findIndex((p) => p.id === id)
  let item: Passo | undefined
  const sem = emTodas(ps, (l) => l.filter((p) => { if (p.id !== id) return true; item = p; return false }))
  if (!item || (pai != null && achatar([item]).some((p) => p.id === pai))) return ps
  const i = de >= 0 && de < indice ? indice - 1 : indice
  const por = (l: Passo[]) => [...l.slice(0, i), item as Passo, ...l.slice(i)]
  if (pai == null) return por(sem)
  const emNo = (l: Passo[]): Passo[] => l.map((p) => (p.id === pai ? { ...p, [ramo ?? 'sim']: por(p[ramo ?? 'sim'] ?? []) } : p.tipo === 'se' ? { ...p, sim: emNo(p.sim ?? []), nao: emNo(p.nao ?? []) } : p))
  return emNo(sem)
}

export function ConstrutorAutomacao(props: { id: number; nome: string; status: string; gatilhos: Gatilho[]; passos: Passo[]; admin: boolean; resumo: ResumoAutomacao; automacoes: Item[]; modelos?: ModeloItem[]; formularios?: Item[]; variaveis?: string[] } & Opcoes) {
  const router = useRouter()
  const [nome, setNome] = useState(props.nome)
  const [status, setStatus] = useState(props.status)
  const [gatilhos, setGatilhos] = useState<Gatilho[]>(props.gatilhos)
  const [passos, setPassos] = useState<Passo[]>(props.passos)
  const [erro, setErro] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()
  const [editando, setEditando] = useState<string | null>(null)
  const [removendo, setRemovendo] = useState(false)
  const [arrastando, setArrastando] = useState<string | null>(null)
  // "Não salvo" = algo difere do que foi aberto ou do último salvamento.
  const base = useRef({ nome: props.nome, status: props.status, gatilhos: props.gatilhos, passos: props.passos })
  const [, redesenhar] = useState(0)
  const sujo = nome !== base.current.nome || status !== base.current.status || gatilhos !== base.current.gatilhos || passos !== base.current.passos
  useAvisoDeSaida(sujo)
  const todos = achatar(passos)
  const emails = [...todos.filter((p) => p.tipo === 'email').map((p) => ({ id: `p:${p.id}`, nome: `Passo ${todos.indexOf(p) + 1}: ${p.assunto || 'sem assunto'}` })), ...(props.emails ?? [])]
  const ctx: Ctx = { modelos: props.modelos ?? [], variaveis: props.variaveis, emails, tags: props.tags, listas: props.listas, campos: props.campos, segmentos: props.segmentos, automacoes: props.automacoes, resumo: props.resumo, todos, editar: (id) => { setRemovendo(false); setEditando(id) }, arrastando, arrastar: setArrastando,
    soltar: (pai, ramo, indice) => { const id = arrastando; setArrastando(null); if (id) setPassos((ps) => moverPasso(ps, id, pai, ramo, indice)) } }
  const itensDe = (t: Gatilho['tipo']) => (t === 'tag' ? props.tags : t === 'lista' ? props.listas : t === 'campo' ? props.campos : t === 'form' ? (props.formularios ?? []) : [])
  const semAlvo = (t: Gatilho['tipo']) => t === 'abriu' || t === 'clicou'
  const atual = editando && editando !== 'gatilhos' ? todos.find((p) => p.id === editando) : undefined
  const e = atual ? props.resumo.emails[atual.id] : undefined
  const mudarPasso = (parte: Partial<Passo>) => setPassos((ps) => emTodas(ps, (l) => l.map((p) => (p.id === editando ? { ...p, ...parte } : p))))
  const mover = (d: -1 | 1) => setPassos((ps) => emTodas(ps, (l) => { const i = l.findIndex((p) => p.id === editando); if (i < 0 || !l[i + d]) return l; const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n }))
  const remover = () => { setPassos((ps) => emTodas(ps, (l) => l.filter((p) => p.id !== editando))); setEditando(null) }

  const salvar = () => {
    setErro(null)
    iniciar(async () => {
      const r = await salvarAutomacao(props.id, { nome, status, gatilhos, passos })
      if (!r.ok) return setErro(r.erro)
      base.current = { nome, status, gatilhos, passos }
      redesenhar((n) => n + 1)
      router.refresh()
    })
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 rounded-t-xl border border-border bg-card px-3 py-2">
        <input value={nome} onChange={(ev) => setNome(ev.target.value)} aria-label="Nome da automação" className="h-9 min-w-0 flex-1 basis-56 rounded-md border border-transparent bg-transparent px-2 text-sm font-medium hover:border-input focus-visible:border-input focus-visible:outline-2 focus-visible:outline-ring" />
        <span className="text-xs text-muted-foreground" role="status">{pendente ? 'Salvando…' : sujo ? 'Alterações não salvas' : 'Salvo'}</span>
        <a href="#contatos" className="flex h-9 items-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent">Ver contatos</a>
        <div className="flex rounded-md border border-input p-0.5" role="group" aria-label="Status da automação">
          {ESTADOS.map(([valor, rotulo, cor]) => (
            <button key={valor} type="button" aria-pressed={status === valor} disabled={valor === 'ativa' && !props.admin && props.status !== 'ativa'} onClick={() => setStatus(valor)}
              title={valor === 'ativa' && !props.admin ? 'Só administradores ativam' : undefined}
              className={`flex h-8 items-center gap-1.5 rounded px-2.5 text-sm disabled:opacity-40 ${status === valor ? 'bg-accent font-medium' : 'text-muted-foreground hover:text-foreground'}`}>
              <span className={`size-2 rounded-full ${status === valor ? cor : 'border border-muted-foreground'}`} aria-hidden />{rotulo}
            </button>
          ))}
        </div>
        <Button type="button" disabled={pendente} onClick={salvar}>Salvar</Button>
      </div>
      {erro ? <p className="border-x border-border bg-card px-3 py-2 text-sm text-destructive" role="alert">{erro}</p> : null}
      <p className="border-x border-border bg-card px-3 pb-2 text-xs text-muted-foreground">
        {status === 'ensaio' ? 'Ensaio: os contatos percorrem o fluxo, mas nada sai do Hub. Cada passo só é registrado.' : status === 'ativa' ? 'Ativa: envia e-mails, chama webhooks e altera contatos de verdade.' : 'Inativa: não reage a nada.'}
      </p>

      <div className="overflow-x-auto rounded-b-xl border border-t-0 border-border bg-[radial-gradient(circle,var(--border)_1px,transparent_1px)] [background-size:18px_18px]">
        <div className="flex w-max min-w-full flex-col items-center px-6 py-8">
          <button type="button" onClick={() => ctx.editar('gatilhos')} className="relative w-80 max-w-full rounded-lg border border-border bg-card px-4 pt-6 pb-3 text-center shadow-sm transition-colors hover:border-foreground/40 focus-visible:outline-2 focus-visible:outline-ring">
            <span className="absolute -top-4 left-1/2 flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-card text-blue-600 dark:text-blue-400"><Zap className="size-4" /></span>
            <span className="block text-xs text-muted-foreground">A automação começa quando</span>
            {gatilhos.length ? gatilhos.map((g, i) => (
              <span key={i} className="mt-0.5 block truncate text-sm font-medium">
                {GATILHOS.find((t) => t.tipo === g.tipo)?.rotulo}{semAlvo(g.tipo) ? '' : `: ${g.alvo ? (itensDe(g.tipo).find((x) => x.id === g.alvo)?.nome ?? '?') : g.tipo === 'lista' ? 'qualquer lista' : 'escolha'}`}
              </span>
            )) : <span className="mt-0.5 block text-sm font-medium">Escolha um gatilho de início</span>}
          </button>
          <Sequencia passos={passos} aoMudar={setPassos} ctx={ctx} />
        </div>
      </div>

      <Dialog open={editando != null} onOpenChange={(v) => { if (!v) setEditando(null) }}>
        <DialogContent className={`max-h-[90dvh] overflow-y-auto ${atual?.tipo === 'email' ? 'sm:max-w-5xl' : atual?.tipo === 'se' || atual?.modo === 'condicao' || editando === 'gatilhos' ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}>
          <DialogHeader>
            <DialogTitle>{editando === 'gatilhos' ? 'A automação começa quando' : atual ? ROTULO_DO_PASSO[atual.tipo] : ''}</DialogTitle>
          </DialogHeader>
          {editando === 'gatilhos' ? (
            <div className="space-y-3">
              {gatilhos.map((g, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <select aria-label="Gatilho" value={g.tipo} onChange={(ev) => setGatilhos((v) => v.map((x, j) => (j === i ? { ...x, tipo: ev.target.value as Gatilho['tipo'], alvo: 0 } : x)))} className={entrada}>
                    {GATILHOS.map((t) => <option key={t.tipo} value={t.tipo}>{t.rotulo}</option>)}
                  </select>
                  {semAlvo(g.tipo) ? <span className="flex-1 basis-48 text-sm text-muted-foreground">Qualquer e-mail enviado pelo Hub</span> : <div className="flex min-w-0 flex-1 basis-48"><Escolher rotulo="Qual" vazio={g.tipo === 'lista' ? 'Qualquer lista' : 'Escolha'} valor={g.alvo || undefined} itens={itensDe(g.tipo)} aoMudar={(alvo) => setGatilhos((v) => v.map((x, j) => (j === i ? { ...x, alvo: alvo ?? 0 } : x)))} /></div>}
                  <select aria-label="Executa" value={g.vezes} onChange={(ev) => setGatilhos((v) => v.map((x, j) => (j === i ? { ...x, vezes: ev.target.value as Gatilho['vezes'] } : x)))} className={entrada}>
                    <option value="uma">Executa: Uma vez</option>
                    <option value="varias">Executa: Várias vezes</option>
                  </select>
                  <button type="button" className={icone} aria-label="Remover gatilho" onClick={() => setGatilhos((v) => v.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                  {g.segmento ? <span className="w-full text-xs text-muted-foreground">Este gatilho tem condições de entrada trazidas da ActiveCampaign.</span> : null}
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setGatilhos((v) => [...v, { tipo: 'tag', alvo: 0, vezes: 'uma' }])}>+ Adicionar outro gatilho</Button>
            </div>
          ) : atual ? (
            <div className="space-y-3">
              {e?.enviados ? <p className="tabular text-xs text-muted-foreground">{fNum(e.enviados)} enviados · {fNum(e.abertos)} abriram · {fNum(e.clicados)} clicaram</p> : null}
              <Corpo p={atual} mudar={mudarPasso} ctx={ctx} />
              {atual.tipo === 'fim' ? <p className="text-sm text-muted-foreground">O contato sai da automação neste ponto.</p> : null}
            </div>
          ) : null}
          <DialogFooter className="sm:justify-between">
            {atual ? (
              <span className="flex flex-wrap items-center gap-1">
                {removendo ? (
                  <>
                    <span className="text-xs text-muted-foreground">{atual.tipo === 'se' ? 'Remover com tudo o que está dentro?' : 'Remover este passo?'}</span>
                    <Button type="button" size="sm" variant="destructive" onClick={remover}>Sim</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setRemovendo(false)}>Não</Button>
                  </>
                ) : (
                  <>
                    <button type="button" className={icone} aria-label="Remover passo" title="Remover" onClick={() => setRemovendo(true)}><Trash2 className="size-4" /></button>
                    <button type="button" className={icone} aria-label="Mover para cima" title="Mover para cima" onClick={() => mover(-1)}><ArrowUp className="size-4" /></button>
                    <button type="button" className={icone} aria-label="Mover para baixo" title="Mover para baixo" onClick={() => mover(1)}><ArrowDown className="size-4" /></button>
                  </>
                )}
              </span>
            ) : <span />}
            <Button type="button" onClick={() => setEditando(null)}>Concluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
