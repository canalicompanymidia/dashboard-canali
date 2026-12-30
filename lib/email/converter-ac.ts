import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import type { Gatilho, Passo } from '@/lib/email/automacao-tipos'
import { imagensHospedadas, lerMapaDeImagens, trocarImagens } from '@/lib/email/imagens-ac'
import type { Cond, Definicao } from '@/lib/email/segmento-tipos'

/**
 * Converte as automações copiadas da ActiveCampaign (em_ac_bruto) para o
 * formato do Hub. Todas chegam INATIVAS. O que não tem equivalente vira
 * uma pendência escrita na observação da automação, nunca um chute.
 * Automação que já foi ligada no Hub (ensaio ou ativa) não é sobrescrita.
 */

type Bloco = { id: string; type: string; parent: string; ordernum: string; deleted?: string; params?: Record<string, unknown> | unknown[] }
type GatilhoAc = { type: string; relid?: string; segmentid?: string; multientry?: string; params?: Record<string, unknown> | unknown[] }
type CondAc = { id: string; object_type: string; fields: { name: string; operator: string; value?: string }[] }
type SegAc = { segment_conditions?: CondAc[]; segment_condition_groups?: { operator: string; values: { id: string; type: string }[] }[]; segment_condition_group_operator?: string }
type Mapas = {
  tagPorAc: Map<string, number>; tagPorNome: Map<string, number>; listaPorAc: Map<string, number>; campoPorAc: Map<string, number>
  autoPorAc: Map<string, number>; segmentos: Map<string, SegAc>
  /** Mensagem ou campanha da ActiveCampaign → passo de e-mail no Hub ("b<id do bloco>"). */
  passoPorMensagem: Map<string, string>; passoPorCampanha: Map<string, string>
  /** Imagem hospedada na ActiveCampaign → cópia no Hub. */
  imagens: Map<string, string>
  formPorAc: Map<string, number>
}

const obj = (p: unknown): Record<string, unknown> => (p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {})
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : String(v).split(','))
const hh = (h: number, m = '00') => `${String(Math.min(23, Math.max(0, h))).padStart(2, '0')}:${m}`
const NOMES_COND: Record<string, string> = { click: 'clicou em um e-mail específico', link_clicked: 'clicou em um link de campanha', replied: 'respondeu a uma campanha', form_submit: 'enviou um formulário', subscriber: 'dado do contato não suportado' }

/** Uma condição da ActiveCampaign → condição do Hub, ou o motivo de não converter. */
function umaCond(k: CondAc, m: Mapas): Cond | string {
  const f = Object.fromEntries(k.fields.map((x) => [x.name, x]))
  if (k.object_type === 'tag' && f.tagid) {
    const ids = lista(f.tagid.value).map((t) => m.tagPorAc.get(t)).filter((x): x is number => x != null)
    if (!ids.length) return 'tag que não existe mais'
    return { tipo: 'tag', modo: f.tagid.operator === 'none' || f.tagid.operator === '!=' ? 'nao_tem' : 'tem_alguma', ids }
  }
  if (k.object_type === 'field' && f.fieldid && f.val) {
    const campo = m.campoPorAc.get(String(f.fieldid.value))
    if (!campo) return 'campo que não existe mais'
    const op = ({ '=': 'igual', '!=': 'diferente', contains: 'contem', 'not contains': 'nao_contem', empty: 'vazio', 'not empty': 'preenchido' } as Record<string, string>)[f.val.operator]
    if (!op) return `operador de campo "${f.val.operator}"`
    return op === 'vazio' || op === 'preenchido' ? { tipo: 'campo', campo: String(campo), op } : { tipo: 'campo', campo: String(campo), op, valor: f.val.value ?? '' }
  }
  // "Hoje é tal dia da semana" (na ActiveCampaign 1 = domingo; no Hub 0 = domingo).
  if (k.object_type === 'subscriber' && f.geo_tz_dayofweek && k.fields.every((x) => ['geo_tz_dayofweek', 'timezone'].includes(x.name)) && ['=', '!=', 'is in any', 'none'].includes(f.geo_tz_dayofweek.operator)) {
    const semana = lista(f.geo_tz_dayofweek.value).map((d) => Number(d) - 1).filter((d) => d >= 0 && d <= 6)
    if (semana.length) return { tipo: 'dia_semana', modo: ['!=', 'none'].includes(f.geo_tz_dayofweek.operator) ? 'nao_e' : 'e', semana }
  }
  // "Clicou no e-mail X": X é um e-mail de automação, que no Hub é um passo.
  if (k.object_type === 'click' && f.messageId && ['=', '!='].includes(f.messageId.operator) && !f.linkId) {
    const passo = m.passoPorMensagem.get(String(f.messageId.value))
    if (passo) return { tipo: 'email', modo: f.messageId.operator === '=' ? 'clicou' : 'nao_clicou', origem: `p:${passo}` }
    return 'clicou em um e-mail que não é de automação'
  }
  if (k.object_type === 'link_clicked' && f.campaignid && ['=', '!='].includes(f.campaignid.operator)) {
    const passo = m.passoPorCampanha.get(String(f.campaignid.value))
    if (passo) return { tipo: 'email', modo: f.campaignid.operator === '=' ? 'clicou' : 'nao_clicou', origem: `p:${passo}` }
    return 'clicou em uma campanha que não é de automação'
  }
  return NOMES_COND[k.object_type] ?? `condição "${k.object_type}"`
}

function condicoes(segId: unknown, m: Mapas, pend: string[], onde: string): Definicao {
  const vazio: Definicao = { op: 'e', grupos: [{ op: 'e', cond: [] }] }
  const s = m.segmentos.get(String(segId))
  if (!s?.segment_conditions) { pend.push(`${onde}: as condições não foram encontradas.`); return vazio }
  const porId = new Map(s.segment_conditions.map((k) => [k.id, k]))
  const grupos = (s.segment_condition_groups ?? []).map((g) => {
    const cond: Cond[] = []
    for (const v of g.values) {
      const k = v.type === 'condition' ? porId.get(v.id) : undefined
      const r = k ? umaCond(k, m) : 'grupo dentro de grupo'
      if (typeof r === 'string') pend.push(`${onde}: condição não convertida (${r}).`)
      else cond.push(r)
    }
    return { op: g.operator === 'or' ? ('ou' as const) : ('e' as const), cond }
  }).filter((g) => g.cond.length)
  return grupos.length ? { op: s.segment_condition_group_operator === 'OR' ? 'ou' : 'e', grupos } : vazio
}

/** "Aguarde até" só com hora e dia da semana → janela de horário. Senão, null. */
function janela(segId: unknown, m: Mapas): Partial<Passo> | null {
  const s = m.segmentos.get(String(segId))
  const campos = (s?.segment_conditions ?? []).flatMap((k) => (k.object_type === 'subscriber' ? k.fields : [{ name: '?', operator: '', value: '' }]))
  if (!campos.length || campos.some((f) => !['geo_tz_hour', 'geo_tz_dayofweek', 'timezone'].includes(f.name))) return null
  if ((s?.segment_condition_groups ?? []).some((g) => g.operator === 'or' && g.values.length > 1)) return null
  let de = 0, ate = 23
  let dias: number[] = []
  for (const f of campos) {
    const n = Number(f.value)
    if (f.name === 'geo_tz_hour') {
      if (f.operator === '=') { de = n; ate = n }
      else if (f.operator === '>') de = n + 1
      else if (f.operator === '>=') de = n
      else if (f.operator === '<') ate = n - 1
      else if (f.operator === '<=') ate = n
      else return null
    } else if (f.name === 'geo_tz_dayofweek') {
      // Na ActiveCampaign 1 = domingo; no Hub 0 = domingo.
      if (f.operator === '=' || f.operator === 'is in any') dias = lista(f.value).map((d) => Number(d) - 1).filter((d) => d >= 0 && d <= 6)
      else return null
    }
  }
  if (de > ate) return null
  return { modo: 'hora', hora: hh(de), ate: hh(ate, '59'), dias }
}

function converterUma(blocosAc: Bloco[], gatilhosAc: GatilhoAc[], m: Mapas, mensagens: Map<string, Record<string, string>>): { gatilhos: Gatilho[]; passos: Passo[]; pend: string[] } {
  const pend: string[] = []
  const vivos = blocosAc.filter((b) => (b.deleted ?? '0') === '0')
  const porId = new Map(vivos.map((b) => [b.id, b]))
  const filhos = (pai: string) => vivos.filter((b) => b.parent === pai).sort((a, b) => Number(a.ordernum) - Number(b.ordernum) || Number(a.id) - Number(b.id))
  const convertidos = new Set<string>()

  const seq = (pai: string, nivel: number): Passo[] => {
    if (nivel > 12) return []
    const saida: Passo[] = []
    for (const b of filhos(pai)) {
      const p = obj(b.params)
      const id = `b${b.id}`
      const varios = (itens: Passo[]) => itens.forEach((x, i) => { saida.push({ ...x, id: i ? `${id}x${i}` : id }); convertidos.add(b.id) })
      switch (b.type) {
        case 'else': case 'start': break
        case 'if': {
          const senao = p.if0 ? porId.get(String(p.if0)) : undefined
          saida.push({ id, tipo: 'se', condicoes: condicoes(p.segmentid, m, pend, 'Se/Senão'), sim: seq(b.id, nivel + 1), nao: senao ? seq(senao.id, nivel + 1) : [] })
          convertidos.add(b.id)
          break
        }
        case 'wait': {
          if (p.waittype === 'for') {
            const n = Math.max(1, Number(p.waittime) || 1)
            const u = String(p.waitdurt)
            varios([{ id, tipo: 'esperar', modo: 'tempo', ...(u === 'minute' ? { valor: n, unidade: 'minutos' } : u === 'hour' ? { valor: n, unidade: 'horas' } : { valor: u === 'week' ? n * 7 : u === 'month' ? n * 30 : n, unidade: 'dias' }) } as Passo])
          } else {
            const j = janela(p.segmentid, m)
            if (j) varios([{ id, tipo: 'esperar', ...j } as Passo])
            else {
              const limite = p.timelimit === 'nolimit' || !p.uptotime ? 0 : Math.max(1, Math.round(Number(p.uptotime) * (p.uptodurt === 'hour' ? 1 / 24 : p.uptodurt === 'week' ? 7 : 1)))
              varios([{ id, tipo: 'esperar', modo: 'condicao', condicoes: condicoes(p.segmentid, m, pend, p.waittype === 'untilSpecificDay' ? 'Aguarde até uma data' : 'Aguarde até'), limite_dias: limite }])
            }
          }
          break
        }
        case 'send': {
          const msg = mensagens.get(String(p.campaignid))
          if (!msg?.html) pend.push(`E-mail "${String(p.emailname ?? msg?.subject ?? p.campaignid)}": o conteúdo não veio da ActiveCampaign.`)
          const html = trocarImagens(msg?.html ?? '', m.imagens)
          if (imagensHospedadas(html).length) pend.push(`E-mail "${msg?.subject ?? ''}": tem imagem que não pôde ser copiada da ActiveCampaign; troque a imagem.`)
          // Remetente com etiqueta da conta (%ACCT_OWNER_EMAIL%) vira o remetente padrão.
          const de = (msg?.fromemail ?? '').toLowerCase()
          varios([{ id, tipo: 'email', assunto: msg?.subject ?? String(p.emailname ?? ''), pre_cabecalho: msg?.preheader_text ?? '', remetente_nome: (msg?.fromname ?? '').includes('%') || !msg?.fromname ? 'Cassio Canali' : msg.fromname, remetente_email: /^[^\s@%|]+@[^\s@%|]+\.[^\s@%|]+$/.test(de) ? de : 'contato@cassiocanali.com.br', html, blocos: null }])
          break
        }
        case 'addtag': case 'removetag': {
          const ids = [...lista(p.tagIds).map((t) => m.tagPorAc.get(t)), ...(p.tagname ? [m.tagPorNome.get(String(p.tagname).trim().toLowerCase())] : [])].filter((x): x is number => x != null)
          if (!ids.length) pend.push(`${b.type === 'addtag' ? 'Adicionar' : 'Remover'} tag "${String(p.tagname ?? lista(p.tagIds).join(','))}": a tag não existe no Hub.`)
          varios(ids.map((alvo) => ({ id, tipo: b.type === 'addtag' ? 'tag_add' : 'tag_rem', alvo })))
          break
        }
        case 'sub': case 'unsub': {
          const itens: Passo[] = []
          for (const l of lista(p.listid)) {
            if (l === '-1' && b.type === 'unsub') itens.push({ id, tipo: 'lista_rem', alvo: 0 })
            else if (m.listaPorAc.get(l)) itens.push({ id, tipo: b.type === 'sub' ? 'lista_add' : 'lista_rem', alvo: m.listaPorAc.get(l) })
            else pend.push(`${b.type === 'sub' ? 'Cadastrar em' : 'Cancelar inscrição de'} lista ${l}: a lista não existe no Hub.`)
          }
          varios(itens)
          break
        }
        case 'update': {
          const campo = m.campoPorAc.get(String(p.updatefield))
          if (campo) varios([{ id, tipo: 'campo', alvo: campo, texto: p.updatedate === 'current' ? '%HOJE%' : String(p.updatevalue ?? '') }])
          else pend.push(`Atualizar contato: o campo ${String(p.updatefield)} não existe no Hub (pode ser um campo padrão).`)
          break
        }
        case 'post': {
          const url = String(p.url ?? '')
          if (/^https:\/\//i.test(url)) varios([{ id, tipo: 'webhook', url }])
          else pend.push(`Webhook "${url}": o Hub só chama endereços https.`)
          break
        }
        case 'enter': case 'exit': {
          const itens: Passo[] = []
          for (const sId of lista(p.seriesid)) {
            if (m.autoPorAc.get(sId)) itens.push({ id, tipo: b.type === 'enter' ? 'iniciar' : 'encerrar_outra', alvo: m.autoPorAc.get(sId) })
            else pend.push(`${b.type === 'enter' ? 'Iniciar' : 'Finalizar'} automação ${sId}: ela não existe mais na ActiveCampaign.`)
          }
          varios(itens)
          break
        }
        case 'goto': varios([{ id, tipo: 'ir_para', destino: `b${String(p.goto)}` }]); break
        case 'goal': varios([{ id, tipo: 'objetivo', texto: String(p.name ?? '').slice(0, 160), condicoes: condicoes(p.segmentid, m, pend, `Objetivo "${String(p.name ?? '')}"`) }]); break
        case 'layer': pend.push(`Ação "${String(p.title ?? '')}": adicione no lugar a ação "Adicionar linha no Google Sheets" com o endereço da planilha.`); break
        default: pend.push(`Bloco "${b.type}" não tem equivalente no Hub e foi deixado de fora.`)
      }
    }
    return saida
  }

  const raiz = vivos.find((b) => b.type === 'start')
  const passos = seq(raiz ? raiz.id : '0', 0)
  // "Vá para" que aponta para um bloco deixado de fora perde o destino.
  const ids = new Set<string>()
  const juntar = (ps: Passo[]) => ps.forEach((x) => { ids.add(x.id); juntar(x.sim ?? []); juntar(x.nao ?? []) })
  juntar(passos)
  const conferir = (ps: Passo[]) => ps.forEach((x) => {
    if (x.tipo === 'ir_para' && !ids.has(x.destino ?? '')) { pend.push('Vá para: o passo de destino não foi convertido; escolha o destino de novo.'); x.destino = '' }
    conferir(x.sim ?? []); conferir(x.nao ?? [])
  })
  conferir(passos)
  const orfaos = vivos.filter((b) => !['start', 'else'].includes(b.type) && !convertidos.has(b.id) && !['layer', 'split', 'splitgroup'].includes(b.type)).length
  if (orfaos && !pend.length) pend.push(`${orfaos} bloco(s) não entraram no fluxo convertido.`)

  const gatilhos: Gatilho[] = []
  const NOMES: Record<string, string> = { submit: 'envio de formulário', click: 'clique em link', read: 'abertura de e-mail', layer: 'integração (Google Sheets)', none: 'início manual' }
  for (const g of gatilhosAc) {
    const p = obj(g.params)
    const vezes = g.multientry === '1' || p.multi === '1' ? 'varias' : 'uma'
    const segmento = g.segmentid && g.segmentid !== '0' ? condicoes(g.segmentid, m, pend, 'Condição de entrada do gatilho') : null
    const comSeg = segmento?.grupos.some((x) => x.cond.length) ? segmento : null
    if (g.type === 'tagadd') {
      const alvo = m.tagPorNome.get(String(p.tag ?? '').trim().toLowerCase())
      if (alvo) gatilhos.push({ tipo: 'tag', alvo, vezes, segmento: comSeg })
      else pend.push(`Gatilho "Tag é adicionada" (${String(p.tag)}): a tag não existe no Hub.`)
    } else if (g.type === 'subscribe') {
      const ac = String(g.relid ?? p.listid ?? '0')
      const alvo = ac === '0' ? 0 : m.listaPorAc.get(ac)
      if (alvo != null) gatilhos.push({ tipo: 'lista', alvo, vezes, segmento: comSeg })
      else pend.push(`Gatilho "Inscreve-se em uma lista" (${ac}): a lista não existe no Hub.`)
    } else if (g.type === 'field') {
      const alvo = m.campoPorAc.get(String(p.field))
      if (alvo) gatilhos.push({ tipo: 'campo', alvo, vezes, segmento: comSeg })
      else pend.push('Gatilho "Campo é alterado": o campo não existe no Hub.')
    } else if (g.type === 'submit') {
      const alvo = m.formPorAc.get(String(g.relid ?? ''))
      if (alvo) gatilhos.push({ tipo: 'form', alvo, vezes, segmento: comSeg })
      else pend.push('Gatilho por envio de formulário: esse formulário não foi trazido para o Hub.')
    } else if (g.type === 'read' || g.type === 'click') {
      gatilhos.push({ tipo: g.type === 'read' ? 'abriu' : 'clicou', alvo: 0, vezes, segmento: comSeg })
    } else if (g.type === 'layer') {
      // Integração com Google Sheets: na prática o contato entra por uma tag que a planilha aplica.
      const tag = String(obj(p.resource).tagname ?? '')
      const alvo = m.tagPorNome.get(tag.trim().toLowerCase())
      if (alvo) { gatilhos.push({ tipo: 'tag', alvo, vezes, segmento: comSeg }); pend.push(`Gatilho do Google Sheets: virou "Tag é adicionada" (${tag}). Crie a planilha em Integrações aplicando essa tag.`) }
      else pend.push(`Gatilho do Google Sheets (${tag || 'sem tag'}): a tag não existe no Hub.`)
    } else if (g.type !== 'none') pend.push(`Gatilho por ${NOMES[g.type] ?? g.type}: não existe no Hub.`)
  }
  return { gatilhos, passos, pend: [...new Set(pend)] }
}

export type EstadoConversao = { versao: number; cursor: number; convertidas: number; com_pendencia: number; puladas: number; erro: string | null; terminou_em: string | null }
/** Aumente para o cron refazer a conversão do zero. */
export const VERSAO_DO_CONVERSOR = 5

export async function converterAutomacoes(db: SupabaseClient, prazoMs: number): Promise<EstadoConversao | null> {
  const inicio = Date.now()
  const { data: captura } = await db.from('em_sync').select('valor').eq('chave', 'ac_automacoes').maybeSingle()
  if ((captura?.valor as { fase?: string } | null)?.fase !== 'pronto') return null
  const { data: salvo } = await db.from('em_sync').select('valor').eq('chave', 'ac_conversao').maybeSingle()
  let e = (salvo?.valor as EstadoConversao | null) ?? null
  if (!e || e.versao !== VERSAO_DO_CONVERSOR) e = { versao: VERSAO_DO_CONVERSOR, cursor: 0, convertidas: 0, com_pendencia: 0, puladas: 0, erro: null, terminou_em: null }
  if (e.terminou_em) return e
  const gravar = () => db.from('em_sync').upsert({ chave: 'ac_conversao', valor: e, atualizado_em: new Date().toISOString() })

  try {
    e.erro = null
    const todos = async <T>(tabela: string, colunas: string): Promise<T[]> => {
      const saida: T[] = []
      for (let de = 0; ; de += 1000) {
        const { data, error } = await db.from(tabela).select(colunas).order('id').range(de, de + 999)
        if (error) throw new Error(`${tabela}: ${error.message}`)
        saida.push(...((data ?? []) as T[]))
        if ((data ?? []).length < 1000) return saida
      }
    }
    const [tags, listas, campos] = await Promise.all([
      todos<{ id: number; nome: string; ac_id: number | null }>('em_tags', 'id,nome,ac_id'),
      todos<{ id: number; ac_id: number | null }>('em_listas', 'id,ac_id'),
      todos<{ id: number; ac_id: number | null }>('em_campos', 'id,ac_id'),
    ])
    const { data: brutas } = await db.from('em_ac_bruto').select('ac_id,dados').eq('tipo', 'automacao')
    const automacoes = ((brutas ?? []) as { ac_id: string; dados: { name?: string; status?: string } }[]).sort((a, b) => Number(a.ac_id) - Number(b.ac_id))

    // 1ª passada: toda automação precisa existir no Hub para "Iniciar/Finalizar automação" apontar para ela.
    const { data: existentes } = await db.from('em_automacoes').select('id,ac_id,status').not('ac_id', 'is', null)
    const noHub = new Map(((existentes ?? []) as { id: number; ac_id: number; status: string }[]).map((x) => [String(x.ac_id), x]))
    const novas = automacoes.filter((a) => !noHub.has(a.ac_id)).map((a) => ({ nome: (a.dados.name ?? `Automação ${a.ac_id}`).slice(0, 160), ac_id: Number(a.ac_id) }))
    if (novas.length) {
      const { data, error } = await db.from('em_automacoes').insert(novas).select('id,ac_id,status')
      if (error) throw new Error('criar automações: ' + error.message)
      for (const x of (data ?? []) as { id: number; ac_id: number; status: string }[]) noHub.set(String(x.ac_id), x)
    }

    // Campanha e mensagem de cada e-mail de automação → o passo que o envia.
    const passoPorCampanha = new Map<string, string>()
    const { data: todosBlocos } = await db.from('em_ac_bruto').select('dados').eq('tipo', 'blocos')
    for (const l of todosBlocos ?? []) for (const b of ((l.dados as { automationBlocks?: Bloco[] }).automationBlocks ?? [])) {
      if (b.type === 'send' && (b.deleted ?? '0') === '0' && obj(b.params).campaignid) passoPorCampanha.set(String(obj(b.params).campaignid), `b${b.id}`)
    }
    const passoPorMensagem = new Map<string, string>()
    const { data: vinculos } = await db.from('em_ac_bruto').select('ac_id,vinculo:dados->vinculo').eq('tipo', 'campanha').limit(5000)
    for (const v of (vinculos ?? []) as unknown as { ac_id: string; vinculo: { campaignMessages?: { messageid?: string; message?: string }[] } | null }[]) {
      const passo = passoPorCampanha.get(v.ac_id)
      if (passo) for (const cm of v.vinculo?.campaignMessages ?? []) { const mid = cm.messageid ?? cm.message; if (mid) passoPorMensagem.set(String(mid), passo) }
    }

    const { data: segs } = await db.from('em_ac_bruto').select('ac_id,dados').eq('tipo', 'segmento').limit(5000)
    const m: Mapas = {
      tagPorAc: new Map(tags.filter((t) => t.ac_id != null).map((t) => [String(t.ac_id), t.id])),
      tagPorNome: new Map(tags.map((t) => [t.nome.trim().toLowerCase(), t.id])),
      listaPorAc: new Map(listas.filter((l) => l.ac_id != null).map((l) => [String(l.ac_id), l.id])),
      campoPorAc: new Map(campos.filter((c) => c.ac_id != null).map((c) => [String(c.ac_id), c.id])),
      autoPorAc: new Map([...noHub].map(([ac, x]) => [ac, x.id])),
      passoPorMensagem, passoPorCampanha, imagens: await lerMapaDeImagens(db),
      formPorAc: new Map((((await db.from('em_formularios').select('id,ac_id').not('ac_id', 'is', null)).data ?? []) as { id: number; ac_id: number }[]).map((f) => [String(f.ac_id), f.id])),
      segmentos: new Map(((segs ?? []) as { ac_id: string; dados: { v2?: { data?: { attributes?: SegAc }[] } } }[]).map((s) => [s.ac_id, s.dados.v2?.data?.[0]?.attributes ?? {}])),
    }

    for (const a of automacoes) {
      if (Number(a.ac_id) <= e.cursor) continue
      if (Date.now() - inicio > prazoMs) { await gravar(); return e }
      const destino = noHub.get(a.ac_id)!
      if (destino.status !== 'inativa') { e = { ...e, cursor: Number(a.ac_id), puladas: e.puladas + 1 }; continue }
      const { data: partes } = await db.from('em_ac_bruto').select('tipo,dados').eq('ac_id', a.ac_id).in('tipo', ['blocos', 'gatilhos'])
      const blocos = ((partes ?? []).find((x) => x.tipo === 'blocos')?.dados as { automationBlocks?: Bloco[] } | undefined)?.automationBlocks ?? []
      const gatilhosAc = ((partes ?? []).find((x) => x.tipo === 'gatilhos')?.dados as { automationTriggers?: GatilhoAc[] } | undefined)?.automationTriggers ?? []
      // Só as mensagens que esta automação usa: o HTML dos e-mails é pesado.
      const idsDeCampanha = [...new Set(blocos.filter((b) => b.type === 'send').map((b) => String(obj(b.params).campaignid ?? '')).filter(Boolean))]
      const mensagens = new Map<string, Record<string, string>>()
      if (idsDeCampanha.length) {
        const { data: camps } = await db.from('em_ac_bruto').select('ac_id,dados').eq('tipo', 'campanha').in('ac_id', idsDeCampanha)
        for (const c of (camps ?? []) as { ac_id: string; dados: { mensagens?: { message?: Record<string, string> }[] } }[]) {
          const msg = c.dados.mensagens?.find((x) => x.message)?.message
          if (msg) mensagens.set(c.ac_id, msg)
        }
      }
      const r = converterUma(blocos, gatilhosAc, m, mensagens)
      const la = a.dados.status === '1' ? 'ativa' : 'inativa'
      const observacao = [`Trazida da ActiveCampaign (automação ${a.ac_id}). Lá estava ${la}.`, ...(r.pend.length ? ['Pendências para resolver antes de ligar:', ...r.pend.slice(0, 40).map((x) => `- ${x}`)] : ['Sem pendências de conversão. Rode em Ensaio antes de ativar.'])].join('\n')
      const { error } = await db.from('em_automacoes').update({ nome: (a.dados.name ?? `Automação ${a.ac_id}`).slice(0, 160), gatilhos: r.gatilhos, passos: r.passos, observacao, atualizado_em: new Date().toISOString() }).eq('id', destino.id).eq('status', 'inativa')
      if (error) throw new Error(`automação ${a.ac_id}: ${error.message}`)
      e = { ...e, cursor: Number(a.ac_id), convertidas: e.convertidas + 1, com_pendencia: e.com_pendencia + (r.pend.length ? 1 : 0) }
    }
    e.terminou_em = new Date().toISOString()
  } catch (err) {
    e.erro = err instanceof Error ? err.message.slice(0, 500) : 'erro desconhecido'
  }
  await gravar()
  return e
}
