import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { acGet, dataAc } from '@/lib/email/ac'

/**
 * Traz da ActiveCampaign (só leitura) quem abriu os e-mails dos últimos 90
 * dias e grava a data da última abertura no contato do Hub. Refaz uma vez
 * por dia enquanto a ActiveCampaign seguir enviando.
 */
const DIAS = 90
type Campanha = { id: string; ldate?: string; sdate?: string; uniqueopens?: string }
type Abertura = { contact?: string; lastOpenDate?: string }
type Estado = { campanhas: string[]; i: number; offset: number; lidas: number; atualizados: number; terminou_em: string | null; erro: string | null }
const NOVO: Estado = { campanhas: [], i: 0, offset: 0, lidas: 0, atualizados: 0, terminou_em: null, erro: null }

export async function importarAberturas(db: SupabaseClient, prazoMs: number): Promise<Estado> {
  const inicio = Date.now()
  const { data: salvo } = await db.from('em_sync').select('valor').eq('chave', 'ac_aberturas').maybeSingle()
  let e: Estado = { ...NOVO, ...((salvo?.valor as Partial<Estado>) ?? {}) }
  const gravar = () => db.from('em_sync').upsert({ chave: 'ac_aberturas', valor: e, atualizado_em: new Date().toISOString() })
  if (e.terminou_em) {
    if (Date.now() - new Date(e.terminou_em).getTime() < 20 * 3600_000) return e
    e = { ...NOVO }
  }
  const corte = Date.now() - DIAS * 86400_000
  try {
    if (!e.campanhas.length) {
      const todas: Campanha[] = []
      for (let offset = 0; offset < 400; offset += 100) {
        const r = await acGet<{ campaigns?: Campanha[] }>('campaigns', { limit: 100, offset, 'orders[sdate]': 'DESC' })
        todas.push(...(r.campaigns ?? []))
        if ((r.campaigns ?? []).length < 100) break
      }
      const recente = (c: Campanha) => Math.max(new Date(dataAc(c.ldate) ?? 0).getTime(), new Date(dataAc(c.sdate) ?? 0).getTime()) > corte
      e.campanhas = todas.filter((c) => recente(c) && Number(c.uniqueopens ?? 0) > 0).sort((a, b) => Number(b.uniqueopens) - Number(a.uniqueopens)).slice(0, 80).map((c) => c.id)
      if (!e.campanhas.length) e.terminou_em = new Date().toISOString()
      await gravar()
    }
    while (e.i < e.campanhas.length && Date.now() - inicio < prazoMs) {
      const r = await acGet<{ campaignOpens?: Abertura[] }>(`campaigns/${e.campanhas[e.i]}/opens`, { limit: 1000, offset: e.offset, 'orders[tstamp]': 'DESC' })
      const pagina = r.campaignOpens ?? []
      const linhas = pagina.map((a) => ({ ac: a.contact ?? '', quando: dataAc(a.lastOpenDate) })).filter((l) => l.quando && new Date(l.quando).getTime() > corte)
      if (linhas.length) {
        const { data, error } = await db.rpc('em_ac_aberturas', { p: linhas })
        if (error) throw new Error(error.message)
        e.atualizados += Number(data ?? 0)
      }
      e.lidas += pagina.length
      // Página curta, ou já só com aberturas antigas: a campanha acabou.
      if (pagina.length < 1000 || linhas.length < pagina.length) { e.i++; e.offset = 0 } else e.offset += 1000
      e.erro = null
      await gravar()
    }
    if (e.i >= e.campanhas.length && !e.terminou_em) e.terminou_em = new Date().toISOString()
  } catch (err) {
    e.erro = err instanceof Error ? err.message.slice(0, 300) : 'erro desconhecido'
  }
  await gravar()
  return e
}
