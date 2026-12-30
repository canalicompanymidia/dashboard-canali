'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from 'lucide-react'

import { salvarAutomacao } from '@/app/email/actions'
import { EditorCondicoes, type Opcoes } from '@/components/email/construtor-segmento'
import { EditorBlocos } from '@/components/email/editor-blocos'
import { EscolhaComBusca, useAvisoDeSaida } from '@/components/email/escolha'
import { Button } from '@/components/ui/button'
import { ROTULO_DO_PASSO, TIPOS_DE_PASSO, achatar, passoPadrao, type Gatilho, type Passo } from '@/lib/email/automacao-tipos'
import { blocosParaHtml, type Bloco } from '@/lib/email/blocos'
import type { ResumoAutomacao } from '@/lib/email/dados'

type Item = { id: number; nome: string }
type Ctx = Opcoes & { automacoes: Item[]; resumo: ResumoAutomacao; todos: Passo[]; abertos: Set<string>; alternar: (id: string) => void }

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

function Email({ p, mudar }: { p: Passo; mudar: (parte: Partial<Passo>) => void }) {
  const [paraHtml, setParaHtml] = useState(false)
  const blocos = (p.blocos ?? null) as Bloco[] | null
  return (
    <div className="space-y-2">
      <input value={p.assunto ?? ''} onChange={(e) => mudar({ assunto: e.target.value })} placeholder="Linha de assunto" aria-label="Linha de assunto" className={`${entrada} w-full`} />
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <input value={p.pre_cabecalho ?? ''} onChange={(e) => mudar({ pre_cabecalho: e.target.value })} placeholder="Pré-cabeçalho" aria-label="Pré-cabeçalho" className={entrada} />
            <input value={p.remetente_nome ?? ''} onChange={(e) => mudar({ remetente_nome: e.target.value })} placeholder="Nome do remetente" aria-label="Nome do remetente" className={entrada} />
            <input type="email" value={p.remetente_email ?? ''} onChange={(e) => mudar({ remetente_email: e.target.value })} placeholder="E-mail do remetente" aria-label="E-mail do remetente" className={entrada} />
          </div>
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {blocos ? (
              <div className="space-y-2">
                <EditorBlocos blocos={blocos} aoMudar={(b) => mudar({ blocos: b, html: blocosParaHtml(b) })} />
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
        </div>
    </div>
  )
}

function Corpo({ p, mudar, ctx }: { p: Passo; mudar: (parte: Partial<Passo>) => void; ctx: Ctx }) {
  switch (p.tipo) {
    case 'email': return <Email p={p} mudar={mudar} />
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
    case 'ir_para': { const i = ctx.todos.findIndex((x) => x.id === p.destino); return i === -1 ? 'escolha o destino' : `passo ${i + 1}` }
    default: return ''
  }
}

/** Uma sequência de passos, de cima para baixo. O "Se/Senão" abre duas sequências dentro dele. */
function Sequencia({ passos, aoMudar, ctx }: { passos: Passo[]; aoMudar: (p: Passo[]) => void; ctx: Ctx }) {
  const [removendo, setRemovendo] = useState<string | null>(null)
  const trocar = (i: number, parte: Partial<Passo>) => aoMudar(passos.map((p, j) => (j === i ? { ...p, ...parte } : p)))
  const mover = (i: number, d: -1 | 1) => { const n = [...passos]; [n[i], n[i + d]] = [n[i + d], n[i]]; aoMudar(n) }
  return (
    <div className="min-w-0 space-y-2">
      {passos.map((p, i) => {
        const passaram = ctx.resumo.passos[p.id]
        const parados = ctx.resumo.parados[p.id]
        const e = ctx.resumo.emails[p.id]
        const aberto = ctx.abertos.has(p.id)
        const temCorpo = p.tipo !== 'fim'
        const numeros = [passaram ? `${fNum(passaram)} passaram` : '', parados ? `${fNum(parados)} aqui agora` : '', e?.enviados ? `${fNum(e.abertos)} abriram · ${fNum(e.clicados)} clicaram` : ''].filter(Boolean).join(' · ')
        return (
          <div key={p.id} className="min-w-0 rounded-xl border border-border bg-card">
            <div className="flex items-center gap-1 pr-1">
              <button type="button" disabled={!temCorpo} aria-expanded={temCorpo ? aberto : undefined} onClick={() => ctx.alternar(p.id)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm enabled:hover:bg-accent/50">
                {temCorpo ? <ChevronRight className={`size-4 shrink-0 text-muted-foreground transition-transform ${aberto ? 'rotate-90' : ''}`} /> : <span className="w-4" />}
                <span className="tabular shrink-0 text-muted-foreground">{ctx.todos.findIndex((x) => x.id === p.id) + 1}.</span>
                <span className="shrink-0 font-medium">{ROTULO_DO_PASSO[p.tipo]}</span>
                <span className="truncate text-muted-foreground">{resumo(p, ctx)}</span>
                {numeros ? <span className="tabular ml-auto hidden shrink-0 pl-2 text-xs text-muted-foreground sm:inline">{numeros}</span> : null}
              </button>
              {removendo === p.id ? (
                <span className="flex shrink-0 items-center gap-1 text-xs">
                  <span className="text-muted-foreground">{p.tipo === 'se' ? 'Remover com tudo dentro?' : 'Remover?'}</span>
                  <Button type="button" size="sm" variant="destructive" onClick={() => { setRemovendo(null); aoMudar(passos.filter((_, j) => j !== i)) }}>Sim</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRemovendo(null)}>Não</Button>
                </span>
              ) : (
                <span className="flex shrink-0">
                  <button type="button" className={icone} aria-label="Mover para cima" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp className="size-4" /></button>
                  <button type="button" className={icone} aria-label="Mover para baixo" disabled={i === passos.length - 1} onClick={() => mover(i, 1)}><ArrowDown className="size-4" /></button>
                  <button type="button" className={icone} aria-label="Remover passo" onClick={() => setRemovendo(p.id)}><Trash2 className="size-4" /></button>
                </span>
              )}
            </div>
            {aberto && temCorpo ? <div className="border-t border-border p-3"><Corpo p={p} mudar={(parte) => trocar(i, parte)} ctx={ctx} /></div> : null}
            {p.tipo === 'se' ? (
              <div className="grid gap-3 border-t border-border p-2 sm:p-3 lg:grid-cols-2">
                {(['sim', 'nao'] as const).map((ramo) => (
                  <div key={ramo} className="min-w-0 space-y-2 rounded-lg border border-dashed border-border p-1.5 sm:p-2">
                    <p className="rotulo">{ramo === 'sim' ? 'Sim' : 'Não'}</p>
                    <Sequencia passos={p[ramo] ?? []} aoMudar={(n) => trocar(i, { [ramo]: n })} ctx={ctx} />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )
      })}
      <select aria-label="Adicionar passo" value="" onChange={(e) => { if (e.target.value) { const novo = passoPadrao(e.target.value as Passo['tipo']); ctx.alternar(novo.id); aoMudar([...passos, novo]) } }} className={`${entrada} max-w-full text-muted-foreground`}>
        <option value="">+ Adicionar uma ação</option>
        {GRUPOS.map((g) => (
          <optgroup key={g} label={g}>{TIPOS_DE_PASSO.filter((t) => t.grupo === g).map((t) => <option key={t.tipo} value={t.tipo}>{t.rotulo}</option>)}</optgroup>
        ))}
      </select>
    </div>
  )
}

const GATILHOS: { tipo: Gatilho['tipo']; rotulo: string }[] = [
  { tipo: 'tag', rotulo: 'Tag é adicionada' },
  { tipo: 'lista', rotulo: 'Inscreve-se em uma lista' },
  { tipo: 'campo', rotulo: 'Campo é alterado' },
]

export function ConstrutorAutomacao(props: { id: number; nome: string; status: string; gatilhos: Gatilho[]; passos: Passo[]; admin: boolean; resumo: ResumoAutomacao; automacoes: Item[] } & Opcoes) {
  const router = useRouter()
  const [nome, setNome] = useState(props.nome)
  const [status, setStatus] = useState(props.status)
  const [gatilhos, setGatilhos] = useState<Gatilho[]>(props.gatilhos)
  const [passos, setPassos] = useState<Passo[]>(props.passos)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const alternar = (id: string) => setAbertos((v) => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const [sujo, setSujo] = useState(false)
  const montado = useRef(false)
  // Qualquer mudança depois de abrir a tela conta como alteração não salva.
  useEffect(() => { if (montado.current) setSujo(true); else montado.current = true }, [nome, status, gatilhos, passos])
  useAvisoDeSaida(sujo)
  const ctx: Ctx = { tags: props.tags, listas: props.listas, campos: props.campos, segmentos: props.segmentos, automacoes: props.automacoes, resumo: props.resumo, todos: achatar(passos), abertos, alternar }
  const itensDe = (t: Gatilho['tipo']) => (t === 'tag' ? props.tags : t === 'lista' ? props.listas : props.campos)

  const salvar = () => {
    setErro(null)
    setAviso(null)
    iniciar(async () => {
      const r = await salvarAutomacao(props.id, { nome, status, gatilhos, passos })
      if (!r.ok) return setErro(r.erro)
      setSujo(false)
      setAviso('Salvo.')
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input value={nome} onChange={(e) => setNome(e.target.value)} aria-label="Nome da automação" className={`${entrada} flex-1 basis-64 font-medium`} />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={entrada}>
          <option value="inativa">Inativa</option>
          <option value="ensaio">Ensaio</option>
          <option value="ativa" disabled={!props.admin && props.status !== 'ativa'}>Ativa</option>
        </select>
        <Button type="button" disabled={pendente} onClick={salvar}>{pendente ? 'Salvando…' : 'Salvar'}</Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {status === 'ensaio' ? 'Ensaio: os contatos percorrem o fluxo, mas nada sai do Hub. Cada passo só é registrado.' : status === 'ativa' ? 'Ativa: envia e-mails, chama webhooks e altera contatos de verdade.' : 'Inativa: não reage a nada.'}
      </p>
      {erro ? <p className="text-sm text-destructive" role="alert">{erro}</p> : null}
      {aviso && !sujo ? <p className="text-sm" role="status">{aviso}</p> : null}
      {sujo ? <p className="text-xs text-muted-foreground" role="status">Alterações não salvas.</p> : null}

      <section className="space-y-2 rounded-xl border border-border bg-card p-3">
        <h3 className="rotulo">A automação começa quando</h3>
        {gatilhos.map((g, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <select aria-label="Gatilho" value={g.tipo} onChange={(e) => setGatilhos((v) => v.map((x, j) => (j === i ? { ...x, tipo: e.target.value as Gatilho['tipo'], alvo: 0 } : x)))} className={entrada}>
              {GATILHOS.map((t) => <option key={t.tipo} value={t.tipo}>{t.rotulo}</option>)}
            </select>
            <div className="flex min-w-0 flex-1 basis-48"><Escolher rotulo="Qual" vazio={g.tipo === 'lista' ? 'Qualquer lista' : 'Escolha'} valor={g.alvo || undefined} itens={itensDe(g.tipo)} aoMudar={(alvo) => setGatilhos((v) => v.map((x, j) => (j === i ? { ...x, alvo: alvo ?? 0 } : x)))} /></div>
            <select aria-label="Executa" value={g.vezes} onChange={(e) => setGatilhos((v) => v.map((x, j) => (j === i ? { ...x, vezes: e.target.value as Gatilho['vezes'] } : x)))} className={entrada}>
              <option value="uma">Executa: Uma vez</option>
              <option value="varias">Executa: Várias vezes</option>
            </select>
            <button type="button" className={icone} aria-label="Remover gatilho" onClick={() => setGatilhos((v) => v.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            {g.segmento ? <span className="w-full text-xs text-muted-foreground">Este gatilho tem condições de entrada (segmento) trazidas da ActiveCampaign.</span> : null}
          </div>
        ))}
        <Button type="button" variant="ghost" size="sm" onClick={() => setGatilhos((v) => [...v, { tipo: 'tag', alvo: 0, vezes: 'uma' }])}>+ Adicionar um gatilho</Button>
      </section>

      <Sequencia passos={passos} aoMudar={setPassos} ctx={ctx} />
    </div>
  )
}
