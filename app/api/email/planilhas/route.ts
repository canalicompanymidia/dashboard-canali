import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { sincronizarPlanilhas } from '@/lib/email/planilhas'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Sincronização das planilhas do Google, chamada pelo Vercel Cron de hora em hora. */
export async function GET(request: Request) {
  const esperado = process.env.CRON_SECRET
  const header = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!esperado || !header || !safeCompare(header, esperado)) return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 })
  const db = getSupabaseAdminClient()
  if (!db) return NextResponse.json({ ok: false, error: 'Banco não configurado.' }, { status: 500 })
  return NextResponse.json({ ok: true, ...(await sincronizarPlanilhas(db, 50_000)) })
}
