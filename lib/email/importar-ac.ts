import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { acGet, acTodos, dataAc, origemDaInscricao, tipoDoCampo } from '@/lib/email/ac'

/**
 * Carga inicial da ActiveCampaign, em fases, retomável:
 *   meta       listas, tags e campos
 *   contatos   contatos ATIVOS (inscritos em alguma lista), com tags, listas e campos
 *   bloq2      descadastrados → em_bloqueios
 *   bloq3      devolvidos (bounce) → em_bloqueios
 *   fim
 * O estado fica em em_sync['importar_ac']. O cron chama a cada minuto e
 * cada chamada trabalha até o prazo; a seguinte continua de onde parou.
 */
export type EstadoImportacao = {
  fase: 'parado' | 'meta' | 'contatos' | 'bloq2' | 'bloq3' | 'fim'
  cursor: number
  contatos: number
  bloqueios: number
  erro: string | null
  rodando_desde: string | null
  iniciado_em: string | null
  terminado_em: string | null
}
export const ESTADO_INICIAL: EstadoImportacao = {
  fase: 'parado', cursor: 0, contatos: 0, bloqueios: 0, erro: null,
  rodando_desde: null, iniciado_em: null, terminado_em: null,
}
const CHAVE = 'importar_ac'

export async function lerEstado(db: SupabaseClient): Promise<EstadoImportacao> {
  const { data } = await db.from('em_sync').select('valor').eq('chave', CHAVE).maybeSingle()
  return { ...ESTADO_INICIAL, ...((data?.valor as Partial<EstadoImportacao>) ?? {}) }
}
export async function gravarEstado(db: SupabaseClient, estado: EstadoImportacao) {
  await db.from('em_sync').upsert({ chave: CHAVE, valor: estado, atualizado_em: new Date().toISOString() })
}

type AcContato = { id: string; email: string; firstName?: string; lastName?: string; phone?: string; cdate?: string; udate?: string }

async function importarMeta(db: SupabaseClient) {
  const listas = await acTodos<{ id: string; name: string; sender_url?: string; sender_reminder?: string; cdate?: string }>('lists', 'lists')
  if (listas.itens.length) {
    const { error } = await db.from('em_listas').upsert(
      listas.itens.map((l) => ({
        ac_id: Number(l.id), nome: l.name ?? '', url: l.sender_url ?? '', lembrete: l.sender_reminder ?? '',
        criado_em: dataAc(l.cdate) ?? new Date().toISOString(),
      })),
      { onConflict: 'ac_id' },
    )
    if (error) throw new Error('listas: ' + error.message)
  }

  const tags = await acTodos<{ id: string; tag: string; description?: string; tagType?: string; cdate?: string }>('tags', 'tags')
  // Nome é único sem diferenciar maiúsculas: em duplicata, fica a primeira.
  const vistos = new Set<string>()
  const linhasTag = tags.itens
    .filter((t) => (t.tagType ?? 'contact') === 'contact' && (t.tag ?? '').trim())
    .filter((t) => { const k = t.tag.trim().toLowerCase(); if (vistos.has(k)) return false; vistos.add(k); return true })
    .map((t) => ({ ac_id: Number(t.id), nome: t.tag.trim(), descricao: t.description ?? '', criado_em: dataAc(t.cdate) ?? new Date().toISOString() }))
  for (let i = 0; i < linhasTag.length; i += 500) {
    const { error } = await db.from('em_tags').upsert(linhasTag.slice(i, i + 500), { onConflict: 'ac_id' })
    if (error) throw new Error('tags: ' + error.message)
  }

  const campos = await acTodos<{ id: string; title: string; type: string; perstag?: string; ordernum?: string }>('fields', 'fields', { include: 'options' })
  const opcoes = (campos.outros.fieldOptions ?? []) as { field: string; label?: string; value?: string }[]
  const usadas = new Set<string>()
  const linhasCampo = campos.itens.map((c) => {
    let variavel = (c.perstag || `CAMPO_${c.id}`).toUpperCase()
    if (usadas.has(variavel)) variavel = `${variavel}_${c.id}`
    usadas.add(variavel)
    return {
      ac_id: Number(c.id), nome: c.title ?? '', tipo: tipoDoCampo(c.type), variavel, ordem: Number(c.ordernum ?? 0) || 0,
      opcoes: opcoes.filter((o) => String(o.field) === String(c.id)).map((o) => o.value ?? o.label ?? '').filter(Boolean),
    }
  })
  if (linhasCampo.length) {
    const { error } = await db.from('em_campos').upsert(linhasCampo, { onConflict: 'ac_id' })
    if (error) throw new Error('campos: ' + error.message)
  }
}

/**
 * Uma página de contatos. Devolve o maior id lido (0 = acabou).
 * Sem `alteradosDesde`: carga inicial, só ativos. Com: espelho, qualquer
 * status, e o banco decide quem entra.
 */
async function importarPaginaDeContatos(db: SupabaseClient, cursor: number, campoPorAc: Map<string, string>, alteradosDesde?: string): Promise<{ ultimo: number; gravados: number }> {
  const filtro: Record<string, string | number> = alteradosDesde ? { 'filters[updated_after]': alteradosDesde } : { status: 1 }
  const r = await acGet<{
    contacts?: AcContato[]
    contactTags?: { contact: string; tag: string }[]
    contactLists?: { contact: string; list: string; status: string; sdate?: string; udate?: string; sourceid?: string }[]
    fieldValues?: { contact: string; field: string; value?: string }[]
  }>('contacts', { ...filtro, limit: 100, 'orders[id]': 'ASC', id_greater: cursor, include: 'contactTags,contactLists,fieldValues' })

  const contatos = r.contacts ?? []
  if (!contatos.length) return { ultimo: 0, gravados: 0 }

  const tags = new Map<string, string[]>()
  for (const t of r.contactTags ?? []) (tags.get(t.contact) ?? tags.set(t.contact, []).get(t.contact)!).push(t.tag)
  const listas = new Map<string, unknown[]>()
  for (const l of r.contactLists ?? []) {
    ;(listas.get(l.contact) ?? listas.set(l.contact, []).get(l.contact)!).push({
      ac_id: l.list, status: l.status, inscrito_em: dataAc(l.sdate), cancelado_em: dataAc(l.udate), origem: origemDaInscricao(l.sourceid),
    })
  }
  const campos = new Map<string, Record<string, string>>()
  for (const f of r.fieldValues ?? []) {
    const id = campoPorAc.get(String(f.field))
    if (!id || !f.value) continue
    ;(campos.get(f.contact) ?? campos.set(f.contact, {}).get(f.contact)!)[id] = f.value
  }

  const lote = contatos.map((c) => ({
    ac_id: Number(c.id), email: c.email, nome: c.firstName ?? '', sobrenome: c.lastName ?? '', telefone: c.phone ?? '',
    criado_em: dataAc(c.cdate), atualizado_em: dataAc(c.udate),
    campos: campos.get(c.id) ?? {}, tags: tags.get(c.id) ?? [], listas: listas.get(c.id) ?? [],
  }))
  const { data, error } = await db.rpc(alteradosDesde ? 'em_espelhar_contatos' : 'em_importar_contatos', { p_lote: lote })
  if (error) throw new Error('contatos: ' + error.message)
  return { ultimo: Math.max(...contatos.map((c) => Number(c.id))), gravados: Number(data ?? 0) }
}

/** Uma página de descadastrados (status 2) ou devolvidos (3) → bloqueios. */
async function importarPaginaDeBloqueios(db: SupabaseClient, status: 2 | 3, cursor: number): Promise<{ ultimo: number; gravados: number }> {
  const r = await acGet<{ contacts?: AcContato[] }>('contacts', { status, limit: 100, 'orders[id]': 'ASC', id_greater: cursor })
  const contatos = r.contacts ?? []
  if (!contatos.length) return { ultimo: 0, gravados: 0 }
  const vistos = new Set<string>()
  const linhas = contatos
    .map((c) => (c.email ?? '').trim().toLowerCase())
    .filter((e) => e && !vistos.has(e) && vistos.add(e))
    .map((email) => ({ email, motivo: status === 2 ? 'descadastro' : 'bounce', origem: 'activecampaign' }))
  if (linhas.length) {
    const { error } = await db.from('em_bloqueios').upsert(linhas, { onConflict: 'email', ignoreDuplicates: true })
    if (error) throw new Error('bloqueios: ' + error.message)
  }
  return { ultimo: Math.max(...contatos.map((c) => Number(c.id))), gravados: linhas.length }
}

/** Trabalha até `prazoMs` e devolve o estado gravado. */
export async function rodarImportacao(db: SupabaseClient, prazoMs: number): Promise<EstadoImportacao> {
  const inicio = Date.now()
  let estado = await lerEstado(db)
  if (estado.fase === 'parado' || estado.fase === 'fim') return estado
  // Outra chamada ainda trabalhando: não entra junto.
  if (estado.rodando_desde && Date.now() - new Date(estado.rodando_desde).getTime() < 70_000) return estado

  estado = { ...estado, rodando_desde: new Date().toISOString(), erro: null }
  await gravarEstado(db, estado)

  try {
    if (estado.fase === 'meta') {
      await importarMeta(db)
      estado = { ...estado, fase: 'contatos', cursor: 0 }
      await gravarEstado(db, estado)
    }

    let campoPorAc: Map<string, string> | null = null
    while (Date.now() - inicio < prazoMs && estado.fase !== 'fim') {
      if (estado.fase === 'contatos') {
        if (!campoPorAc) {
          const { data } = await db.from('em_campos').select('id, ac_id')
          campoPorAc = new Map((data ?? []).map((c) => [String(c.ac_id), String(c.id)]))
        }
        const p = await importarPaginaDeContatos(db, estado.cursor, campoPorAc)
        estado = p.ultimo
          ? { ...estado, cursor: p.ultimo, contatos: estado.contatos + p.gravados }
          : { ...estado, fase: 'bloq2', cursor: 0 }
      } else {
        const status = estado.fase === 'bloq2' ? 2 : 3
        const p = await importarPaginaDeBloqueios(db, status, estado.cursor)
        estado = p.ultimo
          ? { ...estado, cursor: p.ultimo, bloqueios: estado.bloqueios + p.gravados }
          : status === 2
            ? { ...estado, fase: 'bloq3', cursor: 0 }
            : { ...estado, fase: 'fim', cursor: 0, terminado_em: new Date().toISOString() }
      }
      // Grava o cursor a cada página: se a função cair, perde no máximo uma.
      await gravarEstado(db, { ...estado, rodando_desde: new Date().toISOString() })
    }
  } catch (e) {
    estado = { ...estado, erro: e instanceof Error ? e.message.slice(0, 500) : 'erro desconhecido' }
  }
  estado = { ...estado, rodando_desde: null }
  await gravarEstado(db, estado)
  return estado
}

/* ---------- espelho: o que mudou na ActiveCampaign desde a última passada ---------- */

export type EstadoEspelho = {
  desde: string | null
  proximo_desde: string | null
  cursor: number
  contatos: number
  meta_em: string | null
  ultimo_em: string | null
  erro: string | null
  rodando_desde: string | null
}
const ESPELHO_INICIAL: EstadoEspelho = { desde: null, proximo_desde: null, cursor: 0, contatos: 0, meta_em: null, ultimo_em: null, erro: null, rodando_desde: null }

export async function lerEspelho(db: SupabaseClient): Promise<EstadoEspelho> {
  const { data } = await db.from('em_sync').select('valor').eq('chave', 'espelho_ac').maybeSingle()
  return { ...ESPELHO_INICIAL, ...((data?.valor as Partial<EstadoEspelho>) ?? {}) }
}
const gravarEspelho = (db: SupabaseClient, e: EstadoEspelho) =>
  db.from('em_sync').upsert({ chave: 'espelho_ac', valor: e, atualizado_em: new Date().toISOString() })

/** Data com fuso explícito, como a API pede. */
const comFuso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, '+00:00')

/**
 * Uma passada do espelho (ou parte dela, até `prazoMs`). Só roda depois
 * que a carga dos contatos ativos terminou.
 */
export async function rodarEspelho(db: SupabaseClient, prazoMs: number): Promise<EstadoEspelho | null> {
  const inicio = Date.now()
  const carga = await lerEstado(db)
  if (!['bloq2', 'bloq3', 'fim'].includes(carga.fase)) return null
  let e = await lerEspelho(db)
  if (e.rodando_desde && Date.now() - new Date(e.rodando_desde).getTime() < 70_000) return e
  e = { ...e, rodando_desde: new Date().toISOString(), erro: null }
  await gravarEspelho(db, e)

  try {
    // Primeira vez: tudo o que mudou desde um pouco antes do início da carga.
    if (!e.desde) e.desde = comFuso(new Date(new Date(carga.iniciado_em ?? Date.now()).getTime() - 15 * 60_000))
    // Listas, tags e campos novos: uma vez por hora.
    if (!e.meta_em || Date.now() - new Date(e.meta_em).getTime() > 3_600_000) {
      await importarMeta(db)
      e.meta_em = new Date().toISOString()
    }
    const { data } = await db.from('em_campos').select('id, ac_id')
    const campoPorAc = new Map((data ?? []).filter((c) => c.ac_id != null).map((c) => [String(c.ac_id), String(c.id)]))

    // A próxima passada recomeça 2 minutos antes do início desta: nada escapa entre uma e outra.
    if (e.cursor === 0) e.proximo_desde = comFuso(new Date(Date.now() - 2 * 60_000))
    while (Date.now() - inicio < prazoMs) {
      const p = await importarPaginaDeContatos(db, e.cursor, campoPorAc, e.desde ?? comFuso(new Date(0)))
      if (!p.ultimo) {
        e = { ...e, desde: e.proximo_desde ?? e.desde, cursor: 0, ultimo_em: new Date().toISOString() }
        break
      }
      e = { ...e, cursor: p.ultimo, contatos: e.contatos + p.gravados }
      await gravarEspelho(db, { ...e, rodando_desde: new Date().toISOString() })
    }
  } catch (err) {
    e = { ...e, erro: err instanceof Error ? err.message.slice(0, 500) : 'erro desconhecido' }
  }
  e = { ...e, rodando_desde: null }
  await gravarEspelho(db, e)
  return e
}
