import Link from 'next/link'
import { notFound } from 'next/navigation'

import { adicionarTagAoContato, definirInscricao, excluirContato, inscreverContato, removerTagDoContato, salvarContato } from '@/app/email/actions'
import { BotaoAcao, DialogoForm, type CampoForm } from '@/components/email/dialogo-form'
import { Quadro, Selo, TD, TH } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { getAtividadeDoContato, getCampos, getContato, getListas, getNomesDeTags, STATUS_LISTA } from '@/lib/email/dados'
import { fDataHora } from '@/lib/email/formato'

export const dynamic = 'force-dynamic'

export default async function ContatoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^\d+$/.test(id)) notFound()
  const colab = await requireColaborador()
  const [contato, campos, listas, todasTags, atividade] = await Promise.all([getContato(Number(id)), getCampos(), getListas(), getNomesDeTags(), getAtividadeDoContato(Number(id))])
  if (!contato) notFound()

  const nome = [contato.nome, contato.sobrenome].filter(Boolean).join(' ') || '(sem nome)'
  const preenchidos = campos.filter((c) => contato.campos[String(c.id)])
  const tipoForm: Record<string, CampoForm['tipo']> = { texto_longo: 'textarea', lista: 'select', unica: 'select', data: 'date' }
  const camposForm: CampoForm[] = [
    { nome: 'nome', rotulo: 'Nome', valor: contato.nome },
    { nome: 'sobrenome', rotulo: 'Sobrenome', valor: contato.sobrenome },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email', obrigatorio: true, valor: contato.email },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'tel', valor: contato.telefone },
    ...campos.map((c): CampoForm => {
      const valor = contato.campos[String(c.id)] ?? ''
      const tipo = tipoForm[c.tipo]
      // Valor antigo fora das opções atuais continua aparecendo na lista.
      const opcoes = tipo === 'select' ? [...new Set([...c.opcoes, ...(valor ? [valor] : [])])].map((o) => ({ valor: o, rotulo: o })) : undefined
      return { nome: `campo_${c.id}`, rotulo: c.nome, tipo, opcoes, valor }
    }),
  ]
  const fora = listas.filter((l) => !contato.listas.some((x) => x.lista_id === l.id))

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        <Link href="/email/contatos" className="hover:underline">Contatos</Link> / {nome}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-2xl font-normal">{nome}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {colab.papel === 'admin' ? (
            <BotaoAcao acao={excluirContato.bind(null, contato.id)} confirmar="Excluir este contato?" irPara="/email/contatos" className="text-destructive">Excluir</BotaoAcao>
          ) : null}
          <DialogoForm gatilho="Editar" variante="outline" titulo="Editar contato" campos={camposForm} acao={salvarContato.bind(null, contato.id)} />
        </div>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {contato.email}{contato.telefone ? ` · ${contato.telefone}` : ''} · criado em {fDataHora(contato.criado_em)}
      </p>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section>
          <h3 className="rotulo mb-2">Detalhes gerais</h3>
          <Quadro>
            <dl className="divide-y divide-border text-sm">
              {[['Nome', contato.nome], ['Sobrenome', contato.sobrenome], ['E-mail', contato.email], ['Telefone', contato.telefone]].map(([r, v]) => (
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
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="rotulo">Tags ({contato.tags.length})</h3>
              <DialogoForm gatilho="Adicionar tag" variante="outline" titulo="Adicionar tag" salvar="Adicionar" acao={adicionarTagAoContato.bind(null, contato.id)}
                campos={[{ nome: 'tag', rotulo: 'Digite tag', obrigatorio: true, lista: todasTags.map((t) => t.nome), ajuda: 'Se a tag não existir, ela é criada.' }]} />
            </div>
            <Quadro className="p-3">
              {contato.tags.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {contato.tags.map((t) => (
                    <li key={t.id} className="inline-flex items-center rounded-full border border-border pl-2.5 text-xs">
                      <Link href={`/email/contatos?tag=${t.id}`} className="py-0.5 hover:underline">{t.nome}</Link>
                      <BotaoAcao acao={removerTagDoContato.bind(null, contato.id, t.id)} rotulo={`Remover a tag ${t.nome}`} className="h-7 rounded-full px-2 text-muted-foreground">×</BotaoAcao>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Sem tags.</p>
              )}
            </Quadro>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="rotulo">Listas ({contato.listas.length})</h3>
              {fora.length ? (
                <DialogoForm gatilho="Adicionar a uma lista" variante="outline" titulo="Adicionar a uma lista" salvar="Adicionar" acao={inscreverContato.bind(null, contato.id)}
                  campos={[{ nome: 'lista', rotulo: 'Lista', tipo: 'select', obrigatorio: true, opcoes: fora.map((l) => ({ valor: String(l.id), rotulo: l.nome })) }]} />
              ) : null}
            </div>
            <Quadro>
              {contato.listas.length ? (
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr>
                      <th className={TH}>Lista</th>
                      <th className={TH}>Status</th>
                      <th className={TH}>Data de adição</th>
                      <th className={TH}>Origem</th>
                      <th className={TH}><span className="sr-only">Ações</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {contato.listas.map((l) => (
                      <tr key={l.lista_id}>
                        <td className={TD}>{l.nome}</td>
                        <td className={TD}><Selo tom={(['ambar', 'verde', 'cinza', 'vermelho'] as const)[l.status] ?? 'cinza'}>{STATUS_LISTA[l.status] ?? '—'}</Selo></td>
                        <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(l.inscrito_em)}</td>
                        <td className={`${TD} text-muted-foreground`}>{l.origem || '—'}</td>
                        <td className={`${TD} text-right whitespace-nowrap`}>
                          {l.status === 1 || l.status === 0 ? (
                            <BotaoAcao acao={definirInscricao.bind(null, contato.id, l.lista_id, 2)} confirmar="Cancelar a inscrição?">Cancelar inscrição</BotaoAcao>
                          ) : (
                            <BotaoAcao acao={definirInscricao.bind(null, contato.id, l.lista_id, 1)} confirmar="Inscrever de novo?">Inscrever</BotaoAcao>
                          )}
                        </td>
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

      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        <section>
          <h3 className="rotulo mb-2">E-mails recebidos ({atividade.envios.length})</h3>
          <Quadro>
            {atividade.envios.length ? (
              <ul className="divide-y divide-border text-sm">
                {atividade.envios.map((e) => (
                  <li key={e.id} className="px-4 py-2.5">
                    <p className="truncate font-medium">{e.assunto}</p>
                    <p className="truncate text-xs text-muted-foreground">{e.origem}{e.enviado_em ? ` · ${fDataHora(e.enviado_em)}` : ''}</p>
                    <p className="mt-1 flex flex-wrap gap-1">
                      {e.status === 'falha' ? <Selo tom="vermelho">Não enviado</Selo> : null}
                      {e.aberto_em ? <Selo tom="verde">Abriu</Selo> : e.status === 'enviado' ? <Selo tom="cinza">Não abriu</Selo> : null}
                      {e.clicado_em ? <Selo tom="azul">Clicou</Selo> : null}
                      {e.descadastrou_em ? <Selo tom="ambar">Cancelou a inscrição</Selo> : null}
                      {e.devolvido_em ? <Selo tom="vermelho">Devolvido</Selo> : null}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-3 text-sm text-muted-foreground">Nenhum e-mail enviado pelo Hub para este contato.</p>
            )}
          </Quadro>
        </section>
        <section>
          <h3 className="rotulo mb-2">Automações ({atividade.automacoes.length})</h3>
          <Quadro>
            {atividade.automacoes.length ? (
              <ul className="divide-y divide-border text-sm">
                {atividade.automacoes.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <span className="min-w-0">
                      <Link href={`/email/automacoes/${x.automacao_id}`} className="block truncate font-medium hover:underline">{x.nome}</Link>
                      <span className="tabular text-xs text-muted-foreground">Entrou em {fDataHora(x.entrou_em)}</span>
                    </span>
                    <Selo status={x.status === 'ativa' ? 'enviando' : x.status}>{({ ativa: 'Em andamento', concluida: 'Concluiu', encerrada: 'Encerrada', erro: 'Erro' } as Record<string, string>)[x.status]}{x.ensaio ? ' (ensaio)' : ''}</Selo>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-3 text-sm text-muted-foreground">Não entrou em nenhuma automação do Hub.</p>
            )}
          </Quadro>
        </section>
      </div>
    </>
  )
}
