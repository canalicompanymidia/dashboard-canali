import { createHmac } from 'node:crypto'
import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Avisos do Resend sobre devolução (bounce) e reclamação de spam.
 *   RESEND_WEBHOOK_SECRET   segredo do webhook (começa com whsec_)
 * A assinatura segue o padrão Svix: HMAC-SHA256 de "id.timestamp.corpo".
 */
export async function POST(request: Request) {
  const segredo = process.env.RESEND_WEBHOOK_SECRET
  if (!segredo) return NextResponse.json({ ok: false, error: 'Webhook não configurado.' }, { status: 503 })
  const corpo = await request.text()
  const id = request.headers.get('svix-id') ?? ''
  const ts = request.headers.get('svix-timestamp') ?? ''
  const assinaturas = (request.headers.get('svix-signature') ?? '').split(' ').map((s) => s.split(',')[1]).filter(Boolean)
  const esperada = createHmac('sha256', Buffer.from(segredo.replace(/^whsec_/, ''), 'base64')).update(`${id}.${ts}.${corpo}`).digest('base64')
  const recente = Math.abs(Date.now() / 1000 - Number(ts)) < 300
  if (!id || !recente || !assinaturas.some((a) => safeCompare(a, esperada))) return NextResponse.json({ ok: false, error: 'Assinatura inválida.' }, { status: 401 })

  let evento: { type?: string; data?: { email_id?: string; bounce?: { type?: string } } }
  try { evento = JSON.parse(corpo) } catch { return NextResponse.json({ ok: false }, { status: 400 }) }
  const db = getSupabaseAdminClient()
  const emailId = evento.data?.email_id
  if (!db || !emailId) return NextResponse.json({ ok: true, ignorado: true })

  // Só a devolução definitiva bloqueia; caixa cheia ou falha temporária não.
  const definitiva = evento.type === 'email.bounced' && (evento.data?.bounce?.type ?? 'Permanent') === 'Permanent'
  const tipo = evento.type === 'email.complained' ? 'reclamacao' : definitiva ? 'bounce' : null
  if (!tipo) return NextResponse.json({ ok: true, ignorado: true })
  const { data } = await db.rpc('em_registrar_rejeicao', { p_provedor_id: emailId, p_tipo: tipo })
  return NextResponse.json({ ok: true, registrado: data === true })
}
