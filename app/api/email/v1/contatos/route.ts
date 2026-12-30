import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'

import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * API de entrada do E-mail Marketing.
 *
 *   Authorization: Bearer <chave criada em E-mail › Integrações>
 *
 *   POST /api/email/v1/contatos
 *     { "email": "...", "nome": "", "sobrenome": "", "telefone": "",
 *       "campos": { "VARIAVEL_DO_CAMPO": "valor" },
 *       "tags": ["nome da tag"], "remover_tags": ["nome"], "listas": [id] }
 *     Cria ou atualiza o contato. Valor em branco não apaga o que já existe.
 *     E-mail bloqueado (descadastrado ou devolvido) não entra em lista.
 *
 *   GET /api/email/v1/contatos?email=...
 */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '')
const erro = (status: number, mensagem: string) => NextResponse.json({ ok: false, erro: mensagem }, { status })

async function autenticar(request: Request) {
  const chave = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!chave || !chave.startsWith('hub_')) return { resposta: erro(401, 'Chave de API ausente ou inválida.') }
  const db = getSupabaseAdminClient()
  if (!db) return { resposta: erro(500, 'Banco não configurado.') }
  const hash = createHash('sha256').update(chave).digest('hex')
  const { data } = await db.from('em_api_chaves').select('id').eq('hash', hash).eq('ativo', true).maybeSingle()
  if (!data) return { resposta: erro(401, 'Chave de API ausente ou inválida.') }
  await db.from('em_api_chaves').update({ ultimo_uso: new Date().toISOString() }).eq('id', data.id)
  return { db }
}

export async function GET(request: Request) {
  const a = await autenticar(request)
  if (!a.db) return a.resposta
  const email = (new URL(request.url).searchParams.get('email') ?? '').trim().toLowerCase()
  if (!EMAIL.test(email)) return erro(400, 'Informe ?email=')
  const { data: c } = await a.db.from('em_contatos').select('id,email,nome,sobrenome,telefone,campos,criado_em').eq('email', email).maybeSingle()
  if (!c) return erro(404, 'Contato não encontrado.')
  const [tags, listas] = await Promise.all([
    a.db.from('em_contato_tag').select('em_tags(nome)').eq('contato_id', c.id),
    a.db.from('em_contato_lista').select('lista_id,status').eq('contato_id', c.id),
  ])
  return NextResponse.json({ ok: true, contato: { ...c, tags: ((tags.data ?? []) as unknown as { em_tags: { nome: string } | null }[]).map((t) => t.em_tags?.nome).filter(Boolean), listas: listas.data ?? [] } })
}

export async function POST(request: Request) {
  const a = await autenticar(request)
  if (!a.db) return a.resposta
  const db = a.db
  let b: Record<string, unknown>
  try { b = (await request.json()) as Record<string, unknown> } catch { return erro(400, 'O corpo precisa ser JSON.') }
  const email = txt(b.email, 254).toLowerCase()
  if (!EMAIL.test(email)) return erro(400, 'Campo "email" ausente ou inválido.')

  // Campos personalizados chegam pelo nome da variável (ou pelo id).
  const { data: definidos } = await db.from('em_campos').select('id,variavel')
  const porVariavel = new Map((definidos ?? []).map((c) => [String(c.variavel).toUpperCase(), String(c.id)]))
  const ids = new Set((definidos ?? []).map((c) => String(c.id)))
  const campos: Record<string, string> = {}
  const ignorados: string[] = []
  for (const [k, v] of Object.entries((b.campos && typeof b.campos === 'object' ? b.campos : {}) as Record<string, unknown>)) {
    const id = porVariavel.get(k.replace(/%/g, '').toUpperCase()) ?? (ids.has(k) ? k : null)
    const valor = txt(v, 5000)
    if (!id) ignorados.push(k)
    else if (valor) campos[id] = valor
  }

  const { data: existente } = await db.from('em_contatos').select('id,nome,sobrenome,telefone,campos').eq('email', email).maybeSingle()
  const dados = { nome: txt(b.nome, 120), sobrenome: txt(b.sobrenome, 120), telefone: txt(b.telefone, 40) }
  let id: number
  if (existente) {
    id = existente.id as number
    const { error } = await db.from('em_contatos').update({
      nome: dados.nome || existente.nome, sobrenome: dados.sobrenome || existente.sobrenome, telefone: dados.telefone || existente.telefone,
      campos: { ...((existente.campos as Record<string, string>) ?? {}), ...campos }, atualizado_em: new Date().toISOString(),
    }).eq('id', id)
    if (error) return erro(500, 'Não foi possível atualizar o contato.')
  } else {
    const { data, error } = await db.from('em_contatos').insert({ email, ...dados, campos }).select('id').single()
    if (error || !data) return erro(500, 'Não foi possível criar o contato.')
    id = data.id as number
  }

  const nomes = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => txt(x, 120)).filter(Boolean))].slice(0, 50) : [])
  for (const nome of nomes(b.tags)) {
    let { data: tag } = await db.from('em_tags').select('id').ilike('nome', nome.replace(/[%_\\]/g, '\\$&')).limit(1).maybeSingle()
    if (!tag) tag = (await db.from('em_tags').insert({ nome }).select('id').single()).data
    if (tag) await db.from('em_contato_tag').upsert({ contato_id: id, tag_id: tag.id }, { onConflict: 'contato_id,tag_id', ignoreDuplicates: true })
  }
  for (const nome of nomes(b.remover_tags)) {
    const { data: tag } = await db.from('em_tags').select('id').ilike('nome', nome.replace(/[%_\\]/g, '\\$&')).limit(1).maybeSingle()
    if (tag) await db.from('em_contato_tag').delete().eq('contato_id', id).eq('tag_id', tag.id)
  }

  const { count: bloqueado } = await db.from('em_bloqueios').select('email', { count: 'exact', head: true }).eq('email', email)
  const listas = Array.isArray(b.listas) ? [...new Set(b.listas.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50) : []
  if (listas.length && !bloqueado) {
    const { data: validas } = await db.from('em_listas').select('id').in('id', listas)
    // Quem cancelou a inscrição naquela lista não é reinscrito.
    if (validas?.length) await db.from('em_contato_lista').upsert(validas.map((l) => ({ contato_id: id, lista_id: l.id, status: 1, origem: 'API' })), { onConflict: 'contato_id,lista_id', ignoreDuplicates: true })
  }
  return NextResponse.json({ ok: true, id, criado: !existente, bloqueado: Boolean(bloqueado), ...(ignorados.length ? { campos_ignorados: ignorados } : {}) })
}
