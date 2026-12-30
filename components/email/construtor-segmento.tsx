'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { X } from 'lucide-react'

import { contarSegmento, salvarSegmento } from '@/app/email/actions'
import { useAvisoDeSaida } from '@/components/email/escolha'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  CAMPOS_FIXOS, CONDICOES, MODOS_ACAO, MODOS_EMAIL, MODOS_LISTA, MODOS_SEGMENTO, MODOS_TAG, OPS_CAMPO, OPS_DATA,
  condPadrao, emDias, type Cond, type Definicao,
} from '@/lib/email/segmento-tipos'

type Item = { id: number; nome: string }
type CampoItem = Item & { opcoes: string[] }
type Opcao = { valor: string; rotulo: string }

const entrada = 'h-9 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring'
const fNum = (n: number) => new Intl.NumberFormat('pt-BR').format(n)

function Sel(p: { valor: string; opcoes: Opcao[]; aoMudar: (v: string) => void; rotulo: string; vazio?: string; className?: string }) {
  return (
    <select aria-label={p.rotulo} value={p.valor} onChange={(e) => p.aoMudar(e.target.value)} className={`${entrada} ${p.className ?? ''}`}>
      {p.vazio ? <option value="">{p.vazio}</option> : null}
      {p.opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
    </select>
  )
}

/** Escolha de várias tags: busca + caixas de marcar. A lista tem centenas de tags. */
export function SeletorTags({ tags, ids, aoMudar, nome = 'tag' }: { tags: Item[]; ids: number[]; aoMudar: (ids: number[]) => void; nome?: string }) {
  const [busca, setBusca] = useState('')
  const marcadas = useMemo(() => new Set(ids), [ids])
  const termo = busca.trim().toLowerCase()
  const visiveis = useMemo(() => {
    const base = termo ? tags.filter((t) => t.nome.toLowerCase().includes(termo)) : [...tags].sort((a, b) => Number(marcadas.has(b.id)) - Number(marcadas.has(a.id)))
    return base.slice(0, 80)
  }, [tags, termo, marcadas])
  const alternar = (id: number) => aoMudar(marcadas.has(id) ? ids.filter((i) => i !== id) : [...ids, id])
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={`${entrada} flex-1 basis-40 text-left ${ids.length ? '' : 'text-muted-foreground'}`}>
          {ids.length === 0 ? `Escolher ${nome}s` : ids.length === 1 ? (tags.find((t) => t.id === ids[0])?.nome ?? `1 ${nome}`) : `${ids.length} ${nome}s`}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={`Pesquisar ${nome}`} aria-label={`Pesquisar ${nome}`} className={`${entrada} mb-2 w-full`} />
        <ul className="max-h-64 overflow-y-auto">
          {visiveis.map((t) => (
            <li key={t.id}>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-accent">
                <input type="checkbox" checked={marcadas.has(t.id)} onChange={() => alternar(t.id)} />
                <span className="truncate">{t.nome}</span>
              </label>
            </li>
          ))}
          {!visiveis.length ? <li className="px-2 py-3 text-sm text-muted-foreground">Nada encontrado.</li> : null}
        </ul>
        {ids.length ? (
          <div className="mt-2 flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
            <span>{ids.length} marcadas</span>
            <button type="button" className="hover:underline" onClick={() => aoMudar([])}>Limpar</button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

export type Opcoes = { tags: Item[]; listas: Item[]; campos: CampoItem[]; segmentos: Item[]; emails?: { id: string; nome: string }[] }

function LinhaCond(p: { c: Cond; mudar: (c: Cond) => void; remover: () => void } & Opcoes) {
  const { c, mudar } = p
  const opLista = (i: Item[]): Opcao[] => i.map((x) => ({ valor: String(x.id), rotulo: x.nome }))
  const dataOuDias = (
    <>
      <Sel rotulo="Operador" valor={c.op ?? ''} opcoes={OPS_DATA} aoMudar={(op) => mudar({ ...c, op, valor: emDias(op) === emDias(c.op) ? c.valor : '' })} />
      {emDias(c.op) ? (
        <span className="flex items-center gap-1.5 text-sm">
          <input type="number" min={1} aria-label="Dias" value={c.valor ?? ''} onChange={(e) => mudar({ ...c, valor: e.target.value })} className={`${entrada} w-20`} /> dias
        </span>
      ) : (
        <input type="date" aria-label="Data" value={c.valor ?? ''} onChange={(e) => mudar({ ...c, valor: e.target.value })} className={entrada} />
      )}
    </>
  )
  const campo = c.tipo === 'campo' ? p.campos.find((f) => String(f.id) === c.campo) : undefined
  const comOpcoes = campo?.opcoes?.length && (c.op === 'igual' || c.op === 'diferente')

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Sel rotulo="Condição" valor={c.tipo} opcoes={CONDICOES.filter((k) => k.tipo !== 'email' || p.emails?.length || c.tipo === 'email').map((k) => ({ valor: k.tipo, rotulo: k.rotulo }))} aoMudar={(t) => mudar(condPadrao(t))} className="w-full sm:w-52" />
      {c.tipo === 'tag' ? (
        <>
          <Sel rotulo="Operador" valor={c.modo ?? ''} opcoes={MODOS_TAG} aoMudar={(modo) => mudar({ ...c, modo })} />
          <SeletorTags tags={p.tags} ids={c.ids ?? []} aoMudar={(ids) => mudar({ ...c, ids })} />
        </>
      ) : c.tipo === 'lista' ? (
        <>
          <Sel rotulo="Operador" valor={c.modo ?? ''} opcoes={MODOS_LISTA} aoMudar={(modo) => mudar({ ...c, modo })} />
          <Sel rotulo="Lista" valor={c.lista ? String(c.lista) : ''} vazio="Qualquer lista" opcoes={opLista(p.listas)} aoMudar={(v) => mudar({ ...c, lista: v ? Number(v) : undefined })} className="flex-1 basis-40" />
        </>
      ) : c.tipo === 'lista_data' ? (
        <>
          <Sel rotulo="Lista" valor={c.lista ? String(c.lista) : ''} vazio="Escolha a lista" opcoes={opLista(p.listas)} aoMudar={(v) => mudar({ ...c, lista: v ? Number(v) : undefined })} className="flex-1 basis-40" />
          {dataOuDias}
        </>
      ) : c.tipo === 'criado' || c.tipo === 'atualizado' ? (
        dataOuDias
      ) : c.tipo === 'campo' ? (
        <>
          <Sel rotulo="Campo" valor={c.campo ?? ''} opcoes={[...CAMPOS_FIXOS, ...p.campos.map((f) => ({ valor: String(f.id), rotulo: f.nome }))]} aoMudar={(v) => mudar({ ...c, campo: v, valor: '' })} className="max-w-56" />
          <Sel rotulo="Operador" valor={c.op ?? ''} opcoes={OPS_CAMPO} aoMudar={(op) => mudar({ ...c, op })} />
          {c.op === 'vazio' || c.op === 'preenchido' ? null : comOpcoes ? (
            <Sel rotulo="Valor" valor={c.valor ?? ''} vazio="Selecione" opcoes={campo!.opcoes.map((o) => ({ valor: o, rotulo: o }))} aoMudar={(valor) => mudar({ ...c, valor })} className="flex-1 basis-40" />
          ) : (
            <input aria-label="Valor" value={c.valor ?? ''} onChange={(e) => mudar({ ...c, valor: e.target.value })} placeholder="Valor" className={`${entrada} flex-1 basis-40`} />
          )}
        </>
      ) : c.tipo === 'abriu' || c.tipo === 'clicou' ? (
        <>
          <Sel rotulo="Operador" valor={c.modo ?? ''} opcoes={MODOS_ACAO} aoMudar={(modo) => mudar({ ...c, modo })} />
          {c.modo === 'nos_ultimos' || c.modo === 'nao_nos_ultimos' ? (
            <span className="flex items-center gap-1.5 text-sm">
              <input type="number" min={1} aria-label="Dias" value={c.dias ?? ''} onChange={(e) => mudar({ ...c, dias: e.target.value ? Number(e.target.value) : undefined })} className={`${entrada} w-20`} /> dias
            </span>
          ) : null}
        </>
      ) : c.tipo === 'email' ? (
        <>
          <Sel rotulo="Operador" valor={c.modo ?? 'abriu'} opcoes={MODOS_EMAIL} aoMudar={(modo) => mudar({ ...c, modo })} />
          <Sel rotulo="E-mail" valor={c.origem ?? ''} vazio="Escolha o e-mail" opcoes={[...(p.emails ?? []).map((e) => ({ valor: e.id, rotulo: e.nome })), ...(c.origem && !(p.emails ?? []).some((e) => e.id === c.origem) ? [{ valor: c.origem, rotulo: 'E-mail de outra automação' }] : [])]} aoMudar={(origem) => mudar({ ...c, origem })} className="flex-1 basis-40" />
        </>
      ) : c.tipo === 'dia_semana' ? (
        <>
          <Sel rotulo="Operador" valor={c.modo ?? 'e'} opcoes={[{ valor: 'e', rotulo: 'É' }, { valor: 'nao_e', rotulo: 'Não é' }]} aoMudar={(modo) => mudar({ ...c, modo })} />
          <span className="flex flex-wrap gap-1">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d, i) => {
              const on = (c.semana ?? []).includes(i)
              return <button key={d} type="button" aria-pressed={on} onClick={() => mudar({ ...c, semana: on ? (c.semana ?? []).filter((x) => x !== i) : [...(c.semana ?? []), i] })} className={`h-8 rounded-md border px-2 text-xs ${on ? 'border-foreground/50 bg-accent font-medium' : 'border-input text-muted-foreground'}`}>{d}</button>
            })}
          </span>
        </>
      ) : (
        <>
          <Sel rotulo="Operador" valor={c.modo ?? ''} opcoes={MODOS_SEGMENTO} aoMudar={(modo) => mudar({ ...c, modo })} />
          <Sel rotulo="Segmento" valor={c.id ? String(c.id) : ''} vazio="Escolha o segmento" opcoes={opLista(p.segmentos)} aoMudar={(v) => mudar({ ...c, id: v ? Number(v) : undefined })} className="flex-1 basis-40" />
        </>
      )}
      <button type="button" onClick={p.remover} aria-label="Remover condição" className="ml-auto flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
        <X className="size-4" />
      </button>
    </div>
  )
}

/** Entre as linhas: E | OU, com as duas opções à vista. Vale para o grupo inteiro. */
function Conector({ op, trocar }: { op: 'e' | 'ou'; trocar: () => void }) {
  const base = 'min-h-8 px-3 text-xs font-semibold tracking-wider first:rounded-l-full last:rounded-r-full'
  return (
    <span className="inline-flex rounded-full border border-border" role="group" aria-label="Como combinar as condições">
      {(['e', 'ou'] as const).map((o) => (
        <button key={o} type="button" aria-pressed={op === o} onClick={() => { if (op !== o) trocar() }} className={`${base} ${op === o ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
          {o === 'e' ? 'E' : 'OU'}
        </button>
      ))}
    </span>
  )
}


/** As condições em si (grupos, E | OU), sem nome nem botões: usado nos segmentos e nas automações. */
export function EditorCondicoes({ def, aoMudar, tags, listas, campos, segmentos, emails }: { def: Definicao; aoMudar: (d: Definicao) => void } & Opcoes) {
  const mudarGrupo = (gi: number, f: (c: Cond[]) => Cond[]) => aoMudar({ ...def, grupos: def.grupos.map((g, i) => (i === gi ? { ...g, cond: f(g.cond) } : g)) })
  const trocarOp = (gi: number) => aoMudar({ ...def, grupos: def.grupos.map((g, i) => (i === gi ? { ...g, op: g.op === 'ou' ? 'e' : 'ou' } : g)) })
  return (
    <div className="space-y-3">
      {def.grupos.map((g, gi) => (
        <div key={gi} className="space-y-3">
          {gi > 0 ? <div className="flex justify-center"><Conector op={def.op} trocar={() => aoMudar({ ...def, op: def.op === 'ou' ? 'e' : 'ou' })} /></div> : null}
          <div className="space-y-2 rounded-xl border border-border bg-card p-3">
            {g.cond.map((c, ci) => (
              <div key={ci} className="space-y-2">
                {ci > 0 ? <Conector op={g.op} trocar={() => trocarOp(gi)} /> : null}
                <LinhaCond c={c} tags={tags} listas={listas} campos={campos} segmentos={segmentos} emails={emails}
                  mudar={(n) => mudarGrupo(gi, (cs) => cs.map((x, i) => (i === ci ? n : x)))}
                  remover={() => mudarGrupo(gi, (cs) => cs.filter((_, i) => i !== ci))} />
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => mudarGrupo(gi, (cs) => [...cs, condPadrao('tag')])}>+ Adicionar outra condição</Button>
              {def.grupos.length > 1 ? (
                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => aoMudar({ ...def, grupos: def.grupos.filter((_, i) => i !== gi) })}>Remover grupo</Button>
              ) : null}
            </div>
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => aoMudar({ ...def, grupos: [...def.grupos, { op: 'e', cond: [condPadrao('tag')] }] })}>
        + Adicionar grupo de condições
      </Button>
    </div>
  )
}

export function ConstrutorSegmento(props: { id: number | null; nome: string; definicao: Definicao } & Opcoes) {
  const router = useRouter()
  const [nome, setNome] = useState(props.nome)
  const [def, setDefBruto] = useState<Definicao>(props.definicao)
  const [sujo, setSujo] = useState(false)
  useAvisoDeSaida(sujo)
  const setDef = (d: Definicao) => { setDefBruto(d); setSujo(true) }
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pendente, iniciar] = useTransition()

  const rodar = (salvar: boolean) => {
    setErro(null)
    setAviso(null)
    iniciar(async () => {
      const r = salvar ? await salvarSegmento(props.id, nome, def) : await contarSegmento(def)
      if (!r.ok) return setErro(r.erro)
      setAviso(`${fNum(r.n ?? 0)} contatos correspondem${salvar ? '. Segmento salvo.' : '.'}`)
      if (!salvar) return
      setSujo(false)
      if (props.id == null && r.id != null) router.push(`/email/segmentos/${r.id}`)
      else router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <input value={nome} onChange={(e) => { setNome(e.target.value); setSujo(true) }} placeholder="Nome do segmento" aria-label="Nome do segmento" className={`${entrada} w-full max-w-md font-medium`} />

      <EditorCondicoes def={def} aoMudar={setDef} tags={props.tags} listas={props.listas} campos={props.campos} segmentos={props.segmentos} emails={props.emails} />

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button type="button" disabled={pendente} onClick={() => rodar(true)}>{pendente ? 'Calculando…' : 'Salvar'}</Button>
        <Button type="button" variant="outline" disabled={pendente} onClick={() => rodar(false)}>Atualizar contagem</Button>
        {erro ? <span className="text-sm text-destructive" role="alert">{erro}</span> : null}
        {aviso ? <span className="text-sm tabular" role="status">{aviso}</span> : null}
      </div>
    </div>
  )
}
