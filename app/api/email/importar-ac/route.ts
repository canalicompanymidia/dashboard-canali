import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { acConfigurada } from '@/lib/email/ac'
import { rodarImportacao } from '@/lib/email/importar-ac'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Carga da ActiveCampaign, chamada pelo Vercel Cron a cada minuto.
 * Só trabalha depois que um admin clica em "Importar da ActiveCampaign";
 * parada ou terminada, responde na hora sem tocar em nada.
 */
function autorizado(request: Request): boolean {
  const esperado = process.env.CRON_SECRET
  if (!esperado) return false
  const header = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  return Boolean(header && safeCompare(header, esperado))
}

export async function GET(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 })
  const db = getSupabaseAdminClient()
  if (!db) return NextResponse.json({ ok: false, error: 'Banco não configurado.' }, { status: 500 })
  if (!acConfigurada()) return NextResponse.json({ ok: true, fase: 'sem-chave' })

  const estado = await rodarImportacao(db, 45_000)
  return NextResponse.json({ ok: !estado.erro, fase: estado.fase, contatos: estado.contatos, bloqueios: estado.bloqueios, erro: estado.erro })
}
