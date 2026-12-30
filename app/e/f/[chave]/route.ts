import { NextResponse } from 'next/server'

import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Formulário de captura. Público: quem preenche é o visitante do site.
 *   GET   página simples com o formulário (para usar como link direto)
 *   POST  recebe o envio (do site ou da página acima), grava e redireciona
 * O campo "site" é uma armadilha para robôs: gente não o vê nem preenche.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const pagina = (titulo: string, corpo: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(titulo)}</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#f5f5f4;color:#1c1917;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:16px}
main{background:#fff;border:1px solid #e7e5e4;border-radius:14px;padding:28px;max-width:420px;width:100%}h1{font-size:20px;margin:0 0 16px}label{display:block;font-size:14px;font-weight:600;margin:12px 0 4px}
input{font:inherit;width:100%;box-sizing:border-box;min-height:44px;padding:0 12px;border:1px solid #d6d3d1;border-radius:8px}button{font:inherit;font-weight:600;min-height:44px;width:100%;margin-top:18px;border-radius:8px;border:0;background:#1c1917;color:#fff;cursor:pointer}
.x{position:absolute;left:-9999px}p{color:#57534e}</style></head><body><main>${corpo}</main></body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )

export async function GET(_: Request, { params }: { params: Promise<{ chave: string }> }) {
  const db = getSupabaseAdminClient()
  const { data: f } = db ? await db.from('em_formularios').select('nome,campos,botao').eq('chave', (await params).chave).eq('ativo', true).maybeSingle() : { data: null }
  if (!f) return pagina('Formulário indisponível', '<h1>Formulário indisponível</h1><p>Este formulário não está mais ativo.</p>', 404)
  const campo = (nome: string, rotulo: string, tipo: string, obrigatorio = false) => `<label for="${nome}">${rotulo}</label><input id="${nome}" name="${nome}" type="${tipo}"${obrigatorio ? ' required' : ''} autocomplete="${nome === 'nome' ? 'name' : nome === 'email' ? 'email' : 'tel'}">`
  return pagina(f.nome, `<h1>${esc(f.nome)}</h1><form method="post">${f.campos !== 'email' ? campo('nome', 'Nome', 'text') : ''}${campo('email', 'E-mail', 'email', true)}${f.campos === 'nome_email_telefone' ? campo('telefone', 'Telefone', 'tel') : ''}<input class="x" name="site" tabindex="-1" autocomplete="off" aria-hidden="true"><button>${esc(f.botao || 'Enviar')}</button></form>`)
}

export async function POST(request: Request, { params }: { params: Promise<{ chave: string }> }) {
  const db = getSupabaseAdminClient()
  if (!db) return pagina('Tente de novo', '<h1>Tente de novo</h1><p>Não foi possível registrar agora.</p>', 500)
  let d: Record<string, unknown> = {}
  try {
    d = (request.headers.get('content-type') ?? '').includes('json') ? ((await request.json()) as Record<string, unknown>) : Object.fromEntries((await request.formData()).entries())
  } catch { /* corpo vazio ou inválido: cai na validação do e-mail */ }
  const email = txt(d.email, 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return pagina('E-mail inválido', '<h1>E-mail inválido</h1><p>Volte e confira o endereço de e-mail.</p>', 400)

  // Armadilha preenchida = robô: responde como se tivesse dado certo, sem gravar.
  let depois = ''
  if (!txt(d.site, 10)) {
    const completo = txt(d.nome ?? d.fullname ?? d.firstname, 240)
    const [nome, ...resto] = completo.split(/\s+/)
    const { data, error } = await db.rpc('em_formulario_enviar', { p_chave: (await params).chave, p_linha: { email, nome: nome ?? '', sobrenome: txt(d.sobrenome, 120) || resto.join(' '), telefone: txt(d.telefone ?? d.phone, 40) } })
    if (error) return pagina('Tente de novo', '<h1>Tente de novo</h1><p>Não foi possível registrar agora.</p>', 500)
    if (!data) return pagina('Formulário indisponível', '<h1>Formulário indisponível</h1><p>Este formulário não está mais ativo.</p>', 404)
    depois = String((data as { depois?: string }).depois ?? '')
  }
  if (/^https:\/\//i.test(depois)) return NextResponse.redirect(depois, 303)
  return pagina('Recebido', '<h1>Recebido!</h1><p>Seu cadastro foi feito.</p>')
}
