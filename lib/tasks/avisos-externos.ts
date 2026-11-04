import 'server-only'

import { emailConfigurado, enviarEmail } from '@/lib/email/resend'
import { enviarPush } from '@/lib/push'

import { getPessoas } from './data'

/*
 * Avisos que saem do Hub: e-mail e notificação push.
 *   • menção em comentário: push e e-mail na hora;
 *   • mensagem em conversa individual: push na hora; e-mail só se ficar
 *     10 min sem ser lida (agendamento em /api/tasks/chat/lembretes);
 *   • tarefa atribuída: push (o e-mail já sai por notificar.ts).
 * Falha de envio nunca afeta a ação de quem escreveu: fica só no log.
 */

/** Endereço do Hub para os links: o do pedido, ou o de produção no agendamento. */
export function origemPadrao(): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return prod ? `https://${prod}` : 'https://hubcanalicompany.app'
}

function esc(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Mesmo visual do e-mail de tarefa atribuída. */
function layoutEmail(o: { saudacao: string; titulo: string; citacao: string; link: string; botao: string }): string {
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0a0b0d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e3e5e8">
<tr><td style="background:#0b1424;color:#ffffff;padding:16px 24px;font-size:14px;font-weight:600">Hub Canali Company · Tasks</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 6px;font-size:14px;color:#62676f">${esc(o.saudacao)}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${esc(o.titulo)}</h1>
<p style="margin:0 0 20px;padding:12px 14px;background:#f4f5f7;border-radius:8px;font-size:14px;line-height:1.5;white-space:pre-wrap">${esc(o.citacao)}</p>
<a href="${esc(o.link)}" style="display:inline-block;background:#1f6feb;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px">${esc(o.botao)}</a>
<p style="margin:20px 0 0;font-size:12px;color:#8a8f98">Se o botão não abrir, copie este endereço: ${esc(o.link)}</p>
</td></tr></table></td></tr></table></body></html>`
}

async function nomes() {
  const pessoas = await getPessoas()
  const ativos = new Set(pessoas.map((p) => p.email))
  const nomeDe = (email: string) => pessoas.find((p) => p.email === email)?.nome?.trim() || email
  return { ativos, nomeDe }
}

function trecho(texto: string, max = 400): string {
  const limpo = texto.replace(/\s+\n/g, '\n').trim()
  return limpo.length > max ? `${limpo.slice(0, max - 1)}…` : limpo
}

/** Marcado com @ num comentário: push e e-mail na hora. */
export async function avisarMencao(o: {
  tarefa: { id: string; titulo: string }
  mencionados: string[]
  autor: string
  texto: string
  origem: string
}): Promise<void> {
  const { ativos, nomeDe } = await nomes()
  const para = o.mencionados.filter((e) => e !== o.autor && ativos.has(e))
  if (para.length === 0) return
  const autor = nomeDe(o.autor)
  const caminho = `/tasks/t/${o.tarefa.id}`

  await enviarPush(para, {
    titulo: `${autor.split(' ')[0]} mencionou você`,
    corpo: `${o.tarefa.titulo}: ${o.texto}`,
    url: caminho,
    tag: `tarefa-${o.tarefa.id}`,
  })

  if (!emailConfigurado()) return
  for (const email of para) {
    const primeiro = nomeDe(email).split(/\s+/)[0]
    const link = `${o.origem}${caminho}`
    const r = await enviarEmail({
      para: email,
      assunto: `${autor} mencionou você em "${o.tarefa.titulo}"`,
      html: layoutEmail({ saudacao: `Olá, ${primeiro}! ${autor} mencionou você num comentário:`, titulo: o.tarefa.titulo, citacao: trecho(o.texto), link, botao: 'Abrir tarefa' }),
      texto: `Olá, ${primeiro}! ${autor} mencionou você em "${o.tarefa.titulo}":\n\n${trecho(o.texto)}\n\nAbrir: ${link}`,
    })
    if (!r.ok) console.error(`[tasks] e-mail de menção para ${email} falhou: ${r.erro}`)
  }
}

/** Mensagem nova em conversa individual: push na hora para a outra pessoa. */
export async function avisarMensagemIndividual(o: { conversaId: string; para: string; autor: string; texto: string }): Promise<void> {
  const { ativos, nomeDe } = await nomes()
  if (o.para === o.autor || !ativos.has(o.para)) return
  await enviarPush([o.para], {
    titulo: nomeDe(o.autor),
    corpo: o.texto,
    url: `/tasks/chat?c=${o.conversaId}`,
    tag: `chat-${o.conversaId}`,
  })
}

/** E-mail de "mensagem não lida" (chamado pelo agendamento). */
export async function emailMensagemNaoLida(o: {
  conversaId: string
  para: string
  autor: string
  texto: string
  naoLidas: number
}): Promise<boolean> {
  if (!emailConfigurado()) return false
  const { ativos, nomeDe } = await nomes()
  if (!ativos.has(o.para)) return true
  const autor = nomeDe(o.autor)
  const primeiro = nomeDe(o.para).split(/\s+/)[0]
  const link = `${origemPadrao()}/tasks/chat?c=${o.conversaId}`
  const qtd = o.naoLidas > 1 ? `${o.naoLidas} mensagens` : 'uma mensagem'
  const r = await enviarEmail({
    para: o.para,
    assunto: `${autor} mandou ${qtd} no chat do Hub`,
    html: layoutEmail({ saudacao: `Olá, ${primeiro}! Você tem ${qtd} não lida(s) de:`, titulo: autor, citacao: trecho(o.texto), link, botao: 'Responder no chat' }),
    texto: `Olá, ${primeiro}! ${autor} mandou ${qtd} no chat do Hub:\n\n${trecho(o.texto)}\n\nResponder: ${link}`,
  })
  if (!r.ok) console.error(`[chat] e-mail de mensagem não lida para ${o.para} falhou: ${r.erro}`)
  return r.ok
}

/** Tarefa atribuída: push (o e-mail sai por notificar.ts). */
export async function pushTarefaAtribuida(o: { tarefa: { id: string; titulo: string }; novos: string[]; autor: string; criada: boolean }) {
  const { ativos, nomeDe } = await nomes()
  const para = [...new Set(o.novos.map((e) => e.toLowerCase()))].filter((e) => e !== o.autor && ativos.has(e))
  if (para.length === 0) return
  await enviarPush(para, {
    titulo: `${nomeDe(o.autor).split(' ')[0]} ${o.criada ? 'criou uma tarefa para você' : 'atribuiu uma tarefa a você'}`,
    corpo: o.tarefa.titulo,
    url: `/tasks/t/${o.tarefa.id}`,
    tag: `tarefa-${o.tarefa.id}`,
  })
}
