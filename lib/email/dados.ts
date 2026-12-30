import 'server-only'

import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const STATUS_LISTA = ['Não confirmado', 'Ativo', 'Inscrição cancelada', 'Devolvido'] as const
export const TIPOS_DE_CAMPO: Record<string, string> = {
  texto: 'Linha de texto',
  texto_longo: 'Campo de texto',
  data: 'Data',
  data_hora: 'Data e hora',
  lista: 'Lista suspensa',
  multipla: 'Escolha múltipla',
  unica: 'Escolha única',
  caixa: 'Caixa de verificação',
  oculto: 'Campo oculto',
}
export const POR_PAGINA = 50

export type ContatoLinha = { id: number; email: string; nome: string; sobrenome: string; telefone: string; criado_em: string }
export type FiltroContatos = { q?: string; lista?: number; tag?: number; status?: number; pagina?: number }

export async function getContatos(f: FiltroContatos): Promise<{ linhas: ContatoLinha[]; total: number }> {
  const db = getSupabaseAdminClient()
  if (!db) return { linhas: [], total: 0 }
  const juntaLista = f.lista != null || f.status != null
  let sel = 'id,email,nome,sobrenome,telefone,criado_em'
  if (juntaLista) sel += ',em_contato_lista!inner(lista_id,status)'
  if (f.tag != null) sel += ',em_contato_tag!inner(tag_id)'

  let q = db.from('em_contatos').select(sel, { count: 'exact' })
  if (f.lista != null) q = q.eq('em_contato_lista.lista_id', f.lista)
  if (f.status != null) q = q.eq('em_contato_lista.status', f.status)
  if (f.tag != null) q = q.eq('em_contato_tag.tag_id', f.tag)
  // Vírgula, parênteses e curingas mudariam o filtro: saem da busca.
  const busca = (f.q ?? '').replace(/[%,()*\\"]/g, ' ').trim().slice(0, 80)
  if (busca) q = q.or(`email.ilike.%${busca}%,nome.ilike.%${busca}%,sobrenome.ilike.%${busca}%,telefone.ilike.%${busca}%`)

  const pagina = Math.max(1, f.pagina ?? 1)
  const { data, count, error } = await q
    .order('criado_em', { ascending: false })
    .range((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA - 1)
  if (error || !data) return { linhas: [], total: 0 }
  return { linhas: data as unknown as ContatoLinha[], total: count ?? 0 }
}

export async function getTotais(): Promise<{ contatos: number; bloqueios: number }> {
  const db = getSupabaseAdminClient()
  if (!db) return { contatos: 0, bloqueios: 0 }
  const [c, b] = await Promise.all([
    db.from('em_contatos').select('id', { count: 'exact', head: true }),
    db.from('em_bloqueios').select('email', { count: 'exact', head: true }),
  ])
  return { contatos: c.count ?? 0, bloqueios: b.count ?? 0 }
}

export type ListaResumo = { id: number; nome: string; descricao: string; criado_em: string; ativos: number; total: number }
export async function getListas(): Promise<ListaResumo[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.rpc('em_listas_resumo')
  return ((data ?? []) as ListaResumo[]).map((l) => ({ ...l, ativos: Number(l.ativos), total: Number(l.total) }))
}

export type TagResumo = { id: number; nome: string; descricao: string; contatos: number }
export async function getTags(): Promise<TagResumo[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  // 677 tags hoje; o limite padrão da API é 1000 linhas, então pagina.
  const todas: TagResumo[] = []
  for (let de = 0; ; de += 1000) {
    const { data } = await db.rpc('em_tags_resumo').range(de, de + 999)
    const pagina = (data ?? []) as TagResumo[]
    todas.push(...pagina.map((t) => ({ ...t, contatos: Number(t.contatos) })))
    if (pagina.length < 1000) break
  }
  return todas
}

/** Só id e nome, para os filtros. */
export async function getNomesDeTags(): Promise<{ id: number; nome: string }[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const todas: { id: number; nome: string }[] = []
  for (let de = 0; ; de += 1000) {
    const { data } = await db.from('em_tags').select('id,nome').order('nome').range(de, de + 999)
    todas.push(...((data ?? []) as { id: number; nome: string }[]))
    if ((data ?? []).length < 1000) break
  }
  return todas
}

export type Campo = { id: number; nome: string; tipo: string; variavel: string; opcoes: string[]; ordem: number }
export async function getCampos(): Promise<Campo[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.from('em_campos').select('id,nome,tipo,variavel,opcoes,ordem').order('ordem').order('id')
  return (data ?? []) as Campo[]
}

export type ContatoCompleto = ContatoLinha & {
  campos: Record<string, string>
  atualizado_em: string
  listas: { lista_id: number; nome: string; status: number; inscrito_em: string; cancelado_em: string | null; origem: string }[]
  tags: { id: number; nome: string }[]
}
export async function getContato(id: number): Promise<ContatoCompleto | null> {
  const db = getSupabaseAdminClient()
  if (!db) return null
  const [c, l, t] = await Promise.all([
    db.from('em_contatos').select('id,email,nome,sobrenome,telefone,criado_em,atualizado_em,campos').eq('id', id).maybeSingle(),
    db.from('em_contato_lista').select('lista_id,status,inscrito_em,cancelado_em,origem,em_listas(nome)').eq('contato_id', id).order('inscrito_em', { ascending: false }),
    db.from('em_contato_tag').select('em_tags(id,nome)').eq('contato_id', id),
  ])
  if (!c.data) return null
  type L = { lista_id: number; status: number; inscrito_em: string; cancelado_em: string | null; origem: string; em_listas: { nome: string } | null }
  type T = { em_tags: { id: number; nome: string } | null }
  return {
    ...(c.data as unknown as ContatoLinha & { campos: Record<string, string>; atualizado_em: string }),
    listas: ((l.data ?? []) as unknown as L[]).map((x) => ({ lista_id: x.lista_id, nome: x.em_listas?.nome ?? '', status: x.status, inscrito_em: x.inscrito_em, cancelado_em: x.cancelado_em, origem: x.origem })),
    tags: ((t.data ?? []) as unknown as T[]).flatMap((x) => (x.em_tags ? [x.em_tags] : [])).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
  }
}

export type SegmentoResumo = { id: number; nome: string; contatos: number | null; contado_em: string | null; atualizado_em: string }
export async function getSegmentos(): Promise<SegmentoResumo[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.from('em_segmentos').select('id,nome,contatos,contado_em,atualizado_em').order('nome')
  return (data ?? []) as SegmentoResumo[]
}

export async function getSegmento(id: number): Promise<(SegmentoResumo & { definicao: unknown }) | null> {
  const db = getSupabaseAdminClient()
  if (!db) return null
  const { data } = await db.from('em_segmentos').select('id,nome,definicao,contatos,contado_em,atualizado_em').eq('id', id).maybeSingle()
  return (data as (SegmentoResumo & { definicao: unknown }) | null) ?? null
}

/** Conta e lista quem está no segmento agora; guarda a contagem para a lista de segmentos. */
export async function getContatosDoSegmento(id: number, definicao: unknown, pagina: number): Promise<{ linhas: ContatoLinha[]; total: number | null }> {
  const db = getSupabaseAdminClient()
  if (!db) return { linhas: [], total: null }
  const [n, l] = await Promise.all([
    db.rpc('em_segmento_contar', { def: definicao }),
    db.rpc('em_segmento_contatos', { def: definicao, p_limite: POR_PAGINA, p_pular: (Math.max(1, pagina) - 1) * POR_PAGINA }),
  ])
  if (n.error || l.error) return { linhas: [], total: null }
  const total = Number(n.data)
  await db.from('em_segmentos').update({ contatos: total, contado_em: new Date().toISOString() }).eq('id', id)
  return { linhas: (l.data ?? []) as ContatoLinha[], total }
}

/* ---------- campanhas ---------- */

export const STATUS_CAMPANHA: Record<string, string> = {
  rascunho: 'Rascunho', agendada: 'Agendada', enviando: 'Enviando', pausada: 'Pausada', enviada: 'Enviada', cancelada: 'Cancelada',
}
export type Campanha = {
  id: number; nome: string; assunto: string; pre_cabecalho: string; remetente_nome: string; remetente_email: string; responder_para: string
  html: string; blocos: unknown; listas: number[]; segmento_id: number | null; status: string; agendada_para: string | null; iniciada_em: string | null
  concluida_em: string | null; destinatarios: number; erro: string | null; criado_em: string
}
export type ResumoCampanha = { total: number; fila: number; enviados: number; falhas: number; abertos: number; clicados: number; devolvidos: number; reclamacoes: number; descadastros: number }
const RESUMO_ZERO: ResumoCampanha = { total: 0, fila: 0, enviados: 0, falhas: 0, abertos: 0, clicados: 0, devolvidos: 0, reclamacoes: 0, descadastros: 0 }

export async function getCampanhas(): Promise<(Omit<Campanha, 'html' | 'blocos'> & { resumo: ResumoCampanha | null })[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.from('em_campanhas')
    .select('id,nome,assunto,pre_cabecalho,remetente_nome,remetente_email,responder_para,listas,segmento_id,status,agendada_para,iniciada_em,concluida_em,destinatarios,erro,criado_em')
    .order('criado_em', { ascending: false }).limit(100)
  const linhas = (data ?? []) as Omit<Campanha, 'html' | 'blocos'>[]
  return Promise.all(linhas.map(async (k) => ({ ...k, resumo: k.iniciada_em ? await getResumoDaCampanha(k.id) : null })))
}

export async function getCampanha(id: number): Promise<Campanha | null> {
  const db = getSupabaseAdminClient()
  if (!db) return null
  const { data } = await db.from('em_campanhas').select('*').eq('id', id).maybeSingle()
  return (data as Campanha | null) ?? null
}

export async function getResumoDaCampanha(id: number): Promise<ResumoCampanha> {
  const db = getSupabaseAdminClient()
  if (!db) return RESUMO_ZERO
  const { data } = await db.rpc('em_campanha_resumo', { p_id: id })
  return { ...RESUMO_ZERO, ...((data as Partial<ResumoCampanha>) ?? {}) }
}

export async function getLinksDaCampanha(id: number): Promise<{ url: string; cliques: number; pessoas: number }[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.rpc('em_campanha_links', { p_id: id })
  return ((data ?? []) as { url: string; cliques: number; pessoas: number }[]).map((l) => ({ ...l, cliques: Number(l.cliques), pessoas: Number(l.pessoas) }))
}

export const FILTROS_DE_ENVIO: Record<string, { rotulo: string; coluna: string }> = {
  abertos: { rotulo: 'Abriram', coluna: 'aberto_em' },
  clicados: { rotulo: 'Clicaram', coluna: 'clicado_em' },
  descadastros: { rotulo: 'Cancelaram a inscrição', coluna: 'descadastrou_em' },
  devolvidos: { rotulo: 'Devolvidos', coluna: 'devolvido_em' },
  reclamacoes: { rotulo: 'Marcaram como spam', coluna: 'reclamou_em' },
}
export type EnvioLinha = { id: number; contato_id: number | null; email: string; status: string; erro: string | null; enviado_em: string | null; quando: string | null }
export async function getEnviosDaCampanha(id: number, ver: string): Promise<EnvioLinha[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const f = FILTROS_DE_ENVIO[ver]
  let q = db.from('em_envios').select(`id,contato_id,email,status,erro,enviado_em${f ? `,quando:${f.coluna}` : ''}`).eq('campanha_id', id)
  if (f) q = q.not(f.coluna, 'is', null).order(f.coluna, { ascending: false })
  else if (ver === 'falhas') q = q.eq('status', 'falha').order('id')
  else q = q.eq('status', 'enviado').order('enviado_em', { ascending: false })
  const { data } = await q.limit(100)
  return ((data ?? []) as unknown as EnvioLinha[]).map((e) => ({ ...e, quando: e.quando ?? e.enviado_em }))
}

/* ---------- automações ---------- */

export type AutomacaoLinha = { id: number; nome: string; status: string; atualizado_em: string; ativas: number; total: number; pendencias: boolean }
export async function getAutomacoes(): Promise<AutomacaoLinha[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const [a, r] = await Promise.all([
    db.from('em_automacoes').select('id,nome,status,atualizado_em,observacao').order('nome').limit(1000),
    db.rpc('em_automacoes_resumo'),
  ])
  const resumo = new Map(((r.data ?? []) as { automacao_id: number; ativas: number; total: number }[]).map((x) => [x.automacao_id, x]))
  return ((a.data ?? []) as { id: number; nome: string; status: string; atualizado_em: string; observacao: string }[]).map(({ observacao, ...x }) => ({ ...x, pendencias: observacao.includes('Pendências'), ativas: Number(resumo.get(x.id)?.ativas ?? 0), total: Number(resumo.get(x.id)?.total ?? 0) }))
}

export type ResumoAutomacao = { ativas: number; concluidas: number; encerradas: number; total: number; passos: Record<string, number>; parados: Record<string, number>; emails: Record<string, { enviados: number; abertos: number; clicados: number }> }
export async function getAutomacao(id: number) {
  const db = getSupabaseAdminClient()
  if (!db) return null
  const [a, r, e] = await Promise.all([
    db.from('em_automacoes').select('id,nome,status,gatilhos,passos,observacao,atualizado_em').eq('id', id).maybeSingle(),
    db.rpc('em_automacao_resumo', { p_id: id }),
    db.from('em_execucoes').select('id,status,ensaio,passo,proxima_em,entrou_em,terminou_em,erro,em_contatos(id,email)').eq('automacao_id', id).order('entrou_em', { ascending: false }).limit(50),
  ])
  if (!a.data) return null
  type E = { id: number; status: string; ensaio: boolean; passo: string | null; proxima_em: string; entrou_em: string; terminou_em: string | null; erro: string | null; em_contatos: { id: number; email: string } | null }
  return {
    ...(a.data as { id: number; nome: string; status: string; gatilhos: unknown; passos: unknown; observacao: string; atualizado_em: string }),
    resumo: { ativas: 0, concluidas: 0, encerradas: 0, total: 0, passos: {}, parados: {}, emails: {}, ...((r.data as Partial<ResumoAutomacao>) ?? {}) } as ResumoAutomacao,
    execucoes: (e.data ?? []) as unknown as E[],
  }
}

/** Campanhas que já saíram, para a condição "E-mail específico". */
export async function getEmailsParaCondicao(): Promise<{ id: string; nome: string }[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.from('em_campanhas').select('id,nome').not('iniciada_em', 'is', null).order('iniciada_em', { ascending: false }).limit(100)
  return ((data ?? []) as { id: number; nome: string }[]).map((k) => ({ id: `c:${k.id}`, nome: `Campanha: ${k.nome}` }))
}

export type AtividadeDoContato = {
  envios: { id: number; assunto: string; origem: string; status: string; enviado_em: string | null; aberto_em: string | null; clicado_em: string | null; descadastrou_em: string | null; devolvido_em: string | null }[]
  automacoes: { id: number; automacao_id: number; nome: string; status: string; ensaio: boolean; entrou_em: string }[]
}
/** O que o contato recebeu do Hub e em quais automações entrou (os 30 mais recentes de cada). */
export async function getAtividadeDoContato(id: number): Promise<AtividadeDoContato> {
  const db = getSupabaseAdminClient()
  if (!db) return { envios: [], automacoes: [] }
  const [e, x] = await Promise.all([
    db.from('em_envios').select('id,status,enviado_em,aberto_em,clicado_em,descadastrou_em,devolvido_em,passo,em_campanhas(nome,assunto),em_automacoes(nome,passos)').eq('contato_id', id).neq('status', 'fila').order('id', { ascending: false }).limit(30),
    db.from('em_execucoes').select('id,automacao_id,status,ensaio,entrou_em,em_automacoes(nome)').eq('contato_id', id).order('entrou_em', { ascending: false }).limit(30),
  ])
  type E = { id: number; status: string; enviado_em: string | null; aberto_em: string | null; clicado_em: string | null; descadastrou_em: string | null; devolvido_em: string | null; passo: string | null; em_campanhas: { nome: string; assunto: string } | null; em_automacoes: { nome: string; passos: { id: string; assunto?: string; sim?: unknown[]; nao?: unknown[] }[] } | null }
  type X = { id: number; automacao_id: number; status: string; ensaio: boolean; entrou_em: string; em_automacoes: { nome: string } | null }
  const assuntoDoPasso = (passos: unknown[], alvo: string | null): string => {
    for (const p of passos as { id: string; assunto?: string; sim?: unknown[]; nao?: unknown[] }[]) {
      if (p.id === alvo) return p.assunto ?? ''
      const dentro = assuntoDoPasso([...(p.sim ?? []), ...(p.nao ?? [])], alvo)
      if (dentro) return dentro
    }
    return ''
  }
  return {
    envios: ((e.data ?? []) as unknown as E[]).map((v) => ({
      id: v.id, status: v.status, enviado_em: v.enviado_em, aberto_em: v.aberto_em, clicado_em: v.clicado_em, descadastrou_em: v.descadastrou_em, devolvido_em: v.devolvido_em,
      assunto: v.em_campanhas?.assunto || (v.em_automacoes ? assuntoDoPasso(v.em_automacoes.passos ?? [], v.passo) : '') || '(sem assunto)',
      origem: v.em_campanhas ? `Campanha: ${v.em_campanhas.nome}` : v.em_automacoes ? `Automação: ${v.em_automacoes.nome}` : '',
    })),
    automacoes: ((x.data ?? []) as unknown as X[]).map((v) => ({ id: v.id, automacao_id: v.automacao_id, nome: v.em_automacoes?.nome ?? '', status: v.status, ensaio: v.ensaio, entrou_em: v.entrou_em })),
  }
}

export async function getModelos(): Promise<{ id: number; nome: string }[]> {
  const db = getSupabaseAdminClient()
  if (!db) return []
  const { data } = await db.from('em_modelos').select('id,nome').order('nome').limit(300)
  return (data ?? []) as { id: number; nome: string }[]
}
