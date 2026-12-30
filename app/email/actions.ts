'use server'

import { revalidatePath } from 'next/cache'

import { getColaborador } from '@/lib/auth'
import { acConfigurada } from '@/lib/email/ac'
import { ESTADO_INICIAL, gravarEstado, lerEstado } from '@/lib/email/importar-ac'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

/** Liga a carga da ActiveCampaign. O cron faz o trabalho, minuto a minuto. */
export async function iniciarImportacao(): Promise<{ ok: boolean; erro?: string }> {
  const colab = await getColaborador()
  if (colab?.papel !== 'admin') return { ok: false, erro: 'Só administradores podem importar.' }
  if (!acConfigurada()) return { ok: false, erro: 'A chave da ActiveCampaign ainda não está na Vercel.' }
  const db = getSupabaseAdminClient()
  if (!db) return { ok: false, erro: 'Banco não configurado.' }
  const atual = await lerEstado(db)
  if (atual.fase !== 'parado' && atual.fase !== 'fim') return { ok: true }
  await gravarEstado(db, { ...ESTADO_INICIAL, fase: 'meta', iniciado_em: new Date().toISOString() })
  revalidatePath('/email/contatos')
  return { ok: true }
}
