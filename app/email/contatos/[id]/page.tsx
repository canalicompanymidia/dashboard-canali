import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Quadro, TD, TH } from '@/components/email/tabela'
import { STATUS_LISTA, getCampos, getContato } from '@/lib/email/dados'
import { fDataHora } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function ContatoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^\d+$/.test(id)) notFound()
  const [contato, campos] = await Promise.all([getContato(Number(id)), getCampos()])
  if (!contato) notFound()

  const nome = [contato.nome, contato.sobrenome].filter(Boolean).join(' ') || '(sem nome)'
  const preenchidos = campos.filter((c) => contato.campos[String(c.id)])

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        <Link href="/email/contatos" className="hover:underline">Contatos</Link> / {nome}
      </p>
      <h2 className="font-serif text-2xl font-normal">{nome}</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {contato.email}{contato.telefone ? ` · ${contato.telefone}` : ''} · criado em {fDataHora(contato.criado_em)}
      </p>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section>
          <h3 className="rotulo mb-2">Detalhes gerais</h3>
          <Quadro>
            <dl className="divide-y divide-border text-sm">
              {[['Nome', contato.nome], ['Sobrenome', contato.sobrenome], ['Email', contato.email], ['Telefone', contato.telefone]].map(([r, v]) => (
                <div key={r} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">{r}</dt>
                  <dd className="break-words">{v || '—'}</dd>
                </div>
              ))}
              {preenchidos.map((c) => (
                <div key={c.id} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">{c.nome}</dt>
                  <dd className="break-words whitespace-pre-wrap">{contato.campos[String(c.id)]}</dd>
                </div>
              ))}
            </dl>
          </Quadro>
        </section>

        <div className="space-y-5">
          <section>
            <h3 className="rotulo mb-2">Tags ({contato.tags.length})</h3>
            <Quadro className="p-3">
              {contato.tags.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {contato.tags.map((t) => (
                    <li key={t.id}>
                      <Link href={`/email/contatos?tag=${t.id}`} className="inline-block rounded-full border border-border px-2.5 py-0.5 text-xs hover:bg-accent">{t.nome}</Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Sem tags.</p>
              )}
            </Quadro>
          </section>

          <section>
            <h3 className="rotulo mb-2">Listas ({contato.listas.length})</h3>
            <Quadro>
              {contato.listas.length ? (
                <table className="w-full min-w-[460px] text-sm">
                  <thead>
                    <tr>
                      <th className={TH}>Lista</th>
                      <th className={TH}>Status</th>
                      <th className={TH}>Data de adição</th>
                      <th className={TH}>Origem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contato.listas.map((l) => (
                      <tr key={l.lista_id}>
                        <td className={TD}>{l.nome}</td>
                        <td className={`${TD} whitespace-nowrap`}>{STATUS_LISTA[l.status] ?? '—'}</td>
                        <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(l.inscrito_em)}</td>
                        <td className={`${TD} text-muted-foreground`}>{l.origem || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="p-3 text-sm text-muted-foreground">Não está em nenhuma lista.</p>
              )}
            </Quadro>
          </section>
        </div>
      </div>
    </>
  )
}
