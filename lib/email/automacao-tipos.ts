// Automações: tipos e validação. Sem dependência de servidor:
// o construtor (cliente) e as ações (servidor) usam o mesmo arquivo.

import { normalizarBlocos, blocosParaHtml, type Bloco } from '@/lib/email/blocos'
import { normalizar as normalizarCondicoes, type Definicao } from '@/lib/email/segmento-tipos'

export type Gatilho = {
  /** abriu e clicou valem para qualquer e-mail enviado pelo Hub (alvo 0). */
  tipo: 'tag' | 'lista' | 'campo' | 'abriu' | 'clicou' | 'form'
  alvo: number
  /** uma = cada contato entra uma vez só; varias = entra de novo a cada evento. */
  vezes: 'uma' | 'varias'
  /** Só entra quem também satisfaz estas condições. */
  segmento?: Definicao | null
}

export type Passo = {
  id: string
  tipo: 'email' | 'esperar' | 'se' | 'tag_add' | 'tag_rem' | 'lista_add' | 'lista_rem' | 'campo' | 'webhook' | 'iniciar' | 'encerrar_outra' | 'ir_para' | 'fim' | 'objetivo' | 'planilha'
  // email
  assunto?: string
  pre_cabecalho?: string
  remetente_nome?: string
  remetente_email?: string
  html?: string
  blocos?: Bloco[] | null
  // esperar
  modo?: 'tempo' | 'hora' | 'condicao'
  valor?: number
  unidade?: 'minutos' | 'horas' | 'dias'
  hora?: string
  /** Fim da janela (HH:MM): dentro dela o contato segue sem esperar. */
  ate?: string
  dias?: number[]
  limite_dias?: number
  // se / esperar condicao
  condicoes?: Definicao | null
  sim?: Passo[]
  nao?: Passo[]
  // tag, lista, campo, iniciar, encerrar_outra
  alvo?: number
  texto?: string
  // webhook
  url?: string
  // ir_para
  destino?: string
}

export const STATUS_AUTOMACAO: Record<string, string> = { inativa: 'Inativa', ensaio: 'Ensaio', ativa: 'Ativa' }

export const TIPOS_DE_PASSO: { tipo: Passo['tipo']; rotulo: string; grupo: string }[] = [
  { tipo: 'email', rotulo: 'Enviar um e-mail', grupo: 'Envio' },
  { tipo: 'esperar', rotulo: 'Aguarde', grupo: 'Condições e fluxo' },
  { tipo: 'se', rotulo: 'Ramificar (Se/Senão)', grupo: 'Condições e fluxo' },
  { tipo: 'objetivo', rotulo: 'Objetivo', grupo: 'Condições e fluxo' },
  { tipo: 'ir_para', rotulo: 'Vá para', grupo: 'Condições e fluxo' },
  { tipo: 'iniciar', rotulo: 'Inicie uma automação', grupo: 'Condições e fluxo' },
  { tipo: 'encerrar_outra', rotulo: 'Finalize outra automação', grupo: 'Condições e fluxo' },
  { tipo: 'fim', rotulo: 'Finalize esta automação', grupo: 'Condições e fluxo' },
  { tipo: 'tag_add', rotulo: 'Adicione uma tag', grupo: 'Contatos' },
  { tipo: 'tag_rem', rotulo: 'Remover uma tag', grupo: 'Contatos' },
  { tipo: 'lista_add', rotulo: 'Cadastrar em uma lista', grupo: 'Contatos' },
  { tipo: 'lista_rem', rotulo: 'Cancelar inscrição de uma lista', grupo: 'Contatos' },
  { tipo: 'campo', rotulo: 'Atualize um contato', grupo: 'Contatos' },
  { tipo: 'webhook', rotulo: 'Webhook', grupo: 'Integrações' },
  { tipo: 'planilha', rotulo: 'Adicionar linha no Google Sheets', grupo: 'Integrações' },
]
export const ROTULO_DO_PASSO: Record<string, string> = Object.fromEntries(TIPOS_DE_PASSO.map((t) => [t.tipo, t.rotulo]))

export const novoId = () => Math.random().toString(36).slice(2, 10)

export function passoPadrao(tipo: Passo['tipo']): Passo {
  const id = novoId()
  switch (tipo) {
    case 'email': return { id, tipo, assunto: '', pre_cabecalho: '', remetente_nome: 'Cassio Canali', remetente_email: 'contato@cassiocanali.com.br', html: '', blocos: [{ tipo: 'texto', html: 'Olá, %FIRSTNAME%!', alinhamento: 'left', tamanho: 16 }] }
    case 'esperar': return { id, tipo, modo: 'tempo', valor: 1, unidade: 'dias' }
    case 'se': return { id, tipo, condicoes: { op: 'e', grupos: [{ op: 'e', cond: [] }] }, sim: [], nao: [] }
    case 'objetivo': return { id, tipo, texto: '', condicoes: { op: 'e', grupos: [{ op: 'e', cond: [] }] } }
    default: return { id, tipo }
  }
}

/** Todos os passos da árvore, em ordem de leitura. */
export function achatar(passos: Passo[]): Passo[] {
  return passos.flatMap((p) => [p, ...achatar(p.sim ?? []), ...achatar(p.nao ?? [])])
}

/** id → passo e o id do passo seguinte (null = fim do ramo). */
export function indexar(passos: Passo[], mapa = new Map<string, { passo: Passo; prox: string | null }>()) {
  passos.forEach((p, i) => {
    mapa.set(p.id, { passo: p, prox: passos[i + 1]?.id ?? null })
    indexar(p.sim ?? [], mapa)
    indexar(p.nao ?? [], mapa)
  })
  return mapa
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const inteiro = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export function normalizarGatilhos(bruto: unknown): { gatilhos: Gatilho[] } | { erro: string } {
  if (!Array.isArray(bruto)) return { erro: 'Gatilhos inválidos.' }
  const gatilhos: Gatilho[] = []
  for (const g of bruto.slice(0, 20) as Partial<Gatilho>[]) {
    // Lista com alvo 0 = qualquer lista.
    const alvo = g?.tipo === 'abriu' || g?.tipo === 'clicou' || (g?.tipo === 'lista' && !g.alvo) ? 0 : inteiro(g?.alvo)
    if (!g || !['tag', 'lista', 'campo', 'abriu', 'clicou', 'form'].includes(g.tipo as string) || alvo == null) return { erro: 'Complete o gatilho: escolha a tag, a lista, o campo ou o formulário.' }
    let segmento: Definicao | null = null
    if (g.segmento && g.segmento.grupos?.some((x) => x.cond?.length)) {
      const r = normalizarCondicoes(g.segmento)
      if ('erro' in r) return { erro: `Gatilho: ${r.erro}` }
      segmento = r.def
    }
    gatilhos.push({ tipo: g.tipo as Gatilho['tipo'], alvo, vezes: g.vezes === 'varias' ? 'varias' : 'uma', segmento })
  }
  return { gatilhos }
}

/** Passos limpos (só chaves conhecidas) ou a primeira pendência, com o nome do passo. */
export function normalizarPassos(bruto: unknown, nivel = 0, vistos = new Set<string>()): { passos: Passo[] } | { erro: string } {
  if (!Array.isArray(bruto) || nivel > 12) return { erro: 'Fluxo inválido.' }
  const passos: Passo[] = []
  for (const p of bruto.slice(0, 300) as Passo[]) {
    const id = txt(p?.id, 20)
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || vistos.has(id)) return { erro: 'Fluxo inválido (passo sem identificação).' }
    vistos.add(id)
    const rotulo = ROTULO_DO_PASSO[p.tipo]
    if (!rotulo) return { erro: 'Passo desconhecido.' }
    const falta = (o: string) => ({ erro: `${rotulo}: ${o}` })
    switch (p.tipo) {
      case 'email': {
        const blocos = p.blocos == null ? null : normalizarBlocos(p.blocos)
        const html = blocos ? blocosParaHtml(blocos) : typeof p.html === 'string' ? p.html.slice(0, 400_000) : ''
        const remetente = txt(p.remetente_email, 254).toLowerCase()
        if (!txt(p.assunto, 300)) return falta('falta a linha de assunto.')
        if (!html.trim()) return falta('falta o conteúdo.')
        if (!EMAIL.test(remetente)) return falta('o e-mail do remetente não é válido.')
        passos.push({ id, tipo: 'email', assunto: txt(p.assunto, 300), pre_cabecalho: txt(p.pre_cabecalho, 300), remetente_nome: txt(p.remetente_nome, 120), remetente_email: remetente, html, blocos })
        break
      }
      case 'esperar': {
        if (p.modo === 'hora') {
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.hora ?? '')) return falta('informe o horário.')
          const dias = Array.isArray(p.dias) ? [...new Set(p.dias.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : []
          const ate = /^([01]\d|2[0-3]):[0-5]\d$/.test(p.ate ?? '') && (p.ate as string) > (p.hora as string) ? p.ate : undefined
          passos.push({ id, tipo: 'esperar', modo: 'hora', hora: p.hora, dias, ...(ate ? { ate } : {}) })
        } else if (p.modo === 'condicao') {
          const r = normalizarCondicoes(p.condicoes)
          if ('erro' in r) return falta(r.erro)
          passos.push({ id, tipo: 'esperar', modo: 'condicao', condicoes: r.def, limite_dias: Math.min(365, Math.max(0, Math.round(Number(p.limite_dias) || 0))) })
        } else {
          const valor = Math.round(Number(p.valor))
          if (!(valor >= 1 && valor <= 100000)) return falta('informe por quanto tempo.')
          passos.push({ id, tipo: 'esperar', modo: 'tempo', valor, unidade: p.unidade === 'minutos' || p.unidade === 'horas' ? p.unidade : 'dias' })
        }
        break
      }
      case 'se': {
        const r = normalizarCondicoes(p.condicoes)
        if ('erro' in r) return falta(r.erro)
        const sim = normalizarPassos(p.sim ?? [], nivel + 1, vistos)
        if ('erro' in sim) return sim
        const nao = normalizarPassos(p.nao ?? [], nivel + 1, vistos)
        if ('erro' in nao) return nao
        passos.push({ id, tipo: 'se', condicoes: r.def, sim: sim.passos, nao: nao.passos })
        break
      }
      case 'lista_rem': passos.push({ id, tipo: 'lista_rem', alvo: inteiro(p.alvo) ?? 0 }); break
      case 'tag_add': case 'tag_rem': case 'lista_add': case 'iniciar': case 'encerrar_outra': {
        const alvo = inteiro(p.alvo)
        if (!alvo) return falta('escolha uma opção.')
        passos.push({ id, tipo: p.tipo, alvo })
        break
      }
      case 'campo': {
        const alvo = inteiro(p.alvo)
        if (!alvo) return falta('escolha o campo.')
        passos.push({ id, tipo: 'campo', alvo, texto: txt(p.texto, 5000) })
        break
      }
      case 'objetivo': {
        const r = normalizarCondicoes(p.condicoes)
        if ('erro' in r) return falta(r.erro)
        passos.push({ id, tipo: 'objetivo', texto: txt(p.texto, 160), condicoes: r.def })
        break
      }
      case 'planilha': {
        // url = endereço (ou id) da planilha; texto = nome da aba.
        const url = txt(p.url, 500)
        if (!/\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}/.test(url) && !/^[A-Za-z0-9_-]{20,}$/.test(url)) return falta('cole o endereço da planilha do Google.')
        passos.push({ id, tipo: 'planilha', url, texto: txt(p.texto, 100) })
        break
      }
      case 'webhook': {
        const url = txt(p.url, 2000)
        if (!/^https:\/\/[^\s]+$/i.test(url)) return falta('o endereço precisa começar com https://')
        passos.push({ id, tipo: 'webhook', url })
        break
      }
      case 'ir_para': passos.push({ id, tipo: 'ir_para', destino: txt(p.destino, 20) }); break
      default: passos.push({ id, tipo: 'fim' })
    }
  }
  if (nivel === 0) {
    const ids = new Set(achatar(passos).map((p) => p.id))
    const solto = achatar(passos).find((p) => p.tipo === 'ir_para' && !ids.has(p.destino ?? ''))
    if (solto) return { erro: 'Vá para: escolha o passo de destino.' }
  }
  return { passos }
}
