import Link from 'next/link'

import { criarAutomacao } from '@/app/email/actions'
import { DialogoForm } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, Selo, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { STATUS_AUTOMACAO } from '@/lib/email/automacao-tipos'
import { getAutomacoes } from '@/lib/email/dados'
import { fDataHora, fNum } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function AutomacoesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireColaborador()
  const sp = await searchParams
  const q = (sp.q ?? '').trim().toLowerCase()
  const todas = await getAutomacoes()
  const comPendencia = todas.filter((a) => a.pendencias).length
  const lista = todas.filter((a) => (!q || a.nome.toLowerCase().includes(q)) && (!sp.status || a.status === sp.status) && (sp.pend !== '1' || a.pendencias))
  const campo = 'h-11 rounded-md border border-input bg-background px-3 text-sm sm:h-9'
  return (
    <>
      <Cabecalho titulo="Automações" total={todas.length}>
        <DialogoForm gatilho="Criar automação" titulo="Criar automação" salvar="Continuar" acao={criarAutomacao} irPara="/email/automacoes/{id}"
          campos={[{ nome: 'nome', rotulo: 'Nome da automação', obrigatorio: true }]} />
      </Cabecalho>
      <form className="mb-3 flex flex-wrap gap-2" action="/email/automacoes">
        <input name="q" defaultValue={sp.q ?? ''} placeholder="Pesquisar automações" aria-label="Pesquisar automações" className={`${campo} min-w-0 flex-1 basis-64`} />
        <select name="status" defaultValue={sp.status ?? ''} aria-label="Status" className={campo}>
          <option value="">Status</option>
          {Object.entries(STATUS_AUTOMACAO).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
        </select>
        {comPendencia ? (
          <label className="flex items-center gap-2 px-1 text-sm">
            <input type="checkbox" name="pend" value="1" defaultChecked={sp.pend === '1'} /> Só com pendências <span className="tabular text-muted-foreground">({comPendencia})</span>
          </label>
        ) : null}
        <button className="h-11 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:h-9">Filtrar</button>
      </form>
      <Quadro>
        {lista.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={TH}>Status</th>
                <th className={`${TH} text-right`}>Em andamento</th>
                <th className={`${TH} text-right`}>Entraram</th>
                <th className={TH}>Alterada em</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((a) => (
                <tr key={a.id} className="hover:bg-accent/50">
                  <td className={TD}>
                    <Link href={`/email/automacoes/${a.id}`} className="font-medium hover:underline">{a.nome}</Link>
                    {a.pendencias ? <span className="ml-2"><Selo tom="ambar">Pendências</Selo></span> : null}
                  </td>
                  <td className={TD}><Selo status={a.status}>{STATUS_AUTOMACAO[a.status] ?? a.status}</Selo></td>
                  <td className={`${TD} tabular text-right`}>{fNum(a.ativas)}</td>
                  <td className={`${TD} tabular text-right`}>{fNum(a.total)}</td>
                  <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(a.atualizado_em)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio>{todas.length ? 'Nenhuma automação com esse filtro.' : 'Nenhuma automação ainda.'}</Vazio>
        )}
      </Quadro>
    </>
  )
}
