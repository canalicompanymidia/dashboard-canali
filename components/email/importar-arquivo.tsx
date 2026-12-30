'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'

import { concluirImportacao, importarLote, prepararTags, type LinhaImportada, type RelatorioImportacao } from '@/app/email/actions'
import { SeletorTags } from '@/components/email/construtor-segmento'
import { Button } from '@/components/ui/button'

type Item = { id: number; nome: string }
type CampoItem = Item & { variavel: string }

const entrada = 'h-9 min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring'
const fNum = (n: number) => new Intl.NumberFormat('pt-BR').format(n)
const LOTE = 300
const ZERO: RelatorioImportacao = { linhas: 0, repetidos: 0, invalidos: 0, bloqueados: 0, novos: 0, atualizados: 0, ignorados: 0 }

/** CSV com aspas, quebras de linha dentro de aspas e separador , ; ou tab. */
function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^\uFEFF/, '')
  const primeira = t.slice(0, t.search(/\r?\n/) === -1 ? t.length : t.search(/\r?\n/))
  const sep = [';', '\t', ','].map((s) => [s, primeira.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const linhas: string[][] = []
  let linha: string[] = []
  let campo = ''
  let aspas = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++ }
      else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === sep) { linha.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      linha.push(campo); campo = ''
      if (linha.some((v) => v.trim())) linhas.push(linha)
      linha = []
    } else campo += c
  }
  linha.push(campo)
  if (linha.some((v) => v.trim())) linhas.push(linha)
  return linhas
}

/**
 * Excel (.xlsx) sem biblioteca: o arquivo é um zip de XML. Lê a primeira
 * planilha. Datas chegam como o número que o Excel guarda; para datas,
 * prefira formatar a coluna como texto ou usar CSV.
 */
async function lerXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const v = new DataView(buf)
  const bytes = new Uint8Array(buf)
  let fim = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break }
  if (fim < 0) throw new Error('Arquivo Excel inválido.')
  const total = v.getUint16(fim + 10, true)
  let pos = v.getUint32(fim + 16, true)
  const entradas = new Map<string, { metodo: number; tamanho: number; local: number }>()
  for (let n = 0; n < total && v.getUint32(pos, true) === 0x02014b50; n++) {
    const nomeLen = v.getUint16(pos + 28, true)
    const nome = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nomeLen))
    entradas.set(nome, { metodo: v.getUint16(pos + 10, true), tamanho: v.getUint32(pos + 20, true), local: v.getUint32(pos + 42, true) })
    pos += 46 + nomeLen + v.getUint16(pos + 30, true) + v.getUint16(pos + 32, true)
  }
  const ler = async (nome: string): Promise<string | null> => {
    const e = entradas.get(nome)
    if (!e) return null
    const inicio = e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true)
    const dados = bytes.subarray(inicio, inicio + e.tamanho)
    if (e.metodo === 0) return new TextDecoder().decode(dados)
    if (e.metodo !== 8) throw new Error('Arquivo Excel com compressão não suportada.')
    const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Response(fluxo).text()
  }
  const xml = (t: string) => new DOMParser().parseFromString(t, 'application/xml')
  const comuns = await ler('xl/sharedStrings.xml')
  const textos = comuns ? [...xml(comuns).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('')) : []
  const folha = [...entradas.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0]
  const conteudo = folha ? await ler(folha) : null
  if (!conteudo) throw new Error('O arquivo Excel não tem planilha.')
  const linhas: string[][] = []
  for (const row of xml(conteudo).getElementsByTagName('row')) {
    const linha: string[] = []
    for (const c of row.getElementsByTagName('c')) {
      const letras = (c.getAttribute('r') ?? '').replace(/\d+/g, '')
      let col = 0
      for (const ch of letras) col = col * 26 + (ch.charCodeAt(0) - 64)
      const tipo = c.getAttribute('t')
      const valor = c.getElementsByTagName('v')[0]?.textContent ?? ''
      const texto = tipo === 's' ? (textos[Number(valor)] ?? '') : tipo === 'inlineStr' ? [...c.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('') : valor
      linha[Math.max(0, col - 1)] = texto
    }
    const cheia = Array.from(linha, (x) => x ?? '')
    if (cheia.some((x) => x.trim())) linhas.push(cheia)
  }
  return linhas
}

const simples = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const FIXOS: Record<string, string[]> = {
  email: ['email', 'emailaddress', 'endereçodeemail', 'enderecodeemail'],
  nome: ['nome', 'firstname', 'primeironome', 'name'],
  sobrenome: ['sobrenome', 'lastname', 'ultimonome'],
  telefone: ['telefone', 'phone', 'celular', 'whatsapp', 'numerodetelefone', 'fone'],
}

export function ImportarArquivo({ listas, campos }: { listas: Item[]; campos: CampoItem[] }) {
  const [arquivo, setArquivo] = useState('')
  const [cabecalho, setCabecalho] = useState<string[]>([])
  const [linhas, setLinhas] = useState<string[][]>([])
  const [mapa, setMapa] = useState<string[]>([])
  const [escolhidas, setEscolhidas] = useState<number[]>([])
  const [tags, setTags] = useState('')
  const [atualizar, setAtualizar] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [feitas, setFeitas] = useState<number | null>(null)
  const [relatorio, setRelatorio] = useState<RelatorioImportacao | null>(null)

  const destinos = useMemo(() => [
    { valor: '', rotulo: 'Não importar' },
    { valor: 'email', rotulo: 'E-mail' },
    { valor: 'nome', rotulo: 'Nome' },
    { valor: 'sobrenome', rotulo: 'Sobrenome' },
    { valor: 'telefone', rotulo: 'Telefone' },
    ...campos.map((c) => ({ valor: `campo:${c.id}`, rotulo: c.nome })),
  ], [campos])

  async function aoEscolher(f: File | undefined) {
    setErro(null); setRelatorio(null); setFeitas(null)
    if (!f) return
    if (!/\.(csv|txt|xlsx)$/i.test(f.name)) return setErro('Use um arquivo .csv ou .xlsx.')
    let todas: string[][]
    try {
      todas = /\.xlsx$/i.test(f.name) ? await lerXlsx(await f.arrayBuffer()) : lerCsv(await f.text())
    } catch (e) {
      return setErro(e instanceof Error ? e.message : 'Não foi possível ler o arquivo.')
    }
    if (todas.length < 2) return setErro('O arquivo precisa ter a linha de títulos e pelo menos um contato.')
    const cab = todas[0].map((c) => c.trim())
    setArquivo(f.name)
    setCabecalho(cab)
    setLinhas(todas.slice(1))
    setMapa(cab.map((c) => {
      const s = simples(c)
      const fixo = Object.entries(FIXOS).find(([, nomes]) => nomes.includes(s))
      if (fixo) return fixo[0]
      const campo = campos.find((k) => simples(k.nome) === s || simples(k.variavel) === s)
      return campo ? `campo:${campo.id}` : ''
    }))
  }

  const colEmail = mapa.indexOf('email')
  const rodando = feitas != null && !relatorio

  async function importar() {
    setErro(null)
    if (colEmail === -1) return setErro('Indique qual coluna é o E-mail.')
    setFeitas(0)
    const nomes = tags.split(',').map((t) => t.trim()).filter(Boolean)
    const t = await prepararTags(nomes)
    if (!t.ok) { setFeitas(null); return setErro(t.erro) }
    const soma = { ...ZERO }
    for (let i = 0; i < linhas.length; i += LOTE) {
      const lote: LinhaImportada[] = linhas.slice(i, i + LOTE).map((l) => {
        const o: LinhaImportada = { email: '', campos: {} }
        mapa.forEach((destino, col) => {
          const v = (l[col] ?? '').trim()
          if (!destino || !v) return
          if (destino.startsWith('campo:')) o.campos![destino.slice(6)] = v
          else (o as Record<string, unknown>)[destino] = v
        })
        return o
      })
      const r = await importarLote({ listas: escolhidas, tags: t.ids, atualizar }, lote)
      if (!r.ok) { setFeitas(null); return setErro(`${r.erro} Pararam na linha ${fNum(i + 2)}; as anteriores já entraram.`) }
      for (const k of Object.keys(soma) as (keyof RelatorioImportacao)[]) soma[k] += r.relatorio[k] ?? 0
      setFeitas(Math.min(i + LOTE, linhas.length))
    }
    await concluirImportacao()
    setRelatorio(soma)
  }

  if (relatorio) {
    const itens: [string, number][] = [
      ['Novos contatos', relatorio.novos],
      ['Atualizados', relatorio.atualizados],
      ['Já existiam (não alterados)', relatorio.ignorados],
      ['Bloqueados (descadastrados ou devolvidos)', relatorio.bloqueados],
      ['E-mail inválido', relatorio.invalidos],
      ['Repetidos no arquivo', relatorio.repetidos],
    ]
    return (
      <div className="max-w-xl space-y-4 rounded-xl border border-border bg-card p-4">
        <p className="text-sm font-medium" role="status">Importação concluída: {fNum(relatorio.linhas)} linhas lidas de {arquivo}.</p>
        <dl className="divide-y divide-border text-sm">
          {itens.filter(([, n], i) => i < 2 || n > 0).map(([rotulo, n]) => (
            <div key={rotulo} className="flex justify-between py-1.5"><dt className="text-muted-foreground">{rotulo}</dt><dd className="tabular font-medium">{fNum(n)}</dd></div>
          ))}
        </dl>
        <div className="flex gap-2">
          <Button asChild><Link href="/email/contatos">Ver contatos</Link></Button>
          <Button variant="outline" onClick={() => { setRelatorio(null); setFeitas(null); setLinhas([]); setCabecalho([]); setArquivo('') }}>Importar outro arquivo</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="space-y-1.5">
        <label htmlFor="arq" className="block text-sm font-medium">Arquivo CSV ou Excel (.xlsx)</label>
        <input id="arq" type="file" accept=".csv,.txt,.xlsx,text/csv" disabled={rodando} onChange={(e) => aoEscolher(e.target.files?.[0])} className="block w-full text-sm file:mr-3 file:h-9 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:text-sm file:font-medium" />
        <p className="text-xs text-muted-foreground">A primeira linha deve ter os títulos das colunas. No Excel, vale a primeira planilha.</p>
      </div>

      {cabecalho.length ? (
        <>
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Mapear campos <span className="tabular font-normal text-muted-foreground">({fNum(linhas.length)} contatos no arquivo)</span></h3>
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                    <th className="px-3 py-2">Coluna do arquivo</th><th className="px-3 py-2">Exemplo</th><th className="px-3 py-2">Campo no Hub</th>
                  </tr>
                </thead>
                <tbody>
                  {cabecalho.map((c, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="px-3 py-1.5 font-medium">{c || `Coluna ${i + 1}`}</td>
                      <td className="max-w-[180px] truncate px-3 py-1.5 text-muted-foreground">{linhas[0]?.[i] ?? ''}</td>
                      <td className="px-3 py-1.5">
                        <select aria-label={`Campo para ${c}`} value={mapa[i] ?? ''} disabled={rodando} onChange={(e) => setMapa((m) => m.map((v, j) => (j === i ? e.target.value : e.target.value && v === e.target.value ? '' : v)))} className={`${entrada} w-full`}>
                          {destinos.map((d) => <option key={d.valor} value={d.valor}>{d.rotulo}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Inscrever nas listas</span>
              <div className="flex"><SeletorTags nome="lista" tags={listas} ids={escolhidas} aoMudar={setEscolhidas} /></div>
              <p className="text-xs text-muted-foreground">Quem cancelou a inscrição não é reinscrito.</p>
            </div>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="imp-tags" className="block text-sm font-medium">Adicionar tags</label>
                <input id="imp-tags" value={tags} disabled={rodando} onChange={(e) => setTags(e.target.value)} placeholder="Separadas por vírgula" className={`${entrada} w-full`} />
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={atualizar} disabled={rodando} onChange={(e) => setAtualizar(e.target.checked)} />
                <span>Atualizar contatos existentes<span className="block text-xs text-muted-foreground">Sem marcar, quem já está no Hub não é alterado.</span></span>
              </label>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
            <Button onClick={importar} disabled={rodando}>{rodando ? `Importando… ${fNum(feitas ?? 0)} de ${fNum(linhas.length)}` : 'Importar agora'}</Button>
            {rodando ? <span className="text-xs text-muted-foreground">Não feche esta página.</span> : null}
          </div>
        </>
      ) : null}
      {erro ? <p className="text-sm text-destructive" role="alert">{erro}</p> : null}
    </div>
  )
}
