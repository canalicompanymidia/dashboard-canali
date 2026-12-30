import Link from 'next/link'

import { excluirSegmento } from '@/app/email/actions'
import { BotaoAcao } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { getSegmentos } from '@/lib/email/dados'
import { fDataHora, fNum } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function SegmentosPage() {
  const colab = await requireColaborador()
  const segmentos = await getSegmentos()
  return (
    <>
      <Cabecalho titulo="Segmentos" total={segmentos.length}>
        <Link href="/email/segmentos/novo" className="flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90">
          Criar segmento
        </Link>
      </Cabecalho>
      <Quadro>
        {segmentos.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={`${TH} text-right`}>Contatos</th>
                <th className={TH}>Contado em</th>
                <th className={TH}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {segmentos.map((s) => (
                <tr key={s.id} className="hover:bg-accent/50">
                  <td className={TD}><Link href={`/email/segmentos/${s.id}`} className="font-medium hover:underline">{s.nome}</Link></td>
                  <td className={`${TD} tabular text-right`}>{s.contatos != null ? fNum(s.contatos) : '—'}</td>
                  <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{s.contado_em ? fDataHora(s.contado_em) : '—'}</td>
                  <td className={`${TD} text-right whitespace-nowrap`}>
                    {colab.papel === 'admin' ? (
                      <BotaoAcao acao={excluirSegmento.bind(null, s.id)} confirmar="Excluir o segmento?" lixeira>Excluir</BotaoAcao>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio dica='Clique em "Criar segmento", no alto da página.'>Nenhum segmento ainda.</Vazio>
        )}
      </Quadro>
    </>
  )
}
