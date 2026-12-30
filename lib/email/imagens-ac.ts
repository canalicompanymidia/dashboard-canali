import 'server-only'

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * As imagens dos e-mails trazidos da ActiveCampaign moram nos servidores
 * dela e somem quando o contrato acabar. Aqui cada uma é copiada para o
 * bucket público "email-imagens" do Hub; o conversor troca os endereços.
 * O mapa (endereço antigo → novo) fica em em_ac_bruto, tipo "imagem".
 */
const HOSPEDADA = /(?:https?:)?\/\/(?:content\.app-us\d+\.com|[a-z0-9-]+\.img-us\d+\.com|[a-z0-9-]+\.activehosted\.com\/content)\/[^"'\s)<>]+/gi
const TIPOS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const chave = (url: string) => createHash('sha1').update(url).digest('hex')

export function imagensHospedadas(html: string): string[] {
  return [...new Set(html.match(HOSPEDADA) ?? [])]
}

/** Troca no HTML os endereços que já foram copiados. */
export function trocarImagens(html: string, mapa: Map<string, string>): string {
  return html.replace(HOSPEDADA, (url) => mapa.get(url) ?? url)
}

export async function lerMapaDeImagens(db: SupabaseClient): Promise<Map<string, string>> {
  const { data } = await db.from('em_ac_bruto').select('dados').eq('tipo', 'imagem').limit(5000)
  return new Map(((data ?? []) as { dados: { de: string; para: string | null } }[]).filter((l) => l.dados.para).map((l) => [l.dados.de, l.dados.para as string]))
}

type Estado = { terminou_em: string | null; copiadas: number; falhas: number; erro: string | null }

/** Copia o que falta, até `prazoMs`. Devolve o estado; `terminou_em` preenchido = nada mais a copiar. */
export async function copiarImagens(db: SupabaseClient, prazoMs: number): Promise<Estado> {
  const inicio = Date.now()
  const { data: salvo } = await db.from('em_sync').select('valor').eq('chave', 'ac_imagens').maybeSingle()
  let e: Estado = { terminou_em: null, copiadas: 0, falhas: 0, erro: null, ...((salvo?.valor as Partial<Estado>) ?? {}) }
  if (e.terminou_em) return e
  const gravar = () => db.from('em_sync').upsert({ chave: 'ac_imagens', valor: e, atualizado_em: new Date().toISOString() })
  try {
    const urls = new Set<string>()
    for (let de = 0; ; de += 40) {
      const { data } = await db.from('em_ac_bruto').select('dados').eq('tipo', 'campanha').order('ac_id').range(de, de + 39)
      for (const l of (data ?? []) as { dados: { mensagens?: { message?: { html?: string } }[] } }[]) {
        for (const m of l.dados.mensagens ?? []) for (const u of imagensHospedadas(m.message?.html ?? '')) urls.add(u)
      }
      if ((data ?? []).length < 40) break
    }
    const { data: feitas } = await db.from('em_ac_bruto').select('ac_id').eq('tipo', 'imagem').limit(5000)
    const ja = new Set((feitas ?? []).map((l) => l.ac_id))
    for (const url of urls) {
      if (ja.has(chave(url))) continue
      if (Date.now() - inicio > prazoMs) { await gravar(); return e }
      let para: string | null = null
      try {
        const res = await fetch(url.startsWith('//') ? `https:${url}` : url, { signal: AbortSignal.timeout(15_000) })
        const tipo = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
        const ext = TIPOS[tipo]
        const bytes = res.ok && ext ? Buffer.from(await res.arrayBuffer()) : null
        if (bytes && bytes.length > 0 && bytes.length <= 5 * 1024 * 1024) {
          const caminho = `ac/${chave(url)}.${ext}`
          const up = await db.storage.from('email-imagens').upload(caminho, bytes, { contentType: tipo, upsert: true })
          if (!up.error) para = db.storage.from('email-imagens').getPublicUrl(caminho).data.publicUrl
        }
      } catch { /* fica registrada como falha */ }
      // Falha também é registrada, para não tentar de novo a cada minuto.
      await db.from('em_ac_bruto').upsert({ tipo: 'imagem', ac_id: chave(url), dados: { de: url, para }, capturado_em: new Date().toISOString() })
      if (para) e.copiadas++
      else e.falhas++
    }
    e.terminou_em = new Date().toISOString()
    e.erro = null
  } catch (err) {
    e.erro = err instanceof Error ? err.message.slice(0, 300) : 'erro desconhecido'
  }
  await gravar()
  return e
}
