import Link from 'next/link'

import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { getTags } from '@/lib/email/dados'
import { fNum } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function TagsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? '').trim().toLowerCase()
  const todas = await getTags()
  const tags = q ? todas.filter((t) => t.nome.toLowerCase().includes(q)) : todas
  return (
    <>
      <Cabecalho titulo="Tags" total={todas.length} />
      <form className="mb-3 flex gap-2" action="/email/tags">
        <input name="q" defaultValue={q} placeholder="Pesquisar tags" aria-label="Pesquisar tags" className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm sm:max-w-sm" />
        <button className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Pesquisar</button>
      </form>
      <Quadro>
        {tags.length ? (
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr>
                <th className={TH}>Nome</th>
                <th className={`${TH} text-right`}>Contatos</th>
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
