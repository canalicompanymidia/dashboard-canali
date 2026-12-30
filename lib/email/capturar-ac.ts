import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { acGet, acTodos } from '@/lib/email/ac'

/**
 * Copia para em_ac_bruto a estrutura das automações da ActiveCampaign:
 * a lista, os blocos e os gatilhos de cada uma, e as mensagens (e-mails)
 * que os blocos citam. Só leitura lá. Retomável, como a carga de contatos.
 */
type Estado = { fase: 'lista' | 'estrutura' | 'mensagens' | 'fim'; cursor: number; erro: string | null; feitos: number }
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
  if (e.fase === 'fim') return e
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
        if (Date.now() - inicio > prazoMs) return e
        await guardar(db, 'blocos', String(id), await tentar(`automations/${id}/blocks`))
        await guardar(db, 'gatilhos', String(id), await tentar(`automations/${id}/triggers`))
        e = { ...e, cursor: id, feitos: e.feitos + 1 }
        await gravar()
      }
      e = { ...e, fase: 'mensagens', cursor: 0 }
      await gravar()
    }
    if (e.fase === 'mensagens') {
      // As mensagens entram depois que o formato dos blocos for conhecido (ver conversor).
      e = { ...e, fase: 'fim' }
    }
  } catch (err) {
    e.erro = err instanceof Error ? err.message.slice(0, 500) : 'erro desconhecido'
  }
  await gravar()
  return e
}
