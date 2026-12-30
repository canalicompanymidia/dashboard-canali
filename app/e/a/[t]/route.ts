import { envioDoToken } from '@/lib/email/envio'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')

/** Pixel de abertura. Responde a imagem sempre; registra só com token válido. */
export async function GET(_: Request, { params }: { params: Promise<{ t: string }> }) {
  const envio = envioDoToken((await params).t)
  const db = envio != null ? getSupabaseAdminClient() : null
  if (db) await db.rpc('em_registrar_abertura', { p_envio: envio })
  return new Response(GIF, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' } })
}
