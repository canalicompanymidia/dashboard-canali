import 'server-only'

import type { LinhaWebinario } from '@/components/webinarios/tipos'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

/** id = <funil>_<AAAA-MM-DD>, o mesmo do painel antigo. */
export const ID_WEBINARIO = /^(sellerup|high-ticket|loja-pronta)_(\d{4}-\d{2}-\d{2})$/

/** Todas as lives registradas. A tabela não tem políticas de RLS: só o
 *  service_role lê, e só depois de quem chama conferir o colaborador. */
export async function getWebinarios(): Promise<LinhaWebinario[]> {
  const supabase = getSupabaseAdminClient()
  if (!supabase) return []
  const { data, error } = await supabase.from('webinarios').select('id, dados').order('id')
  if (error || !data) return []
  return data.map((r) => ({ ...(r.dados as Record<string, unknown>), id: r.id as string }) as LinhaWebinario)
}
