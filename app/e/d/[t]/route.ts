import { ENDERECO_POSTAL, envioDoToken } from '@/lib/email/envio'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const pagina = (titulo: string, corpo: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f5f5f4;color:#1c1917;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}
main{background:#fff;border:1px solid #e7e5e4;border-radius:14px;padding:28px;max-width:420px;width:100%;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:0 0 20px;color:#57534e}
button{font:inherit;font-weight:600;min-height:44px;padding:0 20px;border-radius:8px;border:0;background:#1c1917;color:#fff;cursor:pointer}small{display:block;margin-top:24px;color:#a8a29e;font-size:12px}</style></head>
<body><main><h1>${titulo}</h1>${corpo}<small>${ENDERECO_POSTAL}</small></main></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )

/** Abrir o link só pergunta: leitores de e-mail visitam links sozinhos. */
export async function GET(_: Request, { params }: { params: Promise<{ t: string }> }) {
  if (envioDoToken((await params).t) == null) return pagina('Link inválido', '<p>Este link de descadastro não é válido.</p>', 400)
  return pagina('Cancelar inscrição', '<p>Você deixará de receber estes e-mails.</p><form method="post"><button>Cancelar minha inscrição</button></form>')
}

/** Confirmação da página e também o descadastro em um clique dos provedores. */
export async function POST(_: Request, { params }: { params: Promise<{ t: string }> }) {
  const envio = envioDoToken((await params).t)
  const db = getSupabaseAdminClient()
  if (envio == null || !db) return pagina('Link inválido', '<p>Este link de descadastro não é válido.</p>', 400)
  const { error } = await db.rpc('em_descadastrar', { p_envio: envio })
  if (error) return pagina('Não foi possível concluir', '<p>Tente de novo em alguns minutos.</p>', 500)
  return pagina('Inscrição cancelada', '<p>Pronto. Você não receberá mais estes e-mails.</p>')
}
