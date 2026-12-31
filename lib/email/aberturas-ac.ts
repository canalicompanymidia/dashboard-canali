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
type Abertura = { subscriberid?: string; contact?: string; tstamp?: string; tstamp_iso?: string; lastOpenDate?: string }
type Estado = { campanhas: string[]; i: number; offset: number; lidas: number; atualizados: number; terminou_em: string | null; erro: string | null; amostra?: string }
const NOVO: Estado = { campanhas: [], i: 0, offset: 0, lidas: 0, atualizados: 0, terminou_em: null, erro: null }

/** Relatório de aberturas de uma campanha (API v1, só leitura): uma página. */
async function abertasV1(campanha: string, pagina: number): Promise<Abertura[]> {
  const base = (process.env.ACTIVECAMPAIGN_API_URL || 'https://cassiocanali.api-us1.com').replace(/\/+$/, '')
  const url = `${base}/admin/api.php?api_action=campaign_report_open_list&api_output=json&campaignid=${encodeURIComponent(campanha)}&page=${pagina}`
  for (let tentativa = 0; ; tentativa++) {
    const res = await fetch(url, { headers: { 'API-TOKEN': process.env.ACTIVECAMPAIGN_API_KEY ?? '', Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(20_000) })
    if (res.status === 429 && tentativa < 3) { await new Promise((r) => setTimeout(r, 1200 * (tentativa + 1))); continue }
    if (!res.ok) throw new Error(`ActiveCampaign ${res.status} no relatório de aberturas`)
    const r = (await res.json()) as Record<string, unknown>
    const linhas = Object.entries(r).filter(([k, v]) => /^\d+$/.test(k) && v && typeof v === 'object').map(([, v]) => v as Abertura)
    // result_code 0 com mensagem = sem resultados nesta página (fim) ou erro de verdade.
    if (!linhas.length && Number(r.result_code) === 0 && !/nothing|no result|not found|resultado|nenhum/i.test(String(r.result_message ?? ''))) throw new Error(`Relatório de aberturas: ${String(r.result_message ?? 'resposta inesperada').slice(0, 150)}`)
    return linhas
  }
}
/** Data da API v1 (horário da conta, sem fuso) → ISO. Precisão de dia basta aqui. */
function quandoV1(v: unknown): string | null {
  if (typeof v !== 'string' || !v || v.startsWith('0000')) return null
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v.replace(' ', 'T')}-06:00`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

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
      // Quatro páginas por vez (a API aceita 5 chamadas por segundo).
      const paginas = await Promise.all([0, 1, 2, 3].map((k) => abertasV1(e.campanhas[e.i], e.offset + k + 1)))
      let acabou = false
      for (const pagina of paginas) {
        if (!pagina.length) { acabou = true; break }
        if (!e.amostra) e.amostra = Object.keys(pagina[0]).join(',').slice(0, 300)
        const linhas = pagina.map((a) => ({ ac: String(a.subscriberid ?? a.contact ?? ''), quando: quandoV1(a.tstamp_iso ?? a.tstamp ?? a.lastOpenDate) })).filter((l) => l.quando && new Date(l.quando).getTime() > corte)
        if (linhas.length) {
          const { data, error } = await db.rpc('em_ac_aberturas', { p: linhas })
          if (error) throw new Error(error.message)
          e.atualizados += Number(data ?? 0)
        }
        e.lidas += pagina.length
      }
      if (acabou) { e.i++; e.offset = 0 } else e.offset += 4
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
