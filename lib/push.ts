import 'server-only'

import webpush from 'web-push'

import { getSupabaseAdminClient } from '@/lib/supabase/server'

/**
 * Notificação push (Web Push com chaves VAPID): chega no celular e no
 * computador mesmo com o Hub fechado.
 *
 *   NEXT_PUBLIC_VAPID_PUBLIC_KEY  chave pública (o navegador usa para se inscrever)
 *   VAPID_PRIVATE_KEY             chave privada, só no servidor
 *
 * Trocar o par de chaves invalida todas as inscrições: cada pessoa
 * precisaria ativar de novo. Sem as chaves, nada é enviado e nada quebra.
 */

let configurado: boolean | null = null

function configurar(): boolean {
  if (configurado !== null) return configurado
  const publica = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privada = process.env.VAPID_PRIVATE_KEY
  configurado = Boolean(publica && privada)
  if (configurado) webpush.setVapidDetails('mailto:canalicompanymidia@gmail.com', publica!, privada!)
  return configurado
}

export interface AvisoPush {
  titulo: string
  corpo: string
  /** Caminho aberto ao tocar na notificação, ex.: /tasks/chat?c=... */
  url: string
  /** Avisos com a mesma tag se substituem (um por conversa/tarefa). */
  tag: string
}

/** Envia para todos os aparelhos das pessoas. Falhas só vão para o log. */
export async function enviarPush(emails: string[], aviso: AvisoPush): Promise<void> {
  if (emails.length === 0 || !configurar()) return
  const supabase = getSupabaseAdminClient()
  if (!supabase) return

  const { data } = await supabase
    .from('tarefas_push_assinaturas')
    .select('endpoint, p256dh, auth')
    .in('email', [...new Set(emails.map((e) => e.toLowerCase()))])
  const corpo = aviso.corpo.length > 160 ? `${aviso.corpo.slice(0, 159)}…` : aviso.corpo
  const carga = JSON.stringify({ ...aviso, corpo })

  await Promise.all(
    (data ?? []).map(async (a) => {
      try {
        await webpush.sendNotification(
          { endpoint: a.endpoint as string, keys: { p256dh: a.p256dh as string, auth: a.auth as string } },
          carga,
          { TTL: 60 * 60 * 24, urgency: 'high' },
        )
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode
        // 404/410: o aparelho cancelou a inscrição. Some da lista.
        if (status === 404 || status === 410) {
          await supabase.from('tarefas_push_assinaturas').delete().eq('endpoint', a.endpoint as string)
        } else {
          console.error('[push] falha ao enviar:', status ?? e)
        }
      }
    }),
  )
}
