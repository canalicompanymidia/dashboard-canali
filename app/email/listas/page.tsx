import Link from 'next/link'

import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { getListas } from '@/lib/email/dados'
import { fData, fNum } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function ListasPage() {
  const listas = await getListas()
  return (
    <>
      <Cabecalho titulo="Listas" total={listas.length} />
      <Quadro>
        {listas.length ? (
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={`${TH} text-right`}>Contatos ativos</th>
                <th className={`${TH} text-right`}>Total</th>
                <th className={TH}>Data de criação</th>
              </tr>
            </thead>
            <tbody>
              {listas.map((l) => (
                <tr key={l.id} className="hover:bg-accent/50">
                  <td className={TD}>
                    <Link href={`/email/contatos?lista=${l.id}&status=1`} className="font-medium hover:underline">{l.nome}</Link>
                    {l.descricao ? <span className="block text-xs text-muted-foreground">{l.descricao}</span> : null}
                  </td>
                  <td className={`${TD} tabular text-right`}>{fNum(l.ativos)}</td>
                  <td className={`${TD} tabular text-right text-muted-foreground`}>{fNum(l.total)}</td>
                  <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fData(l.criado_em)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio>Nenhuma lista ainda.</Vazio>
        )}
      </Quadro>
    </>
  )
}
