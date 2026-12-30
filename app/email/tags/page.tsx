import Link from 'next/link'

import { excluirTag, salvarTag } from '@/app/email/actions'
import { BotaoAcao, DialogoForm, type CampoForm } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { getTags } from '@/lib/email/dados'
import { fNum } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function TagsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? '').trim().toLowerCase()
  const colab = await requireColaborador()
  const todas = await getTags()
  const form = (t?: { nome: string; descricao: string }): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, valor: t?.nome },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea', valor: t?.descricao },
  ]
  const tags = q ? todas.filter((t) => t.nome.toLowerCase().includes(q)) : todas
  return (
    <>
      <Cabecalho titulo="Tags" total={todas.length}>
        <DialogoForm gatilho="Adicionar tag" titulo="Adicionar tag" campos={form()} acao={salvarTag.bind(null, null)} />
      </Cabecalho>
      <form className="mb-3 flex gap-2" action="/email/tags">
        <input name="q" defaultValue={q} placeholder="Pesquisar tags" aria-label="Pesquisar tags" className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm sm:max-w-sm" />
        <button className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Pesquisar</button>
      </form>
      <Quadro>
        {tags.length ? (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={`${TH} text-right`}>Contatos</th>
                <th className={TH}><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {tags.map((t) => (
                <tr key={t.id} className="hover:bg-accent/50">
                  <td className={TD}>
                    <span className="font-medium">{t.nome}</span>
                    {t.descricao ? <span className="block text-xs text-muted-foreground">{t.descricao}</span> : null}
                  </td>
                  <td className={`${TD} tabular text-right`}>
                    <Link href={`/email/contatos?tag=${t.id}`} className="hover:underline">{fNum(t.contatos)}</Link>
                  </td>
                  <td className={`${TD} text-right whitespace-nowrap`}>
                    <DialogoForm gatilho="Editar" variante="ghost" titulo="Editar tag" campos={form(t)} acao={salvarTag.bind(null, t.id)} />
                    {colab.papel === 'admin' ? (
                      <BotaoAcao acao={excluirTag.bind(null, t.id)} confirmar={`Excluir e tirar de ${fNum(t.contatos)} contatos?`} className="text-destructive">Excluir</BotaoAcao>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio>{q ? 'Nenhuma tag com esse nome.' : 'Nenhuma tag ainda.'}</Vazio>
        )}
      </Quadro>
    </>
  )
}
