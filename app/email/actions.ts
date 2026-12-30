'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'

import { getColaborador, type Colaborador } from '@/lib/auth'
import { acConfigurada } from '@/lib/email/ac'
import { ESTADO_INICIAL, gravarEstado, lerEstado } from '@/lib/email/importar-ac'
import { normalizar } from '@/lib/email/segmento-tipos'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export type Resposta = { ok: true; id?: number; n?: number } | { ok: false; erro: string }
type Dados = Record<string, string>

const TIPOS = ['texto', 'texto_longo', 'data', 'data_hora', 'lista', 'multipla', 'unica', 'caixa', 'oculto']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const limpo = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Toda ação confere o colaborador de novo: o layout protege a tela, não a ação. */
async function entrar(soAdmin = false): Promise<{ erro: string } | { erro?: undefined; db: SupabaseClient; colab: Colaborador }> {
  const colab = await getColaborador()
  if (!colab) return { erro: 'Sua sessão expirou. Entre de novo.' }
  if (soAdmin && colab.papel !== 'admin') return { erro: 'Só administradores podem fazer isso.' }
  const db = getSupabaseAdminClient()
  if (!db) return { erro: 'Banco não configurado.' }
  return { db, colab }
}
const falha = (erro: string): Resposta => ({ ok: false, erro })

/** Liga a carga da ActiveCampaign. O cron faz o trabalho, minuto a minuto. */
export async function iniciarImportacao(): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  if (!acConfigurada()) return falha('A chave da ActiveCampaign ainda não está na Vercel.')
  const atual = await lerEstado(s.db)
  if (atual.fase !== 'parado' && atual.fase !== 'fim') return { ok: true }
  await gravarEstado(s.db, { ...ESTADO_INICIAL, fase: 'meta', iniciado_em: new Date().toISOString() })
  revalidatePath('/email/contatos')
  return { ok: true }
}

/* ---------- contatos ---------- */

export async function salvarContato(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const email = limpo(d.email, 254).toLowerCase()
  if (!EMAIL.test(email)) return falha('Informe um e-mail válido.')

  const base = { email, nome: limpo(d.nome, 120), sobrenome: limpo(d.sobrenome, 120), telefone: limpo(d.telefone, 40), atualizado_em: new Date().toISOString() }
  if (id == null) {
    const { data, error } = await s.db.from('em_contatos').insert(base).select('id').single()
    if (error) return falha(error.code === '23505' ? 'Já existe um contato com esse e-mail.' : 'Não foi possível salvar.')
    revalidatePath('/email/contatos')
    return { ok: true, id: data.id as number }
  }

  // Campos personalizados chegam como campo_<id>; vazio apaga o valor.
  const { data: atual } = await s.db.from('em_contatos').select('campos').eq('id', id).maybeSingle()
  if (!atual) return falha('Contato não encontrado.')
  const campos: Record<string, string> = { ...((atual.campos as Record<string, string>) ?? {}) }
  for (const [k, v] of Object.entries(d)) {
    const m = /^campo_(\d+)$/.exec(k)
    if (!m) continue
    const valor = limpo(v, 5000)
    if (valor) campos[m[1]] = valor
    else delete campos[m[1]]
  }
  const { error } = await s.db.from('em_contatos').update({ ...base, campos }).eq('id', id)
  if (error) return falha(error.code === '23505' ? 'Já existe um contato com esse e-mail.' : 'Não foi possível salvar.')
  revalidatePath(`/email/contatos/${id}`)
  return { ok: true, id }
}

export async function excluirContato(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_contatos').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/contatos')
  return { ok: true }
}

/** Aplica uma tag pelo nome; cria a tag se ainda não existir. */
export async function adicionarTagAoContato(contatoId: number, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.tag, 120)
  if (!nome) return falha('Digite o nome da tag.')
  let { data: tag } = await s.db.from('em_tags').select('id').ilike('nome', nome.replace(/[%_\\]/g, '\\$&')).maybeSingle()
  if (!tag) {
    const r = await s.db.from('em_tags').insert({ nome }).select('id').single()
    if (r.error) return falha('Não foi possível criar a tag.')
    tag = r.data
  }
  const { error } = await s.db.from('em_contato_tag').upsert({ contato_id: contatoId, tag_id: tag.id }, { ignoreDuplicates: true })
  if (error) return falha('Não foi possível aplicar a tag.')
  revalidatePath(`/email/contatos/${contatoId}`)
  return { ok: true }
}

export async function removerTagDoContato(contatoId: number, tagId: number): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_contato_tag').delete().match({ contato_id: contatoId, tag_id: tagId })
  if (error) return falha('Não foi possível remover a tag.')
  revalidatePath(`/email/contatos/${contatoId}`)
  return { ok: true }
}

/** status 1 inscreve (ou reinscreve, por decisão de quem está na tela); 2 cancela. */
export async function definirInscricao(contatoId: number, listaId: number, status: 1 | 2): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const agora = new Date().toISOString()
  const { error } =
    status === 1
      ? await s.db.from('em_contato_lista').upsert({ contato_id: contatoId, lista_id: listaId, status: 1, inscrito_em: agora, cancelado_em: null, origem: 'manual' })
      : await s.db.from('em_contato_lista').update({ status: 2, cancelado_em: agora }).match({ contato_id: contatoId, lista_id: listaId })
  if (error) return falha('Não foi possível atualizar a inscrição.')
  revalidatePath(`/email/contatos/${contatoId}`)
  return { ok: true }
}

export async function inscreverContato(contatoId: number, d: Dados): Promise<Resposta> {
  const lista = Number(d.lista)
  if (!Number.isInteger(lista) || lista <= 0) return falha('Escolha uma lista.')
  return definirInscricao(contatoId, lista, 1)
}

export type FiltroMassa = { q?: string; lista?: number; tag?: number; status?: number }
export async function edicaoEmMassa(filtro: FiltroMassa, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const acao = d.acao
  const alvo = Number(acao === 'campo' ? d.campo : acao?.startsWith('tag') ? d.tag : d.lista)
  if (!['tag_add', 'tag_rem', 'lista_add', 'lista_rem', 'campo'].includes(acao)) return falha('Escolha uma ação.')
  if (!Number.isInteger(alvo) || alvo <= 0) return falha('Escolha a tag, a lista ou o campo.')
  const { data, error } = await s.db.rpc('em_edicao_em_massa', {
    p_q: (filtro.q ?? '').replace(/[%_\\]/g, ' ').trim() || null,
    p_lista: filtro.lista ?? null, p_tag: filtro.tag ?? null, p_status: filtro.status ?? null,
    p_acao: acao, p_alvo: alvo, p_valor: acao === 'campo' ? limpo(d.valor, 5000) : null,
  })
  if (error) return falha('Não foi possível aplicar a edição em massa.')
  revalidatePath('/email/contatos')
  return { ok: true, n: Number(data ?? 0) }
}

/* ---------- tags ---------- */

export async function salvarTag(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const linha = { nome: limpo(d.nome, 120), descricao: limpo(d.descricao, 500) }
  if (!linha.nome) return falha('Dê um nome à tag.')
  const { error } = id == null ? await s.db.from('em_tags').insert(linha) : await s.db.from('em_tags').update(linha).eq('id', id)
  if (error) return falha(error.code === '23505' ? 'Já existe uma tag com esse nome.' : 'Não foi possível salvar.')
  revalidatePath('/email/tags')
  return { ok: true }
}

export async function excluirTag(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_tags').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/tags')
  return { ok: true }
}

/* ---------- listas ---------- */

export async function salvarLista(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const linha = { nome: limpo(d.nome, 160), descricao: limpo(d.descricao, 500), url: limpo(d.url, 300), lembrete: limpo(d.lembrete, 1000) }
  if (!linha.nome) return falha('Dê um nome à lista.')
  const { error } = id == null ? await s.db.from('em_listas').insert(linha) : await s.db.from('em_listas').update(linha).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  revalidatePath('/email/listas')
  return { ok: true }
}

export async function excluirLista(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_listas').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/listas')
  return { ok: true }
}

/* ---------- campos ---------- */

/** "Faixa de renda" → FAIXA_DE_RENDA, como a variável da ActiveCampaign. */
function variavelDe(nome: string): string {
  return nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'CAMPO'
}

export async function salvarCampo(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 300)
  if (!nome) return falha('Dê um nome ao campo.')
  if (!TIPOS.includes(d.tipo)) return falha('Escolha o tipo do campo.')
  const opcoes = ['lista', 'multipla', 'unica', 'caixa'].includes(d.tipo)
    ? limpo(d.opcoes, 5000).split('\n').map((o) => o.trim()).filter(Boolean)
    : []

  if (id != null) {
    // A variável não muda ao editar: e-mails já escritos dependem dela.
    const { error } = await s.db.from('em_campos').update({ nome, tipo: d.tipo, opcoes }).eq('id', id)
    if (error) return falha('Não foi possível salvar.')
  } else {
    const base = variavelDe(nome)
    let variavel = base
    for (let i = 2; i < 50; i++) {
      const { data } = await s.db.from('em_campos').select('id').eq('variavel', variavel).maybeSingle()
      if (!data) break
      variavel = `${base}_${i}`
    }
    const { error } = await s.db.from('em_campos').insert({ nome, tipo: d.tipo, opcoes, variavel, ordem: 9999 })
    if (error) return falha('Não foi possível salvar.')
  }
  revalidatePath('/email/campos')
  return { ok: true }
}

export async function excluirCampo(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_campos').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/campos')
  return { ok: true }
}

/* ---------- segmentos ---------- */

export async function contarSegmento(definicao: unknown): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const r = normalizar(definicao)
  if ('erro' in r) return falha(r.erro)
  const { data, error } = await s.db.rpc('em_segmento_contar', { def: r.def })
  if (error) return falha('Não foi possível calcular. Revise as condições.')
  return { ok: true, n: Number(data) }
}

export async function salvarSegmento(id: number | null, nomeBruto: string, definicao: unknown): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(nomeBruto, 120)
  if (!nome) return falha('Dê um nome ao segmento.')
  const r = normalizar(definicao)
  if ('erro' in r) return falha(r.erro)
  // Um segmento não pode depender dele mesmo.
  if (id != null && r.def.grupos.some((g) => g.cond.some((c) => c.tipo === 'segmento' && c.id === id))) return falha('Um segmento não pode usar ele mesmo como condição.')
  const conta = await s.db.rpc('em_segmento_contar', { def: r.def })
  if (conta.error) return falha('Não foi possível calcular. Revise as condições.')
  const linha = { nome, definicao: r.def, contatos: Number(conta.data), contado_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }
  if (id == null) {
    const { data, error } = await s.db.from('em_segmentos').insert(linha).select('id').single()
    if (error) return falha('Não foi possível salvar.')
    revalidatePath('/email/segmentos')
    return { ok: true, id: data.id as number, n: linha.contatos }
  }
  const { error } = await s.db.from('em_segmentos').update(linha).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  revalidatePath('/email/segmentos')
  revalidatePath(`/email/segmentos/${id}`)
  return { ok: true, id, n: linha.contatos }
}

export async function excluirSegmento(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { data: usados } = await s.db.from('em_segmentos').select('nome,definicao').neq('id', id)
  const dependente = (usados ?? []).find((o) => JSON.stringify(o.definicao).includes(`"tipo":"segmento"`) &&
    ((o.definicao as { grupos?: { cond?: { tipo: string; id?: number }[] }[] }).grupos ?? []).some((g) => (g.cond ?? []).some((c) => c.tipo === 'segmento' && c.id === id)))
  if (dependente) return falha(`O segmento "${dependente.nome}" usa este como condição. Altere-o antes.`)
  const { error } = await s.db.from('em_segmentos').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/segmentos')
  return { ok: true }
}

/* ---------- importação por arquivo ---------- */

export type LinhaImportada = { email: string; nome?: string; sobrenome?: string; telefone?: string; campos?: Record<string, string> }
export type RelatorioImportacao = { linhas: number; repetidos: number; invalidos: number; bloqueados: number; novos: number; atualizados: number; ignorados: number }
export type RespostaImportacao = { ok: true; relatorio: RelatorioImportacao } | { ok: false; erro: string }

/** Nomes de tags viram ids; a tag que não existe é criada. */
export async function prepararTags(nomes: string[]): Promise<{ ok: true; ids: number[] } | { ok: false; erro: string }> {
  const s = await entrar()
  if (s.erro !== undefined) return { ok: false, erro: s.erro }
  const ids: number[] = []
  for (const bruto of nomes.slice(0, 20)) {
    const nome = limpo(bruto, 120)
    if (!nome) continue
    const { data: achada } = await s.db.from('em_tags').select('id').ilike('nome', nome.replace(/[%_\\]/g, '\\$&')).limit(1).maybeSingle()
    if (achada) { ids.push(achada.id as number); continue }
    const { data, error } = await s.db.from('em_tags').insert({ nome }).select('id').single()
    if (error) return { ok: false, erro: `Não foi possível criar a tag "${nome}".` }
    ids.push(data.id as number)
  }
  return { ok: true, ids }
}

export async function importarLote(opcoes: { listas: number[]; tags: number[]; atualizar: boolean }, linhas: LinhaImportada[]): Promise<RespostaImportacao> {
  const s = await entrar()
  if (s.erro !== undefined) return { ok: false, erro: s.erro }
  if (!Array.isArray(linhas) || linhas.length > 500) return { ok: false, erro: 'Lote inválido.' }
  const inteiros = (v: unknown) => (Array.isArray(v) ? v.filter((n) => Number.isInteger(n) && n > 0).slice(0, 50) : [])
  const limpas = linhas.map((l) => ({
    email: limpo(l.email, 254),
    nome: limpo(l.nome, 120),
    sobrenome: limpo(l.sobrenome, 120),
    telefone: limpo(l.telefone, 40),
    campos: Object.fromEntries(Object.entries(l.campos ?? {}).filter(([k, v]) => /^\d+$/.test(k) && limpo(v, 5000)).map(([k, v]) => [k, limpo(v, 5000)])),
  }))
  const { data, error } = await s.db.rpc('em_importar_arquivo', { p_linhas: limpas, p_listas: inteiros(opcoes.listas), p_tags: inteiros(opcoes.tags), p_atualizar: opcoes.atualizar === true })
  if (error) return { ok: false, erro: 'Não foi possível importar este lote.' }
  return { ok: true, relatorio: data as RelatorioImportacao }
}

export async function concluirImportacao(): Promise<void> {
  revalidatePath('/email/contatos')
  revalidatePath('/email/listas')
  revalidatePath('/email/tags')
}
