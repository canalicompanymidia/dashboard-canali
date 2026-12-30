import 'server-only'

import { getSupabaseAdminClient } from '@/lib/supabase/server'

/**
 * Regras "evento da Hotmart → lista e tags". Chamado pelo webhook da
 * Hotmart depois da conferência do segredo. Nunca derruba o webhook de
 * vendas: qualquer falha aqui é engolida.
 */
export const EVENTOS_HOTMART: { valor: string; rotulo: string }[] = [
  { valor: 'PURCHASE_APPROVED', rotulo: 'Compra aprovada' },
  { valor: 'PURCHASE_COMPLETE', rotulo: 'Compra completa (fim da garantia)' },
  { valor: 'PURCHASE_BILLET_PRINTED', rotulo: 'Boleto ou Pix gerado' },
  { valor: 'PURCHASE_OUT_OF_SHOPPING_CART', rotulo: 'Abandono de carrinho' },
  { valor: 'PURCHASE_DELAYED', rotulo: 'Pagamento atrasado' },
  { valor: 'PURCHASE_EXPIRED', rotulo: 'Compra expirada' },
  { valor: 'PURCHASE_CANCELED', rotulo: 'Compra cancelada' },
  { valor: 'PURCHASE_REFUNDED', rotulo: 'Reembolso' },
  { valor: 'PURCHASE_CHARGEBACK', rotulo: 'Chargeback' },
  { valor: 'PURCHASE_PROTEST', rotulo: 'Pedido de reembolso' },
]

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const txt = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')

export async function aplicarRegrasHotmart(json: Record<string, unknown>): Promise<void> {
  try {
    const evento = txt(json.event).toUpperCase()
    const dados = rec(json.data)
    const comprador = rec(dados.buyer)
    const email = txt(comprador.email).toLowerCase()
    if (!evento || !email) return
    const db = getSupabaseAdminClient()
    if (!db) return
    const { data: regras } = await db.from('em_regras_hotmart').select('id,produto_id,lista_id,tags,status').eq('evento', evento).neq('status', 'inativo')
    const produto = txt(rec(dados.product).id)
    const valem = (regras ?? []).filter((r) => !r.produto_id || r.produto_id === produto)
    if (!valem.length) return

    const ativas = valem.filter((r) => r.status === 'ativo')
    if (ativas.length) {
      const nome = txt(comprador.first_name) || txt(comprador.name).split(' ')[0] || ''
      const sobrenome = txt(comprador.last_name) || txt(comprador.name).split(' ').slice(1).join(' ')
      const telefone = (txt(comprador.checkout_phone_code) + txt(comprador.checkout_phone)) || txt(comprador.phone)
      const listas = [...new Set(ativas.map((r) => r.lista_id).filter((x): x is number => x != null))]
      const tags = [...new Set(ativas.flatMap((r) => (r.tags ?? []) as number[]))]
      // A mesma entrada da importação: respeita bloqueios e não reinscreve quem cancelou.
      await db.rpc('em_importar_arquivo', { p_linhas: [{ email, nome, sobrenome, telefone }], p_listas: listas, p_tags: tags, p_atualizar: true })
    }
    await db.rpc('em_regra_hotmart_contar', { p_ids: valem.map((r) => r.id) })
  } catch {
    // As regras de e-mail não podem atrapalhar o registro da venda.
  }
}
