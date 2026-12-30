import Link from 'next/link'

import { criarCampanha, salvarLimitesDeEnvio } from '@/app/email/actions'
import { DialogoForm } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { STATUS_CAMPANHA, getCampanhas } from '@/lib/email/dados'
import { enviadosHoje, lerConfigEnvio } from '@/lib/email/envio'
import { fDataHora, fNum } from '@/lib/email/formato'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const pct = (parte: number, todo: number) => (todo ? `${((parte / todo) * 100).toFixed(1).replace('.', ',')}%` : '—')

export default async function CampanhasPage() {
  const colab = await requireColaborador()
  const db = getSupabaseAdminClient()
  const [campanhas, config, hoje] = await Promise.all([getCampanhas(), db ? lerConfigEnvio(db) : null, db ? enviadosHoje(db) : 0])
  return (
    <>
      <Cabecalho titulo="Campanhas" total={campanhas.length}>
        <DialogoForm gatilho="Criar uma campanha" titulo="Criar uma campanha" salvar="Continuar" acao={criarCampanha} irPara="/email/campanhas/{id}"
          campos={[{ nome: 'nome', rotulo: 'Nome da campanha', obrigatorio: true, ajuda: 'Só a equipe vê.' }]} />
      </Cabecalho>

      {config ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span className="tabular">Enviados hoje: <b className="text-foreground">{fNum(hoje)}</b> de {fNum(config.por_dia)}</span>
          {colab.papel === 'admin' ? (
            <DialogoForm gatilho="Limites" variante="ghost" titulo="Limites de envio" acao={salvarLimitesDeEnvio}
              campos={[
                { nome: 'por_dia', rotulo: 'E-mails por dia', valor: String(config.por_dia), obrigatorio: true, ajuda: 'Controle do aquecimento: suba aos poucos. O que passar do limite sai no dia seguinte.' },
                { nome: 'por_minuto', rotulo: 'E-mails por minuto', valor: String(config.por_minuto), obrigatorio: true },
              ]} />
          ) : null}
        </div>
      ) : null}

      <Quadro>
        {campanhas.length ? (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={TH}>Status</th>
                <th className={`${TH} text-right`}>Enviados</th>
                <th className={`${TH} text-right`}>Aberturas</th>
                <th className={`${TH} text-right`}>Cliques</th>
                <th className={TH}>Data</th>
              </tr>
            </thead>
            <tbody>
              {campanhas.map((k) => (
                <tr key={k.id} className="hover:bg-accent/50">
                  <td className={TD}>
                    <Link href={`/email/campanhas/${k.id}`} className="font-medium hover:underline">{k.nome}</Link>
                    {k.assunto ? <span className="block max-w-md truncate text-xs text-muted-foreground">{k.assunto}</span> : null}
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    <span className={k.status === 'pausada' && k.erro ? 'text-destructive' : k.status === 'rascunho' ? 'text-muted-foreground' : ''}>{STATUS_CAMPANHA[k.status] ?? k.status}</span>
                  </td>
                  <td className={`${TD} tabular text-right`}>{k.resumo ? `${fNum(k.resumo.enviados)} de ${fNum(k.resumo.total)}` : '—'}</td>
                  <td className={`${TD} tabular text-right`}>{k.resumo ? pct(k.resumo.abertos, k.resumo.enviados) : '—'}</td>
                  <td className={`${TD} tabular text-right`}>{k.resumo ? pct(k.resumo.clicados, k.resumo.enviados) : '—'}</td>
                  <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(k.iniciada_em ?? k.agendada_para ?? k.criado_em)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio>Nenhuma campanha ainda.</Vazio>
        )}
      </Quadro>
    </>
  )
}
