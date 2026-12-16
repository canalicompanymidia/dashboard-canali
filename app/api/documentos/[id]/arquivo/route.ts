import { NextResponse } from 'next/server'

import { getColaborador } from '@/lib/auth'
import { BUCKET_DOCUMENTOS } from '@/lib/documentos'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Abre um arquivo do Acesso rápido.
 *
 * O bucket é privado: o item guarda este endereço estável, e a cada clique
 * o servidor confere se quem pede é colaborador ativo e só então
 * redireciona para uma URL assinada de curta duração. Com ?baixar=1 o
 * navegador baixa em vez de abrir.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) return new NextResponse('Não encontrado', { status: 404 })

  const colab = await getColaborador()
  if (!colab) return new NextResponse('Não autorizado', { status: 401 })

  const supabase = getSupabaseAdminClient()
  if (!supabase) return new NextResponse('Indisponível', { status: 503 })

  const { data: doc } = await supabase
    .from('documents')
    .select('arquivo_caminho, arquivo_nome')
    .eq('id', id)
    .maybeSingle()
  const caminho = (doc?.arquivo_caminho as string | null) ?? null
  if (!caminho) return new NextResponse('Não encontrado', { status: 404 })

  const baixar = new URL(request.url).searchParams.get('baixar') === '1'
  const { data, error } = await supabase.storage
    .from(BUCKET_DOCUMENTOS)
    .createSignedUrl(caminho, 60 * 10, baixar ? { download: (doc?.arquivo_nome as string | null) ?? true } : undefined)
  if (error || !data) return new NextResponse('Não encontrado', { status: 404 })

  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { 'Cache-Control': 'no-store' } })
}
