import Link from 'next/link'

import { excluirLista, salvarLista } from '@/app/email/actions'
import { BotaoAcao, DialogoForm, type CampoForm } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { getListas } from '@/lib/email/dados'
import { fData, fNum } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function ListasPage() {
  const colab = await requireColaborador()
  const listas = await getListas()
  const form = (l?: { nome: string; descricao: string }): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, valor: l?.nome, ajuda: 'O contato vê este nome na página de descadastro.' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea', valor: l?.descricao, ajuda: 'Só a equipe vê.' },
  ]
  return (
    <>
      <Cabecalho titulo="Listas" total={listas.length}>
        <DialogoForm gatilho="Adicionar lista" titulo="Adicionar lista" campos={form()} acao={salvarLista.bind(null, null)} />
      </Cabecalho>
      <Quadro>
        {listas.length ? (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={`${TH} text-right`}>Contatos ativos</th>
                <th className={`${TH} text-right`}>Total</th>
                <th className={TH}>Data de criação</th>
                <th className={TH}><span className="sr-only">Ações</span></th>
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
                  <td className={`${TD} text-right whitespace-nowrap`}>
                    <DialogoForm gatilho="Editar" variante="ghost" titulo="Editar lista" campos={form(l)} acao={salvarLista.bind(null, l.id)} />
                    {colab.papel === 'admin' ? (
                      <BotaoAcao acao={excluirLista.bind(null, l.id)} confirmar={`Excluir a lista e os ${fNum(l.total)} vínculos?`} lixeira>Excluir</BotaoAcao>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio dica='Clique em "Adicionar lista", no alto da página.'>Nenhuma lista ainda.</Vazio>
        )}
      </Quadro>
    </>
  )
}
