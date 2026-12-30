// Tipos e validação dos segmentos. Sem dependência de servidor: o
// construtor (cliente) e as ações (servidor) usam o mesmo arquivo.

export type Cond = {
  tipo: string
  modo?: string
  op?: string
  valor?: string
  ids?: number[]
  lista?: number
  campo?: string
  dias?: number
  /** Dias da semana (0 = domingo), para a condição 'dia_semana'. */
  semana?: number[]
  /** E-mail da condição 'email': "p:<passo>" (automação) ou "c:<id da campanha>". */
  origem?: string
  id?: number
}
export type Grupo = { op: 'e' | 'ou'; cond: Cond[] }
export type Definicao = { op: 'e' | 'ou'; grupos: Grupo[] }

export const DEFINICAO_VAZIA: Definicao = { op: 'e', grupos: [{ op: 'e', cond: [] }] }

export const CONDICOES: { tipo: string; rotulo: string }[] = [
  { tipo: 'tag', rotulo: 'Tag' },
  { tipo: 'lista', rotulo: 'Lista' },
  { tipo: 'lista_data', rotulo: 'Data de entrada na lista' },
  { tipo: 'criado', rotulo: 'Data da criação' },
  { tipo: 'atualizado', rotulo: 'Última atualização' },
  { tipo: 'campo', rotulo: 'Campo do contato' },
  { tipo: 'abriu', rotulo: 'Abriu um e-mail' },
  { tipo: 'clicou', rotulo: 'Clicou em um link' },
  { tipo: 'segmento', rotulo: 'Segmento' },
  { tipo: 'dia_semana', rotulo: 'Dia da semana (hoje)' },
  { tipo: 'email', rotulo: 'E-mail específico' },
]

export const MODOS_TAG = [
  { valor: 'tem_alguma', rotulo: 'Tem pelo menos uma' },
  { valor: 'tem_todas', rotulo: 'Tem todas' },
  { valor: 'nao_tem', rotulo: 'Não tem nenhuma' },
]
export const MODOS_LISTA = [
  { valor: 'ativo', rotulo: 'Está ativo em' },
  { valor: 'nao_ativo', rotulo: 'Não está ativo em' },
  { valor: 'cancelou', rotulo: 'Cancelou a inscrição em' },
  { valor: 'cancelou_todas', rotulo: 'Cancelou todas as inscrições em' },
  { valor: 'devolvido', rotulo: 'Foi devolvido em' },
  { valor: 'nao_confirmado', rotulo: 'Não confirmou em' },
]
export const OPS_DATA = [
  { valor: 'depois', rotulo: 'É depois de' },
  { valor: 'antes', rotulo: 'É antes de' },
  { valor: 'em', rotulo: 'É em' },
  { valor: 'ultimos_dias', rotulo: 'Nos últimos' },
  { valor: 'mais_de_dias', rotulo: 'Há mais de' },
]
export const OPS_CAMPO = [
  { valor: 'igual', rotulo: 'É' },
  { valor: 'diferente', rotulo: 'Não é' },
  { valor: 'contem', rotulo: 'Contém' },
  { valor: 'nao_contem', rotulo: 'Não contém' },
  { valor: 'vazio', rotulo: 'Está em branco' },
  { valor: 'preenchido', rotulo: 'Não está em branco' },
]
export const MODOS_ACAO = [
  { valor: 'nos_ultimos', rotulo: 'Nos últimos' },
  { valor: 'nao_nos_ultimos', rotulo: 'Não nos últimos' },
  { valor: 'alguma_vez', rotulo: 'Alguma vez' },
  { valor: 'nunca', rotulo: 'Nunca' },
]
export const MODOS_EMAIL = [
  { valor: 'abriu', rotulo: 'Abriu' },
  { valor: 'nao_abriu', rotulo: 'Não abriu' },
  { valor: 'clicou', rotulo: 'Clicou em' },
  { valor: 'nao_clicou', rotulo: 'Não clicou em' },
  { valor: 'recebeu', rotulo: 'Recebeu' },
  { valor: 'nao_recebeu', rotulo: 'Não recebeu' },
]
export const MODOS_SEGMENTO = [
  { valor: 'esta', rotulo: 'Está em' },
  { valor: 'nao_esta', rotulo: 'Não está em' },
]
export const CAMPOS_FIXOS = [
  { valor: 'email', rotulo: 'E-mail' },
  { valor: 'nome', rotulo: 'Nome' },
  { valor: 'sobrenome', rotulo: 'Sobrenome' },
  { valor: 'telefone', rotulo: 'Telefone' },
]

export const emDias = (op?: string) => op === 'ultimos_dias' || op === 'mais_de_dias'

export function condPadrao(tipo: string): Cond {
  switch (tipo) {
    case 'tag': return { tipo, modo: 'tem_alguma', ids: [] }
    case 'lista': return { tipo, modo: 'ativo' }
    case 'lista_data': return { tipo, op: 'depois', valor: '' }
    case 'criado':
    case 'atualizado': return { tipo, op: 'depois', valor: '' }
    case 'campo': return { tipo, campo: 'email', op: 'contem', valor: '' }
    case 'abriu':
    case 'clicou': return { tipo, modo: 'nos_ultimos', dias: 30 }
    case 'dia_semana': return { tipo, modo: 'e', semana: [] }
    case 'email': return { tipo, modo: 'abriu', origem: '' }
    default: return { tipo: 'segmento', modo: 'esta' }
  }
}

const tem = (lista: { valor: string }[], v: unknown) => typeof v === 'string' && lista.some((o) => o.valor === v)
const inteiro = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)

function data(c: Cond, rotulo: string): string | Cond {
  if (!tem(OPS_DATA, c.op)) return `${rotulo}: escolha o operador.`
  const valor = String(c.valor ?? '').trim()
  if (emDias(c.op) ? !/^\d{1,5}$/.test(valor) : !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return `${rotulo}: informe ${emDias(c.op) ? 'a quantidade de dias' : 'a data'}.`
  return { tipo: c.tipo, op: c.op, valor }
}

/** Devolve a definição limpa (só chaves conhecidas) ou a primeira pendência. */
export function normalizar(bruto: unknown): { def: Definicao } | { erro: string } {
  const d = bruto as Partial<Definicao> | null
  if (!d || !Array.isArray(d.grupos)) return { erro: 'Segmento inválido.' }
  if (d.grupos.length > 10) return { erro: 'No máximo 10 grupos de condições.' }
  const grupos: Grupo[] = []
  for (const g of d.grupos) {
    if (!g || !Array.isArray(g.cond)) return { erro: 'Segmento inválido.' }
    if (g.cond.length > 30) return { erro: 'No máximo 30 condições por grupo.' }
    const cond: Cond[] = []
    for (const c of g.cond) {
      const r = umaCond(c)
      if (typeof r === 'string') return { erro: r }
      cond.push(r)
    }
    if (cond.length) grupos.push({ op: g.op === 'ou' ? 'ou' : 'e', cond })
  }
  if (!grupos.length) return { erro: 'Adicione pelo menos uma condição.' }
  return { def: { op: d.op === 'ou' ? 'ou' : 'e', grupos } }
}

function umaCond(c: Cond): string | Cond {
  switch (c?.tipo) {
    case 'tag': {
      const ids = Array.isArray(c.ids) ? [...new Set(c.ids.filter((i) => inteiro(i)))] : []
      if (!tem(MODOS_TAG, c.modo) || !ids.length) return 'Tag: escolha pelo menos uma tag.'
      if (ids.length > 500) return 'Tag: no máximo 500 tags por condição.'
      return { tipo: 'tag', modo: c.modo, ids }
    }
    case 'lista': {
      if (!tem(MODOS_LISTA, c.modo)) return 'Lista: escolha o operador.'
      const lista = inteiro(c.lista)
      return lista ? { tipo: 'lista', modo: c.modo, lista } : { tipo: 'lista', modo: c.modo }
    }
    case 'lista_data': {
      const lista = inteiro(c.lista)
      if (!lista) return 'Data de entrada na lista: escolha a lista.'
      const r = data(c, 'Data de entrada na lista')
      return typeof r === 'string' ? r : { ...r, lista }
    }
    case 'criado': return data(c, 'Data da criação')
    case 'atualizado': return data(c, 'Última atualização')
    case 'campo': {
      const campo = String(c.campo ?? '')
      if (!CAMPOS_FIXOS.some((f) => f.valor === campo) && !/^\d+$/.test(campo)) return 'Campo do contato: escolha o campo.'
      if (!tem(OPS_CAMPO, c.op)) return 'Campo do contato: escolha o operador.'
      if (c.op === 'vazio' || c.op === 'preenchido') return { tipo: 'campo', campo, op: c.op }
      const valor = String(c.valor ?? '').trim().slice(0, 500)
      if (!valor) return 'Campo do contato: informe o valor.'
      return { tipo: 'campo', campo, op: c.op, valor }
    }
    case 'abriu':
    case 'clicou': {
      const rotulo = c.tipo === 'abriu' ? 'Abriu um e-mail' : 'Clicou em um link'
      if (!tem(MODOS_ACAO, c.modo)) return `${rotulo}: escolha o operador.`
      if (c.modo === 'alguma_vez' || c.modo === 'nunca') return { tipo: c.tipo, modo: c.modo }
      const dias = Number(c.dias)
      if (!Number.isInteger(dias) || dias < 1 || dias > 99999) return `${rotulo}: informe a quantidade de dias.`
      return { tipo: c.tipo, modo: c.modo, dias }
    }
    case 'dia_semana': {
      const semana = Array.isArray(c.semana) ? [...new Set(c.semana.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : []
      if (!semana.length) return 'Dia da semana: marque pelo menos um dia.'
      return { tipo: 'dia_semana', modo: c.modo === 'nao_e' ? 'nao_e' : 'e', semana }
    }
    case 'email': {
      if (!tem(MODOS_EMAIL, c.modo)) return 'E-mail específico: escolha o operador.'
      if (!/^(c:\d+|p:[A-Za-z0-9_-]+)$/.test(c.origem ?? '')) return 'E-mail específico: escolha o e-mail.'
      return { tipo: 'email', modo: c.modo, origem: c.origem }
    }
    case 'segmento': {
      const id = inteiro(c.id)
      if (!tem(MODOS_SEGMENTO, c.modo) || !id) return 'Segmento: escolha o segmento.'
      return { tipo: 'segmento', modo: c.modo, id }
    }
    default: return 'Condição desconhecida.'
  }
}
