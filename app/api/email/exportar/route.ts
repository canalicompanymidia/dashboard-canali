import { getColaborador } from '@/lib/auth'
import { getCampos } from '@/lib/email/dados'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Exporta em CSV os contatos filtrados na tela de Contatos. Só para
 * colaborador logado. Lê do banco em páginas e envia conforme lê, para
 * não montar a base inteira na memória.
 */
const num = (v: string | null) => (v && /^\d+$/.test(v) ? Number(v) : null)
// Aspas dobradas e, para planilhas, um apóstrofo na frente do que
// começaria uma fórmula (=, +, -, @).
const celula = (v: unknown) => {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}

export async function GET(request: Request) {
  if (!(await getColaborador())) return new Response('Não autorizado.', { status: 401 })
  const db = getSupabaseAdminClient()
  if (!db) return new Response('Banco não configurado.', { status: 500 })

  const sp = new URL(request.url).searchParams
  const filtro = {
    p_q: (sp.get('q') ?? '').replace(/[%_\\]/g, ' ').trim() || null,
    p_lista: num(sp.get('lista')), p_tag: num(sp.get('tag')), p_status: num(sp.get('status')),
  }
  const campos = await getCampos()
  const cabecalho = ['Email', 'Nome', 'Sobrenome', 'Telefone', 'Data da criação', 'Tags', 'Listas', ...campos.map((c) => c.nome)]
  const enc = new TextEncoder()

  const corpo = new ReadableStream<Uint8Array>({
    async start(controle) {
      // BOM: sem ele o Excel abre os acentos trocados.
      controle.enqueue(enc.encode('\uFEFF' + cabecalho.map(celula).join(';') + '\n'))
      let apos = 0
      for (;;) {
        const { data, error } = await db.rpc('em_exportar_contatos', { ...filtro, p_apos: apos, p_limite: 1000 })
        if (error || !data?.length) break
        type L = { id: number; email: string; nome: string; sobrenome: string; telefone: string; criado_em: string; campos: Record<string, string>; tags: string | null; listas: string | null }
        const linhas = (data as L[]).map((c) =>
          [c.email, c.nome, c.sobrenome, c.telefone, c.criado_em?.slice(0, 19).replace('T', ' '), c.tags, c.listas, ...campos.map((f) => c.campos?.[String(f.id)])].map(celula).join(';'),
        )
        controle.enqueue(enc.encode(linhas.join('\n') + '\n'))
        apos = Number((data as L[])[data.length - 1].id)
        if (data.length < 1000) break
      }
      controle.close()
    },
  })

  const hoje = new Date().toISOString().slice(0, 10)
  return new Response(corpo, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="contatos-${hoje}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
