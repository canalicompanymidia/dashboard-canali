import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { acGet, acTodos } from '@/lib/email/ac'

/**
 * Copia para em_ac_bruto a estrutura das automações da ActiveCampaign:
 * a lista, os blocos e os gatilhos de cada uma, e as mensagens (e-mails)
 * que os blocos citam. Só leitura lá. Retomável, como a carga de contatos.
 */
type Estado = { fase: 'lista' | 'estrutura' | 'mensagens' | 'fim' | 'detalhes' | 'pronto'; cursor: number; erro: string | null; feitos: number; detalhes?: number }
const INICIAL: Estado = { fase: 'lista', cursor: 0, erro: null, feitos: 0 }

async function guardar(db: SupabaseClient, tipo: string, acId: string, dados: unknown) {
  const { error } = await db.from('em_ac_bruto').upsert({ tipo, ac_id: acId, dados, capturado_em: new Date().toISOString() })
  if (error) throw new Error(`${tipo} ${acId}: ${error.message}`)
}
/** Uma chamada que pode não existir nesta conta: guarda o erro em vez de parar tudo. */
async function tentar(caminho: string): Promise<unknown> {
  try { return await acGet<unknown>(caminho, { limit: 100 }) } catch (e) { return { erro: e instanceof Error ? e.message.slice(0, 300) : 'erro' } }
}

export async function capturarAutomacoes(db: SupabaseClient, prazoMs: number): Promise<Estado> {
  const inicio = Date.now()
  const { data } = await db.from('em_sync').select('valor').eq('chave', 'ac_automacoes').maybeSingle()
  let e: Estado = { ...INICIAL, ...((data?.valor as Partial<Estado>) ?? {}) }
  if (e.fase === 'pronto') return e
  // Versão anterior parava em 'fim', antes de buscar e-mails e condições.
  if (e.fase === 'fim' || e.fase === 'mensagens') e.fase = 'detalhes'
  const gravar = () => db.from('em_sync').upsert({ chave: 'ac_automacoes', valor: e, atualizado_em: new Date().toISOString() })
  try {
    e.erro = null
    if (e.fase === 'lista') {
      const todas = await acTodos<{ id: string }>('automations', 'automations')
      for (const a of todas.itens) await guardar(db, 'automacao', String(a.id), a)
      e = { ...e, fase: 'estrutura', cursor: 0 }
      await gravar()
    }
    if (e.fase === 'estrutura') {
      const { data: ids } = await db.from('em_ac_bruto').select('ac_id').eq('tipo', 'automacao')
      const ordenados = (ids ?? []).map((x) => Number(x.ac_id)).sort((a, b) => a - b).filter((id) => id > e.cursor)
      for (const id of ordenados) {
        if (Date.now() - inicio > prazoMs) { await gravar(); return e }
        await guardar(db, 'blocos', String(id), await tentar(`automations/${id}/blocks`))
        await guardar(db, 'gatilhos', String(id), await tentar(`automations/${id}/triggers`))
        e = { ...e, cursor: id, feitos: e.feitos + 1 }
        await gravar()
      }
      e = { ...e, fase: 'mensagens', cursor: 0 }
      await gravar()
    }
    if (e.fase === 'detalhes') {
      const { data: linhas } = await db.from('em_ac_bruto').select('tipo,dados').in('tipo', ['blocos', 'gatilhos'])
      const campanhas = new Set<string>()
      const segmentos = new Set<string>()
      for (const l of linhas ?? []) {
        const d = l.dados as { automationBlocks?: { type: string; params?: Record<string, unknown> }[]; automationTriggers?: { segmentid?: string }[] }
        for (const b of d.automationBlocks ?? []) {
          const p = b.params && !Array.isArray(b.params) ? b.params : {}
          if (b.type === 'send' && p.campaignid) campanhas.add(String(p.campaignid))
          if (p.segmentid && String(p.segmentid) !== '0') segmentos.add(String(p.segmentid))
        }
        for (const t of d.automationTriggers ?? []) if (t.segmentid && String(t.segmentid) !== '0') segmentos.add(String(t.segmentid))
      }
      const { data: jaTem } = await db.from('em_ac_bruto').select('tipo,ac_id').in('tipo', ['campanha', 'segmento'])
      const feitos = new Set((jaTem ?? []).map((x) => `${x.tipo}:${x.ac_id}`))

      for (const id of segmentos) {
        if (feitos.has(`segmento:${id}`)) continue
        if (Date.now() - inicio > prazoMs) { await gravar(); return e }
        // Segmento novo (uuid) e antigo (número) moram em endereços diferentes: guarda as duas respostas.
        await guardar(db, 'segmento', id, { v2: await tentar(`segmentsV2/${id}`), v1: /^\d+$/.test(id) ? await tentar(`segments/${id}`) : null })
        e.detalhes = (e.detalhes ?? 0) + 1
      }
      for (const id of campanhas) {
        if (feitos.has(`campanha:${id}`)) continue
        if (Date.now() - inicio > prazoMs) { await gravar(); return e }
        const vinculo = (await tentar(`campaigns/${id}/campaignMessages`)) as { campaignMessages?: { messageid?: string; message?: string }[] }
        const mensagens: unknown[] = []
        for (const m of vinculo.campaignMessages ?? []) {
          const mid = m.messageid ?? m.message
          if (mid) mensagens.push(await tentar(`messages/${mid}`))
        }
        await guardar(db, 'campanha', id, { vinculo, mensagens })
        e.detalhes = (e.detalhes ?? 0) + 1
      }
      e = { ...e, fase: 'pronto' }
    }
  } catch (err) {
    e.erro = err instanceof Error ? err.message.slice(0, 500) : 'erro desconhecido'
  }
  await gravar()
  return e
}
