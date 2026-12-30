import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { assinaturaDoLink, envioDoToken } from '@/lib/email/envio'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Clique rastreado. Só redireciona para o endereço que o próprio Hub
 * assinou ao montar o e-mail: não serve de redirecionador aberto.
 */
export async function GET(request: Request, { params }: { params: Promise<{ t: string }> }) {
  const envio = envioDoToken((await params).t)
  const sp = new URL(request.url).searchParams
  const url = sp.get('u') ?? ''
  if (envio == null || !/^https?:\/\//i.test(url) || !safeCompare(sp.get('s'), assinaturaDoLink(envio, url))) {
    return new NextResponse('Link inválido.', { status: 400 })
  }
  const db = getSupabaseAdminClient()
  if (db) await db.rpc('em_registrar_clique', { p_envio: envio, p_url: url })
  return NextResponse.redirect(url, 302)
}
