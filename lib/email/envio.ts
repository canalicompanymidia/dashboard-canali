import 'server-only'

import { createHmac } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

import { safeCompare } from '@/lib/crypto'

/**
 * Motor de envio do E-mail Marketing.
 *
 *   RESEND_API_KEY   chave do provedor (a mesma dos avisos de tarefas)
 *   CRON_SECRET      também assina os links de rastreamento e descadastro
 *
 * O cron chama rodarEnvio a cada minuto. Cada chamada respeita dois
 * limites, guardados em em_sync['envio']: por minuto e por dia. O limite
 * diário é o controle do aquecimento: sobe aos poucos.
 */

export const ENDERECO_POSTAL = 'Cassio F Canali Negocios Digitais LTDA, Al. Rio Negro 1030, Alphaville, Barueri-SP'

export function urlBase(): string {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return prod ? `https://${prod}` : 'https://hubcanalicompany.app'
}

/* ---------- links assinados ---------- */

function assinar(texto: string): string {
  const segredo = process.env.CRON_SECRET
  if (!segredo) throw new Error('CRON_SECRET não configurado.')
  return createHmac('sha256', segredo).update('em:' + texto).digest('base64url').slice(0, 22)
}
export const tokenDoEnvio = (id: number) => `${id}.${assinar(String(id))}`
export function envioDoToken(token: string): number | null {
  const [id, assinatura] = token.split('.')
  if (!/^\d+$/.test(id ?? '') || !assinatura) return null
  try {
    return safeCompare(assinatura, assinar(id)) ? Number(id) : null
  } catch {
    return null
  }
}
export const assinaturaDoLink = (envio: number, url: string) => assinar(`${envio}|${url}`)

/* ---------- montagem do e-mail ---------- */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type Destinatario = { email: string; nome: string; sobrenome: string; telefone: string; campos: Record<string, string> }
export type Mensagem = { assunto: string; pre_cabecalho: string; html: string; remetente_nome: string; remetente_email: string; responder_para: string }
export type CampoVar = { id: number; variavel: string }

/** Troca %VARIAVEL% pelos dados do contato. `html` = true escapa os valores. */
export function personalizar(texto: string, d: Destinatario, campos: CampoVar[], extras: Record<string, string>, html: boolean): string {
  const valores: Record<string, string> = {
    FIRSTNAME: d.nome, LASTNAME: d.sobrenome, FULLNAME: [d.nome, d.sobrenome].filter(Boolean).join(' '),
    EMAIL: d.email, PHONE: d.telefone, 'SENDER-INFO-SINGLELINE': ENDERECO_POSTAL, 'SENDER-INFO': ENDERECO_POSTAL,
    // Data de hoje no horário de Brasília, como se lê no Brasil.
    TODAY: new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
  }
  for (const c of campos) valores[c.variavel.toUpperCase()] = d.campos?.[String(c.id)] ?? ''
  return texto.replace(/%([A-Za-z0-9_-]{2,60})%/g, (tudo, nome: string) => {
    const k = nome.toUpperCase()
    if (k in extras) return extras[k]
    if (!(k in valores)) return tudo
    return html ? esc(valores[k]) : valores[k]
  })
}

function paraTexto(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * E-mail pronto para um destinatário. Com `envioId`, liga rastreamento e
 * descadastro reais; sem (teste ou prévia), os links levam a "#".
 */
export function montar(m: Mensagem, d: Destinatario, campos: CampoVar[], envioId: number | null, nomeDaLista = '') {
  const base = urlBase()
  const token = envioId != null ? tokenDoEnvio(envioId) : null
  // No teste não há envio a cancelar: o link vira um e-mail ao remetente, em vez de um link morto
  // (link morto e falta do cabeçalho de descadastro pesam nos filtros de spam).
  const sair = token ? `${base}/e/d/${token}` : `mailto:${m.remetente_email}?subject=Cancelar%20inscri%C3%A7%C3%A3o`
  const extras = { UNSUBSCRIBELINK: sair, UPDATELINK: sair, LISTNAME: esc(nomeDaLista) }

  let html = m.html
  if (!/%UNSUBSCRIBELINK%/i.test(html)) {
    const rodape = `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e5e5;font:12px/1.5 Arial,sans-serif;color:#777;text-align:center">${ENDERECO_POSTAL}<br><a href="%UNSUBSCRIBELINK%" style="color:#777">Cancelar inscrição</a></div>`
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, rodape + '</body>') : html + rodape
  }
  html = personalizar(html, d, campos, extras, true)

  if (envioId != null && token) {
    html = html.replace(/(<a\b[^>]*?\bhref=")(https?:\/\/[^"]+)(")/gi, (tudo, antes: string, url: string, depois: string) => {
      const limpa = url.replace(/&amp;/g, '&')
      if (limpa.startsWith(`${base}/e/`)) return tudo
      return `${antes}${base}/e/c/${token}?u=${encodeURIComponent(limpa)}&amp;s=${assinaturaDoLink(envioId, limpa)}${depois}`
    })
    const pixel = `<img src="${base}/e/a/${token}" width="1" height="1" alt="" style="display:block;border:0">`
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, pixel + '</body>') : html + pixel
  }
  if (m.pre_cabecalho.trim()) {
    const pre = `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(personalizar(m.pre_cabecalho, d, campos, extras, false))}</div>`
    html = /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (b) => b + pre) : pre + html
  }

  return {
    from: `${m.remetente_nome.replace(/[<>"\r\n]/g, '').trim() || 'Canali'} <${m.remetente_email}>`,
    to: [d.email],
    subject: personalizar(m.assunto, d, campos, extras, false),
    html,
    text: paraTexto(html),
    ...(m.responder_para ? { reply_to: m.responder_para } : {}),
    headers: token ? { 'List-Unsubscribe': `<${sair}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : { 'List-Unsubscribe': `<${sair}>` },
  }
}

/* ---------- provedor ---------- */

type Pronto = ReturnType<typeof montar>
type RespostaProvedor = { ok: true; ids: string[] } | { ok: false; status: number; erro: string }

async function resend(caminho: string, corpo: unknown): Promise<{ status: number; json: unknown; texto: string }> {
  const chave = process.env.RESEND_API_KEY
  if (!chave) return { status: 0, json: null, texto: 'RESEND_API_KEY não configurada.' }
  try {
    const res = await fetch(`https://api.resend.com/${caminho}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(20_000),
    })
    const texto = await res.text()
    let json: unknown = null
    try { json = JSON.parse(texto) } catch { /* resposta sem JSON */ }
    return { status: res.status, json, texto: texto.slice(0, 300) }
  } catch (e) {
    return { status: 0, json: null, texto: e instanceof Error ? e.message : 'falha de rede' }
  }
}

export async function enviarUm(email: Pronto): Promise<RespostaProvedor> {
  const r = await resend('emails', email)
  const id = (r.json as { id?: string } | null)?.id
  return r.status >= 200 && r.status < 300 && id ? { ok: true, ids: [id] } : { ok: false, status: r.status, erro: r.texto }
}

async function enviarLote(emails: Pronto[]): Promise<RespostaProvedor> {
  const r = await resend('emails/batch', emails)
  const ids = ((r.json as { data?: { id: string }[] } | null)?.data ?? []).map((x) => x.id)
  return r.status >= 200 && r.status < 300 && ids.length === emails.length ? { ok: true, ids } : { ok: false, status: r.status, erro: r.texto }
}

/* ---------- configuração e fila ---------- */

export type ConfigEnvio = { por_minuto: number; por_dia: number; rodando_desde: string | null }
const CONFIG_PADRAO: ConfigEnvio = { por_minuto: 60, por_dia: 80, rodando_desde: null }

export async function lerConfigEnvio(db: SupabaseClient): Promise<ConfigEnvio> {
  const { data } = await db.from('em_sync').select('valor').eq('chave', 'envio').maybeSingle()
  return { ...CONFIG_PADRAO, ...((data?.valor as Partial<ConfigEnvio>) ?? {}) }
}
export const gravarConfigEnvio = (db: SupabaseClient, c: ConfigEnvio) =>
  db.from('em_sync').upsert({ chave: 'envio', valor: c, atualizado_em: new Date().toISOString() })

/** Início do dia de hoje em São Paulo (UTC-3, sem horário de verão). */
function inicioDoDia(): string {
  const agora = new Date(Date.now() - 3 * 3_600_000)
  return new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate(), 3)).toISOString()
}
export async function enviadosHoje(db: SupabaseClient): Promise<number> {
  const { count } = await db.from('em_envios').select('id', { count: 'exact', head: true }).eq('status', 'enviado').gte('enviado_em', inicioDoDia())
  return count ?? 0
}

type Fila = { id: number; email: string; em_contatos: { nome: string; sobrenome: string; telefone: string; campos: Record<string, string> } | null }

export async function rodarEnvio(db: SupabaseClient, prazoMs: number): Promise<{ enviados: number; falhas: number; motivo: string }> {
  const inicio = Date.now()
  const config = await lerConfigEnvio(db)
  if (config.rodando_desde && Date.now() - new Date(config.rodando_desde).getTime() < 70_000) return { enviados: 0, falhas: 0, motivo: 'ocupado' }
  await gravarConfigEnvio(db, { ...config, rodando_desde: new Date().toISOString() })
  let enviados = 0
  let falhas = 0
  let motivo = 'fila vazia'
  try {
    // Campanhas agendadas cuja hora chegou.
    const { data: vencidas } = await db.from('em_campanhas').select('id').eq('status', 'agendada').lte('agendada_para', new Date().toISOString())
    for (const k of vencidas ?? []) await db.rpc('em_campanha_enfileirar', { p_id: k.id })

    let saldo = Math.min(config.por_minuto, config.por_dia - (await enviadosHoje(db)))
    if (saldo <= 0) motivo = 'limite diário atingido'
    const { data: campos } = await db.from('em_campos').select('id,variavel')
    const { data: ativas } = await db.from('em_campanhas')
      .select('id,assunto,pre_cabecalho,html,remetente_nome,remetente_email,responder_para,listas').eq('status', 'enviando').order('iniciada_em')

    for (const k of ativas ?? []) {
      const { data: lista } = k.listas?.length ? await db.from('em_listas').select('nome').eq('id', k.listas[0]).maybeSingle() : { data: null }
      while (saldo > 0 && Date.now() - inicio < prazoMs) {
        const { data: fila } = await db.from('em_envios').select('id,email,em_contatos(nome,sobrenome,telefone,campos)')
          .eq('campanha_id', k.id).eq('status', 'fila').order('id').limit(Math.min(saldo, 100))
        let linhas = (fila ?? []) as unknown as Fila[]
        if (linhas.length) {
          // Quem se descadastrou ou foi bloqueado depois que a fila foi montada não recebe.
          const { data: fora } = await db.rpc('em_fila_descartar', { p_campanha: k.id, p_ids: linhas.map((l) => l.id) })
          const descartados = new Set(((fora ?? []) as number[]).map(Number))
          if (descartados.size) {
            falhas += descartados.size
            linhas = linhas.filter((l) => !descartados.has(l.id))
            if (!linhas.length) continue
          }
        }
        if (!linhas.length) {
          await db.from('em_campanhas').update({ status: 'enviada', concluida_em: new Date().toISOString() }).eq('id', k.id).eq('status', 'enviando')
          break
        }
        const prontos = linhas.map((l) => montar(k, { email: l.email, nome: l.em_contatos?.nome ?? '', sobrenome: l.em_contatos?.sobrenome ?? '', telefone: l.em_contatos?.telefone ?? '', campos: l.em_contatos?.campos ?? {} }, (campos ?? []) as CampoVar[], l.id, lista?.nome ?? ''))
        const agora = new Date().toISOString()
        let r = await enviarLote(prontos)
        if (r.ok) {
          const ids = r.ids
          await Promise.all(linhas.map((l, i) => db.from('em_envios').update({ status: 'enviado', provedor_id: ids[i], enviado_em: agora }).eq('id', l.id)))
          enviados += linhas.length
          saldo -= linhas.length
          motivo = 'ok'
          continue
        }
        // 422 costuma ser um endereço ruim no lote: manda um a um para isolar.
        if (r.status === 422) {
          const ruins: number[] = []
          let tentados = 0
          for (let i = 0; i < linhas.length; i++) {
            r = await enviarUm(prontos[i])
            if (!r.ok && r.status !== 422) break
            tentados++
            if (r.ok) { await db.from('em_envios').update({ status: 'enviado', provedor_id: r.ids[0], enviado_em: agora }).eq('id', linhas[i].id); enviados++; saldo-- }
            else ruins.push(linhas[i].id)
            // Três recusas seguidas sem nenhum aceite: o problema é a mensagem, não o endereço.
            if (ruins.length === tentados && tentados >= 3) break
          }
          if (ruins.length === tentados && tentados >= 3) {
            await db.from('em_campanhas').update({ status: 'pausada', erro: `O provedor recusou a mensagem (422): ${r.ok ? '' : r.erro}` }).eq('id', k.id)
            motivo = 'campanha pausada por erro'
            break
          }
          if (ruins.length) { await db.from('em_envios').update({ status: 'falha', erro: 'Endereço recusado pelo provedor.' }).in('id', ruins); falhas += ruins.length }
          if (r.ok || r.status === 422) continue
        }
        // Limite do provedor ou instabilidade: tenta de novo no próximo minuto.
        if (r.status === 429 || r.status === 0 || r.status >= 500) { motivo = `provedor ocupado (${r.status})`; saldo = 0; break }
        // Qualquer outra recusa (domínio não verificado, chave inválida): pausa e mostra o motivo.
        await db.from('em_campanhas').update({ status: 'pausada', erro: `O provedor recusou o envio (${r.status}): ${r.erro}` }).eq('id', k.id)
        motivo = 'campanha pausada por erro'
        break
      }
    }
  } finally {
    await gravarConfigEnvio(db, { ...(await lerConfigEnvio(db)), rodando_desde: null })
  }
  return { enviados, falhas, motivo }
}
