import 'server-only'

import { createSign } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Sincronização com o Google Sheets, de hora em hora.
 *
 *   GOOGLE_SERVICE_ACCOUNT_JSON   chave (JSON) de uma conta de serviço do Google.
 * A planilha precisa ser compartilhada (Leitor) com o e-mail dessa conta.
 * As colunas são reconhecidas pelo título da primeira linha: Email, Nome,
 * Sobrenome, Telefone e o nome (ou a variável) de cada campo personalizado.
 */
type Conta = { client_email: string; private_key: string }

export function contaDoGoogle(): Conta | null {
  try {
    const c = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '') as Conta
    return c.client_email && c.private_key ? c : null
  } catch {
    return null
  }
}

async function token(conta: Conta, escrita = false): Promise<string> {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const agora = Math.floor(Date.now() / 1000)
  const base = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: conta.client_email, scope: escrita ? 'https://www.googleapis.com/auth/spreadsheets' : 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3000 })}`
  const assinatura = createSign('RSA-SHA256').update(base).sign(conta.private_key, 'base64url')
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${base}.${assinatura}` }), signal: AbortSignal.timeout(15_000),
  })
  const j = (await res.json()) as { access_token?: string; error_description?: string }
  if (!j.access_token) throw new Error(`O Google recusou a conta de serviço: ${j.error_description ?? res.status}`)
  return j.access_token
}

/** Aceita o endereço inteiro da planilha ou só o id. */
export function idDaPlanilha(valor: string): string | null {
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(valor) ?? /^([A-Za-z0-9_-]{20,})$/.exec(valor.trim())
  return m ? m[1] : null
}

const simples = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const FIXOS: Record<string, string[]> = {
  email: ['email', 'emailaddress', 'enderecodeemail'],
  nome: ['nome', 'firstname', 'primeironome', 'name'],
  sobrenome: ['sobrenome', 'lastname', 'ultimonome'],
  telefone: ['telefone', 'phone', 'celular', 'whatsapp', 'numerodetelefone', 'fone'],
}

type Planilha = { id: number; planilha_id: string; aba: string; listas: number[]; tags: number[]; atualizar: boolean; linhas_lidas: number }

export async function sincronizarPlanilha(db: SupabaseClient, p: Planilha, acesso: string, tudo = false): Promise<void> {
  const fim = (campos: Record<string, unknown>) => db.from('em_planilhas').update({ sincronizado_em: new Date().toISOString(), ...campos }).eq('id', p.id)
  try {
    const intervalo = encodeURIComponent(p.aba ? `'${p.aba.replace(/'/g, "''")}'` : 'A:ZZ')
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${p.planilha_id}/values/${intervalo}?majorDimension=ROWS`, { headers: { Authorization: `Bearer ${acesso}` }, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? 'Sem acesso: compartilhe a planilha com o e-mail da conta de serviço.' : `O Google respondeu ${res.status}.`)
    const valores = (((await res.json()) as { values?: string[][] }).values ?? []).filter((l) => l.some((v) => String(v ?? '').trim()))
    if (valores.length < 2) { await fim({ erro: null, resultado: { linhas: 0 }, linhas_lidas: Math.max(0, valores.length - 1) }); return }

    const { data: campos } = await db.from('em_campos').select('id,nome,variavel')
    const destinos = valores[0].map((titulo) => {
      const s = simples(String(titulo ?? ''))
      const fixo = Object.entries(FIXOS).find(([, nomes]) => nomes.includes(s))
      if (fixo) return fixo[0]
      const campo = (campos ?? []).find((c) => simples(c.nome) === s || simples(c.variavel) === s)
      return campo ? `campo:${campo.id}` : ''
    })
    if (!destinos.includes('email')) throw new Error('A planilha não tem uma coluna "Email" na primeira linha.')

    // Só as linhas novas; se a planilha encolheu (ou foi pedido), lê tudo de novo.
    const dados = valores.slice(1)
    const de = tudo || dados.length < p.linhas_lidas ? 0 : p.linhas_lidas
    const soma: Record<string, number> = {}
    for (let i = de; i < dados.length; i += 300) {
      const lote = dados.slice(i, i + 300).map((l) => {
        const o: { email: string; campos: Record<string, string>; [k: string]: unknown } = { email: '', campos: {} }
        destinos.forEach((d, col) => {
          const v = String(l[col] ?? '').trim()
          if (!d || !v) return
          if (d.startsWith('campo:')) o.campos[d.slice(6)] = v.slice(0, 5000)
          else o[d] = v.slice(0, 254)
        })
        return o
      })
      const { data, error } = await db.rpc('em_importar_arquivo', { p_linhas: lote, p_listas: p.listas, p_tags: p.tags, p_atualizar: p.atualizar })
      if (error) throw new Error('Falha ao gravar os contatos.')
      for (const [k, n] of Object.entries((data ?? {}) as Record<string, number>)) soma[k] = (soma[k] ?? 0) + Number(n)
    }
    await fim({ erro: null, resultado: soma, linhas_lidas: dados.length })
  } catch (e) {
    await fim({ erro: e instanceof Error ? e.message.slice(0, 300) : 'erro desconhecido' })
  }
}

export async function sincronizarPlanilhas(db: SupabaseClient, prazoMs: number, soId?: number, tudo = false): Promise<{ feitas: number; motivo: string }> {
  const inicio = Date.now()
  const conta = contaDoGoogle()
  if (!conta) return { feitas: 0, motivo: 'sem conta de serviço' }
  let q = db.from('em_planilhas').select('id,planilha_id,aba,listas,tags,atualizar,linhas_lidas').order('sincronizado_em', { ascending: true, nullsFirst: true })
  q = soId ? q.eq('id', soId) : q.eq('ativo', true)
  const { data } = await q
  if (!data?.length) return { feitas: 0, motivo: 'nenhuma planilha' }
  let acesso: string
  try { acesso = await token(conta) } catch (e) {
    const erro = e instanceof Error ? e.message.slice(0, 300) : 'erro'
    await db.from('em_planilhas').update({ erro }).in('id', data.map((p) => p.id))
    return { feitas: 0, motivo: erro }
  }
  let feitas = 0
  for (const p of data as Planilha[]) {
    if (Date.now() - inicio > prazoMs) break
    await sincronizarPlanilha(db, p, acesso, tudo)
    feitas++
  }
  return { feitas, motivo: 'ok' }
}

/**
 * Acrescenta uma linha no fim de uma aba (ação das automações). A planilha
 * precisa estar compartilhada como EDITOR com a conta de serviço.
 * Devolve null quando deu certo, ou o motivo da falha.
 */
export async function acrescentarLinha(planilhaId: string, aba: string, valores: string[]): Promise<string | null> {
  const conta = contaDoGoogle()
  if (!conta) return 'a conta de serviço do Google não está cadastrada'
  try {
    const acesso = await token(conta, true)
    const intervalo = encodeURIComponent(aba ? `'${aba.replace(/'/g, "''")}'!A1` : 'A1')
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${planilhaId}/values/${intervalo}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST', headers: { Authorization: `Bearer ${acesso}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ values: [valores] }), signal: AbortSignal.timeout(15_000),
    })
    if (res.ok) return null
    return res.status === 403 || res.status === 404 ? 'sem permissão: compartilhe a planilha como Editor com a conta de serviço' : `o Google respondeu ${res.status}`
  } catch (e) {
    return e instanceof Error ? e.message.slice(0, 200) : 'sem resposta'
  }
}
