import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Webhooks de saída. O corpo segue o formato da ActiveCampaign (campos de
 * formulário contact[...]), para quem já recebia de lá não precisar mudar.
 */
type Webhook = { id: number; url: string; eventos: string[]; lista_id: number | null; status: string }

/** Só https para endereço público: o Hub não chama a própria rede. */
export function urlSegura(url: string): boolean {
  try {
    const u = new URL(url)
    const h = u.hostname.toLowerCase()
    return u.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[|0\.)/.test(h) && h.includes('.') && !h.endsWith('.internal') && !h.endsWith('.local')
  } catch {
    return false
  }
}

export async function corpoDoContato(db: SupabaseClient, contatoId: number, tipo: string, listaAc: string): Promise<URLSearchParams | null> {
  const [{ data: c }, { data: tags }, { data: campos }] = await Promise.all([
    db.from('em_contatos').select('id,ac_id,email,nome,sobrenome,telefone,campos').eq('id', contatoId).maybeSingle(),
    db.from('em_contato_tag').select('em_tags(nome)').eq('contato_id', contatoId),
    db.from('em_campos').select('id,ac_id,variavel'),
  ])
  if (!c) return null
  const agora = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 19) + '-03:00'
  const corpo = new URLSearchParams({
    type: tipo, date_time: agora, initiated_from: 'system', initiated_by: 'system', list: listaAc,
    'contact[id]': String(c.ac_id ?? c.id), 'contact[email]': c.email, 'contact[first_name]': c.nome ?? '', 'contact[last_name]': c.sobrenome ?? '',
    'contact[phone]': c.telefone ?? '', 'contact[tags]': ((tags ?? []) as unknown as { em_tags: { nome: string } | null }[]).map((t) => t.em_tags?.nome).filter(Boolean).join(', '),
  })
  const valores = (c.campos ?? {}) as Record<string, string>
  for (const f of campos ?? []) if (valores[String(f.id)]) corpo.set(`contact[fields][${String(f.variavel).toLowerCase()}]`, valores[String(f.id)])
  return corpo
}

/** Evento de inscrição ou cancelamento → chamadas aos webhooks que escutam aquela lista. */
export async function entregarWebhooks(db: SupabaseClient, evento: { tipo: string; contato_id: number; alvo: number }, webhooks: Webhook[]): Promise<number> {
  const nome = evento.tipo === 'wh_subscribe' ? 'subscribe' : 'unsubscribe'
  const alvos = webhooks.filter((w) => w.eventos.includes(nome) && (w.lista_id == null || w.lista_id === evento.alvo))
  if (!alvos.length) return 0
  const { data: lista } = await db.from('em_listas').select('ac_id').eq('id', evento.alvo).maybeSingle()
  const corpo = await corpoDoContato(db, evento.contato_id, nome, String(lista?.ac_id ?? evento.alvo))
  if (!corpo) return 0
  for (const w of alvos) {
    const registro = { webhook_id: w.id, contato_id: evento.contato_id, evento: nome, ensaio: w.status === 'ensaio', ok: false, resposta: '' }
    if (w.status === 'ensaio') { registro.ok = true; registro.resposta = 'ensaio: não foi chamado' }
    else if (!urlSegura(w.url)) registro.resposta = 'endereço não permitido'
    else {
      try {
        const res = await fetch(w.url, { method: 'POST', body: corpo, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
        registro.ok = res.ok
        registro.resposta = `resposta ${res.status}`
      } catch (e) {
        registro.resposta = e instanceof Error ? e.message.slice(0, 200) : 'sem resposta'
      }
    }
    await db.from('em_webhook_entregas').insert(registro)
  }
  return alvos.length
}
