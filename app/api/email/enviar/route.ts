import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { rodarAutomacoes } from '@/lib/email/automacoes'
import { rodarEnvio } from '@/lib/email/envio'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Fila de envio das campanhas e andamento das automações, chamada pelo Vercel Cron a cada minuto. */
export async function GET(request: Request) {
  const esperado = process.env.CRON_SECRET
  const header = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!esperado || !header || !safeCompare(header, esperado)) return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 })
  const db = getSupabaseAdminClient()
  if (!db) return NextResponse.json({ ok: false, error: 'Banco não configurado.' }, { status: 500 })
  const inicio = Date.now()
  const campanhas = await rodarEnvio(db, 25_000)
  const automacoes = await rodarAutomacoes(db, Math.max(8_000, 45_000 - (Date.now() - inicio)))
  return NextResponse.json({ ok: true, campanhas, automacoes })
}
