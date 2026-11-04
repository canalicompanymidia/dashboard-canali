import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { getSupabaseAdminClient } from '@/lib/supabase/server'
import { emailMensagemNaoLida } from '@/lib/tasks/avisos-externos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * E-mail de "mensagem não lida" do chat. O Vercel Cron chama a cada
 * 5 minutos: conversa individual com mensagem não lida há mais de
 * 10 minutos, e que ainda não gerou e-mail, recebe um (só um por leva).
 *
 * Protegido por CRON_SECRET, que o Vercel Cron envia em
 * `Authorization: Bearer <CRON_SECRET>`.
 */
function autorizado(request: Request): boolean {
  const esperado = process.env.CRON_SECRET
  if (!esperado) return false
  const header = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  return Boolean(header && safeCompare(header, esperado))
}

export async function GET(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 })
  const supabase = getSupabaseAdminClient()
  if (!supabase) return NextResponse.json({ ok: false, error: 'Banco não configurado.' }, { status: 500 })

  const { data, error } = await supabase.rpc('chat_pendentes_email', { p_minutos: 10 })
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })

  const pendentes = (data ?? []) as {
    conversa_id: string
    email: string
    nao_lidas: number
    ultima_em: string
    ultimo_autor: string
    ultimo_texto: string
  }[]

  let enviados = 0
  for (const p of pendentes) {
    const ok = await emailMensagemNaoLida({
      conversaId: p.conversa_id,
      para: p.email,
      autor: p.ultimo_autor,
      texto: p.ultimo_texto,
      naoLidas: Number(p.nao_lidas),
    })
    // Marca até a última mensagem avisada: a próxima leva só conta as novas.
    if (ok) {
      await supabase
        .from('tarefas_chat_membros')
        .update({ email_avisado_ate: p.ultima_em })
        .match({ conversa_id: p.conversa_id, email: p.email })
      enviados += 1
    }
  }

  return NextResponse.json({ ok: true, pendentes: pendentes.length, enviados })
}
