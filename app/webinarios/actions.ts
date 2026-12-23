'use server'

import type { LinhaWebinario, Resultado } from '@/components/webinarios/tipos'
import { getColaborador } from '@/lib/auth'
import { getSupabaseAdminClient } from '@/lib/supabase/server'
import { ID_WEBINARIO, getWebinarios } from '@/lib/webinarios'

const TAMANHO_MAX = 200_000

export async function listarWebinarios(): Promise<LinhaWebinario[] | null> {
  if (!(await getColaborador())) return null
  return getWebinarios()
}

export async function salvarWebinario(id: string, doc: Record<string, unknown>): Promise<Resultado> {
  if (!(await getColaborador())) return { ok: false, code: 'not_granted' }
  const m = typeof id === 'string' ? ID_WEBINARIO.exec(id) : null
  if (!m || !doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, code: 'invalid' }
  if (doc.funil !== m[1] || doc.data !== m[2]) return { ok: false, code: 'invalid' }
  if (JSON.stringify(doc).length > TAMANHO_MAX) return { ok: false, code: 'invalid' }

  const supabase = getSupabaseAdminClient()
  if (!supabase) return { ok: false, code: 'erro' }
  const { error } = await supabase
    .from('webinarios')
    .upsert({ id, dados: doc, atualizado_em: new Date().toISOString() })
  return error ? { ok: false, code: 'erro' } : { ok: true }
}

export async function excluirWebinario(id: string): Promise<Resultado> {
  if (!(await getColaborador())) return { ok: false, code: 'not_granted' }
  if (typeof id !== 'string' || !ID_WEBINARIO.test(id)) return { ok: false, code: 'invalid' }
  const supabase = getSupabaseAdminClient()
  if (!supabase) return { ok: false, code: 'erro' }
  const { error } = await supabase.from('webinarios').delete().eq('id', id)
  return error ? { ok: false, code: 'erro' } : { ok: true }
}
