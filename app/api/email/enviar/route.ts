import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { rodarEnvio } from '@/lib/email/envio'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Fila de envio das campanhas, chamada pelo Vercel Cron a cada minuto. */
export async function GET(request: Request) {
  const esperado = process.env.CRON_SECRET
  const header = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!esperado || !header || !safeCompare(header, esperado)) return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 })
  const db = getSupabaseAdminClient()
  if (!db) return NextResponse.json({ ok: false, error: 'Banco não configurado.' }, { status: 500 })
  return NextResponse.json({ ok: true, ...(await rodarEnvio(db, 40_000)) })
}
