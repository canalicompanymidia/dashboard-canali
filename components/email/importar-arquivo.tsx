'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'

import { concluirImportacao, importarLote, prepararTags, type LinhaImportada, type RelatorioImportacao } from '@/app/email/actions'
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
    { valor: 'email', rotulo: 'Email' },
    { valor: 'nome', rotulo: 'Nome' },
    { valor: 'sobrenome', rotulo: 'Sobrenome' },
    { valor: 'telefone', rotulo: 'Telefone' },
    ...campos.map((c) => ({ valor: `campo:${c.id}`, rotulo: c.nome })),
  ], [campos])

  async function aoEscolher(f: File | undefined) {
    setErro(null); setRelatorio(null); setFeitas(null)
    if (!f) return
    if (!/\.(csv|txt)$/i.test(f.name)) return setErro('Use um arquivo .csv. No Excel ou no Google Sheets: Arquivo → Salvar como → CSV.')
    const todas = lerCsv(await f.text())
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
    if (colEmail === -1) return setErro('Indique qual coluna é o Email.')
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
        <label htmlFor="arq" className="block text-sm font-medium">Arquivo CSV</label>
        <input id="arq" type="file" accept=".csv,.txt,text/csv" disabled={rodando} onChange={(e) => aoEscolher(e.target.files?.[0])} className="block w-full text-sm file:mr-3 file:h-9 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:text-sm file:font-medium" />
        <p className="text-xs text-muted-foreground">A primeira linha deve ter os títulos das colunas.</p>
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
              <label htmlFor="imp-listas" className="block text-sm font-medium">Inscrever nas listas</label>
              <select id="imp-listas" multiple size={5} disabled={rodando} value={escolhidas.map(String)} onChange={(e) => setEscolhidas(Array.from(e.target.selectedOptions, (o) => Number(o.value)))} className="w-full rounded-md border border-input bg-background p-1 text-sm">
                {listas.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">Ctrl ou ⌘ para marcar mais de uma. Quem cancelou a inscrição não é reinscrito.</p>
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
