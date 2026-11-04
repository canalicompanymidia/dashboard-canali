'use server'

import { after } from 'next/server'
import { z } from 'zod'

import { getColaborador, type Colaborador } from '@/lib/auth'
import { getSupabaseAdminClient } from '@/lib/supabase/server'
import { contarChat, ehMembro, getConversas, getMensagens, getReacoes } from '@/lib/tasks/chat'
import { avisarMensagemIndividual } from '@/lib/tasks/avisos-externos'
import { getPessoas } from '@/lib/tasks/data'
import { primeiraMensagem, uuid } from '@/lib/tasks/schemas'
import { EMOJIS_REACAO, type ConversaResumo, type MensagemChat, type ReacaoChat, type Resultado } from '@/lib/tasks/types'

/*
 * Chat do Tasks. Toda ação confere a sessão e, quando mexe numa conversa,
 * que a pessoa é membro dela. As tabelas não têm policy: só este código,
 * com a service_role, lê e grava.
 */

type SupabaseAdmin = NonNullable<ReturnType<typeof getSupabaseAdminClient>>

function falha<T = null>(message: string): Resultado<T> {
  return { ok: false, message }
}

function sucesso<T>(data: T): Resultado<T> {
  return { ok: true, data }
}

async function autenticar(): Promise<{ colab: Colaborador; supabase: SupabaseAdmin } | { erro: string }> {
  const colab = await getColaborador()
  if (!colab) return { erro: 'Sua sessão expirou. Entre novamente.' }
  const supabase = getSupabaseAdminClient()
  if (!supabase) return { erro: 'O banco do Hub não está configurado.' }
  return { colab, supabase }
}

/** Só e-mails de colaboradores ativos entram numa conversa. */
async function filtrarColaboradores(emails: string[]): Promise<string[]> {
  const ativos = new Set((await getPessoas()).map((p) => p.email))
  return [...new Set(emails.map((e) => e.trim().toLowerCase()))].filter((e) => ativos.has(e))
}

const emails = z.array(z.string().email({ message: 'E-mail inválido.' })).max(50)

const abrirSchema = z.object({
  emails: emails.min(1, { message: 'Escolha pelo menos uma pessoa.' }),
  nome: z.string().trim().max(80, { message: 'Nome com no máximo 80 caracteres.' }).optional(),
})

const enviarSchema = z.object({
  conversaId: uuid,
  texto: z
    .string()
    .trim()
    .min(1, { message: 'Escreva uma mensagem.' })
    .max(4000, { message: 'Mensagem com no máximo 4.000 caracteres.' }),
})

const grupoSchema = z.object({
  conversaId: uuid,
  nome: z.string().trim().min(1, { message: 'Dê um nome ao grupo.' }).max(80).optional(),
  adicionar: emails.optional(),
})

const paginaSchema = z.object({
  conversaId: uuid,
  antes: z.string().datetime({ offset: true }).optional(),
  depois: z.string().datetime({ offset: true }).optional(),
})

export async function carregarConversas(): Promise<Resultado<ConversaResumo[]>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  return sucesso(await getConversas(ctx.colab.email))
}

export async function contarChatNaoLidas(): Promise<Resultado<number>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  return sucesso(await contarChat(ctx.colab.email))
}

export async function carregarMensagens(
  input: unknown,
): Promise<Resultado<{ mensagens: MensagemChat[]; temMais: boolean }>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = paginaSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))
  const { conversaId, antes, depois } = parsed.data
  if (!(await ehMembro(conversaId, ctx.colab.email))) return falha('Conversa não encontrada.')
  return sucesso(await getMensagens(conversaId, { antes, depois }))
}

/**
 * Abre uma conversa. Com uma pessoa só, é a conversa individual (a mesma
 * de antes, se já existir). Com mais, cria um grupo.
 */
export async function abrirConversa(input: unknown): Promise<Resultado<{ id: string }>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = abrirSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))

  const eu = ctx.colab.email
  const outros = (await filtrarColaboradores(parsed.data.emails)).filter((e) => e !== eu)
  if (outros.length === 0) return falha('Escolha pelo menos uma pessoa do time.')

  if (outros.length === 1) {
    const chave = [eu, outros[0]].sort().join('|')
    const { data: existe } = await ctx.supabase.from('tarefas_chat_conversas').select('id').eq('dm_chave', chave).maybeSingle()
    if (existe) return sucesso({ id: existe.id as string })

    const { data: nova, error } = await ctx.supabase
      .from('tarefas_chat_conversas')
      .insert({ tipo: 'dm', dm_chave: chave, criado_por: eu })
      .select('id')
      .single()
    if (error || !nova) {
      // Duas pessoas abriram ao mesmo tempo: a outra criou primeiro.
      const { data: corrida } = await ctx.supabase.from('tarefas_chat_conversas').select('id').eq('dm_chave', chave).maybeSingle()
      if (corrida) return sucesso({ id: corrida.id as string })
      return falha(`Erro ao abrir a conversa: ${error?.message ?? 'sem resposta'}`)
    }
    const { error: erroMembros } = await ctx.supabase
      .from('tarefas_chat_membros')
      .insert([eu, outros[0]].map((email) => ({ conversa_id: nova.id, email })))
    if (erroMembros) return falha(`Erro ao abrir a conversa: ${erroMembros.message}`)
    return sucesso({ id: nova.id as string })
  }

  const nome = parsed.data.nome?.trim()
  if (!nome) return falha('Dê um nome ao grupo.')
  const { data: grupo, error } = await ctx.supabase
    .from('tarefas_chat_conversas')
    .insert({ tipo: 'grupo', nome, criado_por: eu })
    .select('id')
    .single()
  if (error || !grupo) return falha(`Erro ao criar o grupo: ${error?.message ?? 'sem resposta'}`)
  const { error: erroMembros } = await ctx.supabase
    .from('tarefas_chat_membros')
    .insert([eu, ...outros].map((email) => ({ conversa_id: grupo.id, email })))
  if (erroMembros) return falha(`Erro ao criar o grupo: ${erroMembros.message}`)
  return sucesso({ id: grupo.id as string })
}

export async function enviarMensagem(input: unknown): Promise<Resultado<MensagemChat>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = enviarSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))
  const { conversaId, texto } = parsed.data
  if (!(await ehMembro(conversaId, ctx.colab.email))) return falha('Conversa não encontrada.')

  const { data, error } = await ctx.supabase
    .from('tarefas_chat_mensagens')
    .insert({ conversa_id: conversaId, autor: ctx.colab.email, texto })
    .select('id, autor, texto, created_at')
    .single()
  if (error || !data) return falha(`Erro ao enviar: ${error?.message ?? 'sem resposta'}`)

  const em = data.created_at as string
  await Promise.all([
    ctx.supabase.from('tarefas_chat_conversas').update({ ultima_em: em }).eq('id', conversaId),
    ctx.supabase.from('tarefas_chat_membros').update({ lida_ate: em }).match({ conversa_id: conversaId, email: ctx.colab.email }),
  ])

  // Conversa individual: push na hora para a outra pessoa (o e-mail só
  // sai se a mensagem ficar 10 min sem ser lida).
  const autor = ctx.colab.email
  after(async () => {
    try {
      const { data: conversa } = await ctx.supabase.from('tarefas_chat_conversas').select('tipo').eq('id', conversaId).maybeSingle()
      if (conversa?.tipo !== 'dm') return
      const { data: membros } = await ctx.supabase.from('tarefas_chat_membros').select('email').eq('conversa_id', conversaId)
      const outro = (membros ?? []).map((m) => m.email as string).find((e) => e !== autor)
      if (outro) await avisarMensagemIndividual({ conversaId, para: outro, autor, texto })
    } catch (e) {
      console.error('[chat] push de mensagem falhou:', e)
    }
  })
  return sucesso(data as MensagemChat)
}

export async function marcarConversaLida(conversaId: unknown): Promise<Resultado> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = uuid.safeParse(conversaId)
  if (!parsed.success) return falha('Conversa inválida.')
  const { error } = await ctx.supabase
    .from('tarefas_chat_membros')
    .update({ lida_ate: new Date().toISOString() })
    .match({ conversa_id: parsed.data, email: ctx.colab.email })
  if (error) return falha(`Erro ao marcar como lida: ${error.message}`)
  return sucesso(null)
}

/** Renomeia o grupo e/ou adiciona pessoas. Qualquer membro pode. */
export async function editarGrupo(input: unknown): Promise<Resultado> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = grupoSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))
  const { conversaId, nome, adicionar } = parsed.data
  if (!(await ehMembro(conversaId, ctx.colab.email))) return falha('Conversa não encontrada.')

  const { data: conversa } = await ctx.supabase.from('tarefas_chat_conversas').select('tipo').eq('id', conversaId).maybeSingle()
  if (conversa?.tipo !== 'grupo') return falha('Só grupos podem ser editados.')

  if (nome) {
    const { error } = await ctx.supabase.from('tarefas_chat_conversas').update({ nome }).eq('id', conversaId)
    if (error) return falha(`Erro ao renomear: ${error.message}`)
  }
  if (adicionar && adicionar.length > 0) {
    const novos = await filtrarColaboradores(adicionar)
    if (novos.length > 0) {
      const { error } = await ctx.supabase
        .from('tarefas_chat_membros')
        .upsert(novos.map((email) => ({ conversa_id: conversaId, email })), { onConflict: 'conversa_id,email', ignoreDuplicates: true })
      if (error) return falha(`Erro ao adicionar: ${error.message}`)
    }
  }
  return sucesso(null)
}

/** Sai do grupo. O último a sair apaga o grupo e as mensagens. */
export async function sairDoGrupo(conversaId: unknown): Promise<Resultado> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = uuid.safeParse(conversaId)
  if (!parsed.success) return falha('Conversa inválida.')
  const id = parsed.data

  const { data: conversa } = await ctx.supabase.from('tarefas_chat_conversas').select('tipo').eq('id', id).maybeSingle()
  if (!conversa || !(await ehMembro(id, ctx.colab.email))) return falha('Conversa não encontrada.')
  if (conversa.tipo !== 'grupo') return falha('Só é possível sair de grupos.')

  const { error } = await ctx.supabase.from('tarefas_chat_membros').delete().match({ conversa_id: id, email: ctx.colab.email })
  if (error) return falha(`Erro ao sair: ${error.message}`)

  const { count } = await ctx.supabase.from('tarefas_chat_membros').select('email', { count: 'exact', head: true }).eq('conversa_id', id)
  if (!count) await ctx.supabase.from('tarefas_chat_conversas').delete().eq('id', id)
  return sucesso(null)
}

const reagirSchema = z.object({
  mensagemId: uuid,
  emoji: z.enum(EMOJIS_REACAO, { message: 'Reação inválida.' }),
})

/**
 * Reage a uma mensagem. Uma reação por pessoa: outro emoji troca, o mesmo
 * emoji remove. Devolve as reações da mensagem já atualizadas.
 */
export async function reagir(input: unknown): Promise<Resultado<ReacaoChat[]>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = reagirSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))
  const { mensagemId, emoji } = parsed.data
  const eu = ctx.colab.email

  const { data: mensagem } = await ctx.supabase.from('tarefas_chat_mensagens').select('conversa_id').eq('id', mensagemId).maybeSingle()
  if (!mensagem || !(await ehMembro(mensagem.conversa_id as string, eu))) return falha('Mensagem não encontrada.')

  const chave = { mensagem_id: mensagemId, email: eu }
  const { data: atual } = await ctx.supabase.from('tarefas_chat_reacoes').select('emoji').match(chave).maybeSingle()
  const { error } =
    atual?.emoji === emoji
      ? await ctx.supabase.from('tarefas_chat_reacoes').delete().match(chave)
      : await ctx.supabase
          .from('tarefas_chat_reacoes')
          .upsert({ ...chave, emoji, created_at: new Date().toISOString() }, { onConflict: 'mensagem_id,email' })
  if (error) return falha(`Erro ao reagir: ${error.message}`)

  return sucesso((await getReacoes([mensagemId])).get(mensagemId) ?? [])
}

const reacoesSchema = z.object({ conversaId: uuid, ids: z.array(uuid).max(300) })

/** Reações atuais das mensagens que estão na tela (para ver as dos outros). */
export async function carregarReacoes(input: unknown): Promise<Resultado<Record<string, ReacaoChat[]>>> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = reacoesSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))
  const { conversaId, ids } = parsed.data
  if (!(await ehMembro(conversaId, ctx.colab.email))) return falha('Conversa não encontrada.')

  // Só mensagens desta conversa: ids de outra conversa são ignorados.
  const { data: daConversa } = await ctx.supabase
    .from('tarefas_chat_mensagens')
    .select('id')
    .eq('conversa_id', conversaId)
    .in('id', ids)
  const validos = (daConversa ?? []).map((m) => m.id as string)
  const mapa = await getReacoes(validos)
  return sucesso(Object.fromEntries(validos.map((id) => [id, mapa.get(id) ?? []])))
}

const silenciarSchema = z.object({ conversaId: uuid, silenciado: z.boolean() })

/** Silencia ou reativa um grupo só para quem pediu. Conversa individual não pode. */
export async function silenciarGrupo(input: unknown): Promise<Resultado> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = silenciarSchema.safeParse(input)
  if (!parsed.success) return falha(primeiraMensagem(parsed.error))
  const { conversaId, silenciado } = parsed.data

  const { data: conversa } = await ctx.supabase.from('tarefas_chat_conversas').select('tipo').eq('id', conversaId).maybeSingle()
  if (!conversa || !(await ehMembro(conversaId, ctx.colab.email))) return falha('Conversa não encontrada.')
  if (conversa.tipo !== 'grupo') return falha('Só grupos podem ser silenciados.')

  const { error } = await ctx.supabase
    .from('tarefas_chat_membros')
    .update({ silenciado })
    .match({ conversa_id: conversaId, email: ctx.colab.email })
  if (error) return falha(`Erro ao silenciar: ${error.message}`)
  return sucesso(null)
}

const assinaturaSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
})

/** Guarda a inscrição de push deste aparelho para a pessoa logada. */
export async function salvarAssinaturaPush(input: unknown): Promise<Resultado> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = assinaturaSchema.safeParse(input)
  if (!parsed.success) return falha('Inscrição de notificação inválida.')
  // Só serviços de push conhecidos: o servidor faz POST para esse endereço.
  const host = new URL(parsed.data.endpoint).hostname
  const permitido = [/\.googleapis\.com$/, /\.push\.apple\.com$/, /\.mozilla\.com$/, /\.mozaws\.net$/, /\.notify\.windows\.com$/].some((r) => r.test(host))
  if (!permitido || !parsed.data.endpoint.startsWith('https://')) return falha('Serviço de notificação não reconhecido.')

  const { error } = await ctx.supabase.from('tarefas_push_assinaturas').upsert(
    { endpoint: parsed.data.endpoint, email: ctx.colab.email, p256dh: parsed.data.keys.p256dh, auth: parsed.data.keys.auth },
    { onConflict: 'endpoint' },
  )
  if (error) return falha(`Erro ao ativar notificações: ${error.message}`)
  return sucesso(null)
}

/** Esquece a inscrição deste aparelho (a pessoa desligou os avisos). */
export async function removerAssinaturaPush(endpoint: unknown): Promise<Resultado> {
  const ctx = await autenticar()
  if ('erro' in ctx) return falha(ctx.erro)
  const parsed = z.string().url().max(1000).safeParse(endpoint)
  if (!parsed.success) return falha('Inscrição inválida.')
  await ctx.supabase.from('tarefas_push_assinaturas').delete().match({ endpoint: parsed.data, email: ctx.colab.email })
  return sucesso(null)
}
