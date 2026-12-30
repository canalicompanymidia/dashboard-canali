import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/**
 * Porta de entrada do Hub.
 *
 * Sem sessão do Supabase, nenhuma página abre. Esta camada é de
 * EXPERIÊNCIA — manda para o login em vez de mostrar tela vazia. A
 * autorização de verdade está em dois lugares que não dependem daqui:
 * `requireColaborador()` nas páginas e o RLS no banco. Se o middleware
 * falhasse por completo, as consultas ainda voltariam vazias.
 *
 * Também renova o cookie de sessão a cada navegação, que é o que mantém
 * o time logado sem precisar pedir o link por e-mail toda hora.
 */

/** Rotas que não podem exigir sessão, e por quê. */
const PUBLICAS = [
  '/login', //         a própria tela de login
  '/auth', //          callback do link mágico e logout
  '/sem-acesso', //    explica a quem logou mas não está na lista
  '/landing', //       página de vendas pública — não é área interna
  // Webhooks e o job agendado se autenticam por SEGREDO no header, não
  // por sessão de navegador. Exigir login aqui quebraria a entrada de
  // vendas da Hotmart e a sincronização do Meta Ads.
  '/api/webhooks',
  '/api/integrations',
  // Agenda assinável: programas de calendário não fazem login; o que
  // autentica é o token secreto que faz parte do endereço.
  '/api/tasks/agenda',
  // E-mail de mensagem não lida: chamado pelo Vercel Cron, com CRON_SECRET.
  '/api/tasks/lembretes',
  // Carga da ActiveCampaign: chamada pelo Vercel Cron, com CRON_SECRET.
  '/api/email/importar-ac',
  '/api/email/enviar',
  '/api/email/planilhas',
  // API de entrada: outros sistemas se autenticam com chave própria (Bearer).
  '/api/email/v1',
  // Rastreamento e descadastro dos e-mails: quem abre é o destinatário,
  // sem login. Cada endereço carrega um token assinado pelo Hub.
  '/e',
]

function ehPublica(pathname: string): boolean {
  return PUBLICAS.some((rota) => pathname === rota || pathname.startsWith(`${rota}/`))
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (ehPublica(pathname)) return NextResponse.next()

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  // Sem credenciais não há como autenticar ninguém. Fecha, não abre:
  // uma variável de ambiente perdida não pode virar Hub aberto na
  // internet. A tela de login explica o que falta.
  if (!url || !anonKey) {
    return NextResponse.redirect(new URL('/login?erro=config', request.url))
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value)
        }
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options)
        }
      },
    },
  })

  // getClaims() confere a ASSINATURA do token (com a chave pública do
  // projeto, guardada em cache) e a validade, sem uma viagem ao servidor
  // de auth a cada clique. Um cookie forjado ou vencido reprova do mesmo
  // jeito. A autorização de verdade — estar na lista e ativo — continua
  // sendo lida do banco em cada página, por requireColaborador().
  const { data, error } = await supabase.auth.getClaims()
  let user: unknown = error ? null : data?.claims

  // Se a verificação local não puder acontecer (chave pública fora do
  // ar, formato antigo de token), cai para a checagem no servidor de
  // auth, que era o comportamento anterior. Nunca abre: só troca o
  // verificador.
  if (!user) {
    const { data: viaServidor } = await supabase.auth.getUser()
    user = viaServidor.user
  }

  if (!user) {
    const login = request.nextUrl.clone()
    login.pathname = '/login'
    login.search = ''
    // Guarda o destino para devolver a pessoa onde ela queria chegar.
    if (pathname !== '/') login.searchParams.set('destino', pathname + request.nextUrl.search)
    return NextResponse.redirect(login)
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Tudo, menos o que o navegador busca sozinho e a landing estática.
     * Sem esta exclusão o CSS e as fontes também seriam redirecionados
     * para o login, e a tela de login apareceria sem estilo.
     */
    '/((?!_next/static|_next/image|favicon|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?|html|txt|xml|webmanifest)$).*)',
  ],
}
