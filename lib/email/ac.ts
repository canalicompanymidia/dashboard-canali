import 'server-only'

/**
 * Leitura da ActiveCampaign (API v3), só para a migração e o espelho.
 * O Hub nunca grava nada lá.
 *
 *   ACTIVECAMPAIGN_API_KEY   chave da conta (Configurações › Desenvolvedor)
 *   ACTIVECAMPAIGN_API_URL   opcional; padrão: a conta da Canali
 */
const URL_PADRAO = 'https://cassiocanali.api-us1.com'

export function acConfigurada(): boolean {
  return Boolean(process.env.ACTIVECAMPAIGN_API_KEY)
}

export async function acGet<T>(caminho: string, params: Record<string, string | number> = {}): Promise<T> {
  const chave = process.env.ACTIVECAMPAIGN_API_KEY
  if (!chave) throw new Error('ACTIVECAMPAIGN_API_KEY não configurada.')
  const base = (process.env.ACTIVECAMPAIGN_API_URL || URL_PADRAO).replace(/\/+$/, '')
  const url = new URL(`${base}/api/3/${caminho}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))

  // A API limita a 5 chamadas por segundo: em 429, espera e tenta de novo.
  for (let tentativa = 0; ; tentativa++) {
    const res = await fetch(url, {
      headers: { 'Api-Token': chave, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    })
    if (res.status === 429 && tentativa < 3) {
      await new Promise((r) => setTimeout(r, 1500 * (tentativa + 1)))
      continue
    }
    if (!res.ok) throw new Error(`ActiveCampaign ${res.status} em ${caminho}: ${(await res.text()).slice(0, 200)}`)
    return (await res.json()) as T
  }
}

/** Percorre uma coleção pequena (listas, tags, campos) inteira. */
export async function acTodos<T>(caminho: string, chave: string, extra: Record<string, string> = {}): Promise<{ itens: T[]; outros: Record<string, unknown[]> }> {
  const itens: T[] = []
  const outros: Record<string, unknown[]> = {}
  for (let offset = 0; ; offset += 100) {
    const r = await acGet<Record<string, unknown>>(caminho, { limit: 100, offset, ...extra })
    const pagina = (r[chave] as T[] | undefined) ?? []
    itens.push(...pagina)
    for (const [k, v] of Object.entries(r)) {
      if (k !== chave && k !== 'meta' && Array.isArray(v)) (outros[k] ??= []).push(...v)
    }
    if (pagina.length < 100) break
  }
  return { itens, outros }
}

const TIPOS: Record<string, string> = {
  text: 'texto',
  textarea: 'texto_longo',
  date: 'data',
  datetime: 'data_hora',
  dropdown: 'lista',
  listbox: 'multipla',
  radio: 'unica',
  checkbox: 'caixa',
  hidden: 'oculto',
}
export function tipoDoCampo(tipoAc: string): string {
  return TIPOS[tipoAc] ?? 'texto'
}

/** Código de origem da inscrição na ActiveCampaign → texto. */
const ORIGENS: Record<string, string> = {
  '1': 'importação', '2': 'sincronização', '3': 'manual', '4': 'API', '5': 'formulário',
  '6': 'formulário', '7': 'gatilho', '8': 'SMS', '9': 'automação', '10': 'edição em massa',
}
export function origemDaInscricao(sourceid: unknown): string {
  return ORIGENS[String(sourceid ?? '')] ?? ''
}

/** Data da ActiveCampaign → ISO, ou null quando vazia/zerada. */
export function dataAc(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor || valor.startsWith('0000')) return null
  const d = new Date(valor)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
