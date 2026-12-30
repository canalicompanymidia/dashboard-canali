'use server'

import { createHash, randomBytes } from 'node:crypto'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'

import { getColaborador, type Colaborador } from '@/lib/auth'
import { acConfigurada } from '@/lib/email/ac'
import { ESTADO_INICIAL, gravarEstado, lerEstado } from '@/lib/email/importar-ac'
import { enviarUm, gravarConfigEnvio, lerConfigEnvio, montar, type CampoVar } from '@/lib/email/envio'
import { normalizarGatilhos, normalizarPassos } from '@/lib/email/automacao-tipos'
import { criarExecucao } from '@/lib/email/automacoes'
import { blocosParaHtml, normalizarBlocos } from '@/lib/email/blocos'
import { EVENTOS_HOTMART } from '@/lib/email/hotmart'
import { idDaPlanilha, sincronizarPlanilhas } from '@/lib/email/planilhas'
import { normalizar } from '@/lib/email/segmento-tipos'
import { urlSegura } from '@/lib/email/webhooks'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export type Resposta = { ok: true; id?: number; n?: number; texto?: string } | { ok: false; erro: string }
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

/* ---------- campanhas ---------- */

export type DadosCampanha = {
  nome: string; assunto: string; pre_cabecalho: string; remetente_nome: string; remetente_email: string; responder_para: string
  html: string; listas: number[]; segmento_id: number | null
  /** Blocos do editor; null = HTML colado direto. */
  blocos: unknown
}
const idsValidos = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100) : [])

export async function criarCampanha(d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  if (!nome) return falha('Dê um nome à campanha.')
  const { data, error } = await s.db.from('em_campanhas').insert({ nome, criado_por: s.colab.email }).select('id').single()
  if (error) return falha('Não foi possível criar.')
  revalidatePath('/email/campanhas')
  return { ok: true, id: data.id as number }
}

export async function salvarCampanha(id: number, d: DadosCampanha): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  if (!nome) return falha('Dê um nome à campanha.')
  const remetente = limpo(d.remetente_email, 254).toLowerCase()
  const responder = limpo(d.responder_para, 254).toLowerCase()
  if (!EMAIL.test(remetente)) return falha('O e-mail do remetente não é válido.')
  if (responder && !EMAIL.test(responder)) return falha('O e-mail de resposta não é válido.')
  // Com blocos, o HTML é sempre montado no servidor a partir deles.
  const blocos = d.blocos == null ? null : normalizarBlocos(d.blocos)
  const html = blocos ? blocosParaHtml(blocos) : typeof d.html === 'string' ? d.html.slice(0, 400_000) : ''
  const { data, error } = await s.db.from('em_campanhas').update({
    nome, assunto: limpo(d.assunto, 300), pre_cabecalho: limpo(d.pre_cabecalho, 300), remetente_nome: limpo(d.remetente_nome, 120),
    remetente_email: remetente, responder_para: responder, html, blocos, listas: idsValidos(d.listas),
    segmento_id: Number.isInteger(d.segmento_id) && (d.segmento_id as number) > 0 ? d.segmento_id : null, atualizado_em: new Date().toISOString(),
  }).eq('id', id).in('status', ['rascunho', 'agendada']).select('id')
  if (error) return falha('Não foi possível salvar.')
  if (!data?.length) return falha('Esta campanha já saiu e não pode mais ser alterada.')
  revalidatePath('/email/campanhas')
  revalidatePath(`/email/campanhas/${id}`)
  return { ok: true, id }
}

export async function contarDestinatarios(listas: number[], segmento: number | null): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { data, error } = await s.db.rpc('em_destinatarios_contar', { p_listas: idsValidos(listas), p_segmento: Number.isInteger(segmento) ? segmento : null })
  if (error) return falha('Não foi possível calcular.')
  return { ok: true, n: Number(data) }
}

export async function enviarTeste(id: number, para: string): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const email = limpo(para, 254).toLowerCase()
  if (!EMAIL.test(email)) return falha('Informe um e-mail válido para o teste.')
  const { data: k } = await s.db.from('em_campanhas').select('assunto,pre_cabecalho,html,remetente_nome,remetente_email,responder_para').eq('id', id).maybeSingle()
  if (!k) return falha('Campanha não encontrada.')
  if (!k.html.trim()) return falha('Escreva o conteúdo do e-mail antes de testar.')
  const [{ data: contato }, { data: campos }] = await Promise.all([
    s.db.from('em_contatos').select('nome,sobrenome,telefone,campos').eq('email', email).maybeSingle(),
    s.db.from('em_campos').select('id,variavel'),
  ])
  const pronto = montar({ ...k, assunto: `[Teste] ${k.assunto}` }, { email, nome: contato?.nome || s.colab.nome?.split(' ')[0] || '', sobrenome: contato?.sobrenome ?? '', telefone: contato?.telefone ?? '', campos: (contato?.campos as Record<string, string>) ?? {} }, (campos ?? []) as CampoVar[], null)
  const r = await enviarUm(pronto)
  if (!r.ok) return falha(`O provedor recusou o envio (${r.status}): ${r.erro}`)
  return { ok: true }
}

/** `quando` vazio envia agora; preenchido (AAAA-MM-DDTHH:MM, horário de Brasília) agenda. */
export async function enviarCampanha(id: number, quando: string): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { data: k } = await s.db.from('em_campanhas').select('assunto,html,listas,segmento_id,status').eq('id', id).maybeSingle()
  if (!k) return falha('Campanha não encontrada.')
  if (!['rascunho', 'agendada'].includes(k.status)) return falha('Esta campanha já saiu.')
  if (!k.assunto.trim()) return falha('Falta a linha de assunto.')
  if (!k.html.trim()) return falha('Falta o conteúdo do e-mail.')
  if (!k.listas?.length) return falha('Escolha pelo menos uma lista.')
  const conta = await s.db.rpc('em_destinatarios_contar', { p_listas: k.listas, p_segmento: k.segmento_id })
  if (conta.error) return falha('Não foi possível calcular os destinatários.')
  if (Number(conta.data) === 0) return falha('Nenhum contato ativo corresponde a esses destinatários.')

  if (quando) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(quando)) return falha('Data de agendamento inválida.')
    const em = new Date(`${quando}:00-03:00`)
    if (Number.isNaN(em.getTime()) || em.getTime() < Date.now() + 60_000) return falha('Escolha um horário no futuro.')
    const { error } = await s.db.from('em_campanhas').update({ status: 'agendada', agendada_para: em.toISOString(), atualizado_em: new Date().toISOString() }).eq('id', id)
    if (error) return falha('Não foi possível agendar.')
  } else {
    const { error } = await s.db.rpc('em_campanha_enfileirar', { p_id: id })
    if (error) return falha('Não foi possível iniciar o envio.')
  }
  revalidatePath('/email/campanhas')
  revalidatePath(`/email/campanhas/${id}`)
  return { ok: true, id, n: Number(conta.data) }
}

/** pausar · retomar · cancelar (agendada volta a rascunho; em envio, para de vez). */
export async function controlarCampanha(id: number, acao: 'pausar' | 'retomar' | 'cancelar'): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const de = acao === 'pausar' ? ['enviando'] : acao === 'retomar' ? ['pausada'] : ['agendada', 'enviando', 'pausada']
  const { data: k } = await s.db.from('em_campanhas').select('status').eq('id', id).maybeSingle()
  if (!k || !de.includes(k.status)) return falha('A campanha mudou de situação. Atualize a página.')
  const novo = acao === 'pausar' ? 'pausada' : acao === 'retomar' ? 'enviando' : k.status === 'agendada' ? 'rascunho' : 'cancelada'
  const { error } = await s.db.from('em_campanhas').update({ status: novo, erro: null, agendada_para: novo === 'rascunho' ? null : undefined, atualizado_em: new Date().toISOString() }).eq('id', id).eq('status', k.status)
  if (error) return falha('Não foi possível concluir.')
  revalidatePath('/email/campanhas')
  revalidatePath(`/email/campanhas/${id}`)
  return { ok: true }
}

export async function duplicarCampanha(id: number): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { data: k } = await s.db.from('em_campanhas').select('nome,assunto,pre_cabecalho,remetente_nome,remetente_email,responder_para,html,blocos,listas,segmento_id').eq('id', id).maybeSingle()
  if (!k) return falha('Campanha não encontrada.')
  const { data, error } = await s.db.from('em_campanhas').insert({ ...k, nome: `${k.nome} (cópia)`.slice(0, 160), criado_por: s.colab.email }).select('id').single()
  if (error) return falha('Não foi possível duplicar.')
  revalidatePath('/email/campanhas')
  return { ok: true, id: data.id as number }
}

export async function excluirCampanha(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { data, error } = await s.db.from('em_campanhas').delete().eq('id', id).in('status', ['rascunho', 'cancelada']).select('id')
  if (error) return falha('Não foi possível excluir.')
  if (!data?.length) return falha('Só rascunhos e campanhas canceladas podem ser excluídos.')
  revalidatePath('/email/campanhas')
  return { ok: true }
}

export async function salvarLimitesDeEnvio(d: Dados): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const porDia = Number(d.por_dia)
  const porMinuto = Number(d.por_minuto)
  if (!Number.isInteger(porDia) || porDia < 0 || porDia > 2_000_000) return falha('Limite diário inválido.')
  if (!Number.isInteger(porMinuto) || porMinuto < 1 || porMinuto > 5000) return falha('Limite por minuto inválido (1 a 5.000).')
  await gravarConfigEnvio(s.db, { ...(await lerConfigEnvio(s.db)), por_dia: porDia, por_minuto: porMinuto })
  revalidatePath('/email/campanhas')
  return { ok: true }
}

/** Autoriza o navegador a subir UMA imagem de e-mail e devolve o endereço público dela. */
export async function pedirUploadDeImagem(nome: string, tamanho: number): Promise<{ ok: true; caminho: string; token: string; url: string } | { ok: false; erro: string }> {
  const s = await entrar()
  if (s.erro !== undefined) return { ok: false, erro: s.erro }
  const ext = /\.(png|jpe?g|gif|webp)$/i.exec(typeof nome === 'string' ? nome : '')?.[1]?.toLowerCase()
  if (!ext) return { ok: false, erro: 'Use uma imagem PNG, JPG, GIF ou WebP.' }
  if (!Number.isFinite(tamanho) || tamanho <= 0 || tamanho > 5 * 1024 * 1024) return { ok: false, erro: 'A imagem precisa ter até 5 MB.' }
  const caminho = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`
  const { data, error } = await s.db.storage.from('email-imagens').createSignedUploadUrl(caminho)
  if (error || !data) return { ok: false, erro: 'Não foi possível preparar o envio da imagem.' }
  return { ok: true, caminho: data.path, token: data.token, url: s.db.storage.from('email-imagens').getPublicUrl(data.path).data.publicUrl }
}

/* ---------- automações ---------- */

export async function criarAutomacao(d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  if (!nome) return falha('Dê um nome à automação.')
  const { data, error } = await s.db.from('em_automacoes').insert({ nome }).select('id').single()
  if (error) return falha('Não foi possível criar.')
  revalidatePath('/email/automacoes')
  return { ok: true, id: data.id as number }
}

export async function salvarAutomacao(id: number, d: { nome: string; status: string; gatilhos: unknown; passos: unknown }): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  if (!nome) return falha('Dê um nome à automação.')
  const status = ['inativa', 'ensaio', 'ativa'].includes(d.status) ? d.status : 'inativa'
  const { data: atual } = await s.db.from('em_automacoes').select('status').eq('id', id).maybeSingle()
  if (!atual) return falha('Automação não encontrada.')
  // Ligar de verdade envia e-mail e altera contatos: só administradores.
  if (status === 'ativa' && atual.status !== 'ativa' && s.colab.papel !== 'admin') return falha('Só administradores podem ativar uma automação. Você pode salvar como Ensaio.')
  const g = normalizarGatilhos(d.gatilhos)
  if ('erro' in g) return falha(g.erro)
  const p = normalizarPassos(d.passos)
  if ('erro' in p) return falha(p.erro)
  if (status !== 'inativa' && !g.gatilhos.length) return falha('Adicione pelo menos um gatilho antes de ligar a automação.')

  const { error } = await s.db.from('em_automacoes').update({ nome, status, gatilhos: g.gatilhos, passos: p.passos, atualizado_em: new Date().toISOString() }).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  // O índice de gatilhos é o que faz os eventos nascerem: só existe com a automação ligada.
  await s.db.from('em_automacao_gatilhos').delete().eq('automacao_id', id)
  if (status !== 'inativa' && g.gatilhos.length) {
    const unicos = [...new Map(g.gatilhos.map((x) => [`${x.tipo}:${x.alvo}`, { automacao_id: id, tipo: x.tipo, alvo: x.alvo }])).values()]
    const r = await s.db.from('em_automacao_gatilhos').insert(unicos)
    if (r.error) return falha('A automação foi salva, mas os gatilhos não foram ligados. Salve de novo.')
  }
  revalidatePath('/email/automacoes')
  revalidatePath(`/email/automacoes/${id}`)
  return { ok: true, id }
}

export async function excluirAutomacao(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_automacoes').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/automacoes')
  return { ok: true }
}

export async function duplicarAutomacao(id: number): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { data: a } = await s.db.from('em_automacoes').select('nome,gatilhos,passos').eq('id', id).maybeSingle()
  if (!a) return falha('Automação não encontrada.')
  const { data, error } = await s.db.from('em_automacoes').insert({ nome: `${a.nome} (cópia)`.slice(0, 160), gatilhos: a.gatilhos, passos: a.passos }).select('id').single()
  if (error) return falha('Não foi possível duplicar.')
  revalidatePath('/email/automacoes')
  return { ok: true, id: data.id as number }
}

/** Coloca um contato na automação à mão (como "Adicionar contato" da ActiveCampaign). */
export async function entrarNaAutomacao(id: number, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const email = limpo(d.email, 254).toLowerCase()
  const [{ data: a }, { data: c }] = await Promise.all([
    s.db.from('em_automacoes').select('id,status,gatilhos,passos').eq('id', id).maybeSingle(),
    s.db.from('em_contatos').select('id').eq('email', email).maybeSingle(),
  ])
  if (!a) return falha('Automação não encontrada.')
  if (!c) return falha('Não há contato com esse e-mail.')
  if (a.status === 'inativa') return falha('Ligue a automação (Ensaio ou Ativa) antes de adicionar contatos.')
  const entrou = await criarExecucao(s.db, a as Parameters<typeof criarExecucao>[1], c.id as number, { tipo: 'tag', alvo: 0, vezes: 'varias' })
  if (!entrou) return falha('Este contato já está dentro desta automação.')
  revalidatePath(`/email/automacoes/${id}`)
  return { ok: true }
}

export async function encerrarExecucao(execucao: number): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { data, error } = await s.db.from('em_execucoes').update({ status: 'encerrada', terminou_em: new Date().toISOString() }).eq('id', execucao).eq('status', 'ativa').select('automacao_id')
  if (error || !data?.length) return falha('Não foi possível encerrar.')
  revalidatePath(`/email/automacoes/${data[0].automacao_id}`)
  return { ok: true }
}

/* ---------- integrações ---------- */

export async function criarChaveDeApi(d: Dados): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 120)
  if (!nome) return falha('Diga para que serve a chave (ex.: Make, Clint).')
  const chave = `hub_${randomBytes(24).toString('base64url')}`
  const { error } = await s.db.from('em_api_chaves').insert({ nome, prefixo: chave.slice(0, 10), hash: createHash('sha256').update(chave).digest('hex'), criado_por: s.colab.email })
  if (error) return falha('Não foi possível criar a chave.')
  revalidatePath('/email/integracoes')
  return { ok: true, texto: chave }
}

export async function revogarChaveDeApi(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_api_chaves').delete().eq('id', id)
  if (error) return falha('Não foi possível revogar.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

export async function salvarWebhook(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  const url = limpo(d.url, 2000)
  if (!nome) return falha('Dê um nome ao webhook.')
  if (!urlSegura(url)) return falha('O endereço precisa ser público e começar com https://')
  const status = ['inativo', 'ensaio', 'ativo'].includes(d.status) ? d.status : 'inativo'
  if (status === 'ativo' && s.colab.papel !== 'admin') return falha('Só administradores podem ativar um webhook. Você pode salvar como Ensaio.')
  const eventos = d.evento === 'unsubscribe' ? ['unsubscribe'] : d.evento === 'ambos' ? ['subscribe', 'unsubscribe'] : ['subscribe']
  const linha = { nome, url, eventos, lista_id: /^\d+$/.test(d.lista ?? '') ? Number(d.lista) : null, status, atualizado_em: new Date().toISOString() }
  const { error } = id == null ? await s.db.from('em_webhooks').insert(linha) : await s.db.from('em_webhooks').update(linha).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

export async function excluirWebhook(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_webhooks').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

export async function salvarPlanilha(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  const planilha = idDaPlanilha(limpo(d.endereco, 500))
  if (!nome) return falha('Dê um nome à sincronização.')
  if (!planilha) return falha('Cole o endereço da planilha do Google (docs.google.com/spreadsheets/d/...).')
  const tags = await prepararTags(limpo(d.tags, 1000).split(',').map((t) => t.trim()).filter(Boolean))
  if (!tags.ok) return falha(tags.erro)
  // Na edição, tags em branco mantêm as que já estavam.
  const linha = { nome, planilha_id: planilha, aba: limpo(d.aba, 100), listas: /^\d+$/.test(d.lista ?? '') ? [Number(d.lista)] : [], ...(id == null || tags.ids.length ? { tags: tags.ids } : {}), atualizar: d.atualizar !== 'nao', ativo: d.ativo !== 'nao' }
  const { error } = id == null ? await s.db.from('em_planilhas').insert(linha) : await s.db.from('em_planilhas').update(linha).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

export async function excluirPlanilha(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_planilhas').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

/** Lê a planilha inteira agora, sem esperar a próxima hora. */
export async function sincronizarPlanilhaAgora(id: number): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const r = await sincronizarPlanilhas(s.db, 40_000, id, true)
  revalidatePath('/email/integracoes')
  if (r.motivo === 'sem conta de serviço') return falha('Falta cadastrar a conta de serviço do Google na Vercel.')
  if (r.motivo !== 'ok') return falha(r.motivo)
  const { data } = await s.db.from('em_planilhas').select('erro').eq('id', id).maybeSingle()
  return data?.erro ? falha(data.erro) : { ok: true }
}

export async function salvarRegraHotmart(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  if (!nome) return falha('Dê um nome à regra.')
  if (!EVENTOS_HOTMART.some((e) => e.valor === d.evento)) return falha('Escolha o evento da Hotmart.')
  const status = ['inativo', 'ensaio', 'ativo'].includes(d.status) ? d.status : 'inativo'
  if (status === 'ativo' && s.colab.papel !== 'admin') return falha('Só administradores podem ativar uma regra. Você pode salvar como Ensaio.')
  const tags = await prepararTags(limpo(d.tags, 1000).split(',').map((t) => t.trim()).filter(Boolean))
  if (!tags.ok) return falha(tags.erro)
  const lista = /^\d+$/.test(d.lista ?? '') ? Number(d.lista) : null
  if (!lista && !tags.ids.length && id == null) return falha('Escolha uma lista ou informe pelo menos uma tag.')
  const linha = { nome, evento: d.evento, produto_id: limpo(d.produto, 40), lista_id: lista, ...(id == null || tags.ids.length ? { tags: tags.ids } : {}), status }
  const { error } = id == null ? await s.db.from('em_regras_hotmart').insert(linha) : await s.db.from('em_regras_hotmart').update(linha).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

export async function excluirRegraHotmart(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_regras_hotmart').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

/** Teste de um e-mail que ainda não foi salvo (passo de automação): manda só para o endereço informado. */
export async function enviarTesteAvulso(m: { assunto: string; pre_cabecalho: string; html: string; remetente_nome: string; remetente_email: string }, para: string): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const email = limpo(para, 254).toLowerCase()
  if (!EMAIL.test(email)) return falha('Informe um e-mail válido para o teste.')
  const remetente = limpo(m.remetente_email, 254).toLowerCase()
  if (!EMAIL.test(remetente)) return falha('O e-mail do remetente não é válido.')
  const html = typeof m.html === 'string' ? m.html.slice(0, 400_000) : ''
  if (!html.trim()) return falha('Escreva o conteúdo do e-mail antes de testar.')
  const [{ data: contato }, { data: campos }] = await Promise.all([
    s.db.from('em_contatos').select('nome,sobrenome,telefone,campos').eq('email', email).maybeSingle(),
    s.db.from('em_campos').select('id,variavel'),
  ])
  const pronto = montar({ assunto: `[Teste] ${limpo(m.assunto, 300)}`, pre_cabecalho: limpo(m.pre_cabecalho, 300), html, remetente_nome: limpo(m.remetente_nome, 120), remetente_email: remetente, responder_para: '' },
    { email, nome: contato?.nome || s.colab.nome?.split(' ')[0] || '', sobrenome: contato?.sobrenome ?? '', telefone: contato?.telefone ?? '', campos: (contato?.campos as Record<string, string>) ?? {} }, (campos ?? []) as CampoVar[], null)
  const r = await enviarUm(pronto)
  if (!r.ok) return falha(`O provedor recusou o envio (${r.status}): ${r.erro}`)
  return { ok: true }
}

/* ---------- modelos de e-mail ---------- */

export async function salvarModelo(nomeBruto: string, htmlBruto: string, blocosBrutos: unknown): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(nomeBruto, 120)
  if (!nome) return falha('Dê um nome ao modelo.')
  const blocos = blocosBrutos == null ? null : normalizarBlocos(blocosBrutos)
  const html = blocos ? blocosParaHtml(blocos) : typeof htmlBruto === 'string' ? htmlBruto.slice(0, 400_000) : ''
  if (!html.trim()) return falha('O e-mail está vazio.')
  const { data, error } = await s.db.from('em_modelos').insert({ nome, html, blocos, criado_por: s.colab.email }).select('id').single()
  if (error) return falha('Não foi possível salvar o modelo.')
  return { ok: true, id: data.id as number }
}

export async function carregarModelo(id: number): Promise<{ ok: true; html: string; blocos: unknown } | { ok: false; erro: string }> {
  const s = await entrar()
  if (s.erro !== undefined) return { ok: false, erro: s.erro }
  const { data } = await s.db.from('em_modelos').select('html,blocos').eq('id', id).maybeSingle()
  if (!data) return { ok: false, erro: 'Modelo não encontrado.' }
  return { ok: true, html: data.html as string, blocos: data.blocos }
}

export async function excluirModelo(id: number): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_modelos').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir o modelo.')
  return { ok: true }
}

/* ---------- formulários ---------- */

export async function salvarFormulario(id: number | null, d: Dados): Promise<Resposta> {
  const s = await entrar()
  if (s.erro !== undefined) return falha(s.erro)
  const nome = limpo(d.nome, 160)
  if (!nome) return falha('Dê um nome ao formulário.')
  const depois = limpo(d.depois, 2000)
  if (depois && !/^https:\/\/[^\s]+$/i.test(depois)) return falha('A página depois do envio precisa começar com https://')
  const tags = await prepararTags(limpo(d.tags, 1000).split(',').map((t) => t.trim()).filter(Boolean))
  if (!tags.ok) return falha(tags.erro)
  const lista = /^\d+$/.test(d.lista ?? '') ? Number(d.lista) : null
  if (!lista && !tags.ids.length && id == null) return falha('Escolha uma lista ou informe pelo menos uma tag.')
  const linha = { nome, campos: ['email', 'nome_email', 'nome_email_telefone'].includes(d.campos) ? d.campos : 'nome_email', lista_id: lista, ...(id == null || tags.ids.length ? { tags: tags.ids } : {}), depois, botao: limpo(d.botao, 60) || 'Enviar', ativo: d.ativo !== 'nao' }
  const { error } = id == null ? await s.db.from('em_formularios').insert(linha) : await s.db.from('em_formularios').update(linha).eq('id', id)
  if (error) return falha('Não foi possível salvar.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}

export async function excluirFormulario(id: number): Promise<Resposta> {
  const s = await entrar(true)
  if (s.erro !== undefined) return falha(s.erro)
  const { error } = await s.db.from('em_formularios').delete().eq('id', id)
  if (error) return falha('Não foi possível excluir.')
  revalidatePath('/email/integracoes')
  return { ok: true }
}
