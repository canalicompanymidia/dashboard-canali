import Link from 'next/link'
import { notFound } from 'next/navigation'

import { ConstrutorSegmento } from '@/components/email/construtor-segmento'
import { Cabecalho, Paginacao, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { POR_PAGINA, getCampos, getContatosDoSegmento, getEmailsParaCondicao, getListas, getNomesDeTags, getSegmento, getSegmentos } from '@/lib/email/dados'
import { fDataHora } from '@/lib/email/formato'
import { DEFINICAO_VAZIA, type Definicao } from '@/lib/email/segmento-tipos'

export const dynamic = 'force-dynamic'

export default async function SegmentoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requireColaborador()
  const { id: bruto } = await params
  const sp = await searchParams
  const novo = bruto === 'novo'
  const id = /^\d+$/.test(bruto) ? Number(bruto) : null
  if (!novo && id == null) notFound()
  const pagina = sp.p && /^\d+$/.test(sp.p) ? Number(sp.p) : 1

  const [emails, segmento, tags, listas, campos, segmentos] = await Promise.all([
    getEmailsParaCondicao(),
    id != null ? getSegmento(id) : null,
    getNomesDeTags(),
    getListas(),
    getCampos(),
    getSegmentos(),
  ])
  if (!novo && !segmento) notFound()
  const contatos = segmento ? await getContatosDoSegmento(segmento.id, segmento.definicao, pagina) : null

  return (
    <>
      <p className="mb-2 text-sm"><Link href="/email/segmentos" className="text-muted-foreground hover:underline">← Segmentos</Link></p>
      <Cabecalho titulo={novo ? 'Criar segmento' : segmento!.nome} />
      <ConstrutorSegmento
        key={segmento?.atualizado_em ?? 'novo'}
        id={id}
        nome={segmento?.nome ?? ''}
        definicao={(segmento?.definicao as Definicao | undefined) ?? DEFINICAO_VAZIA}
        tags={tags}
        emails={emails}
        listas={listas.map((l) => ({ id: l.id, nome: l.nome }))}
        campos={campos.map((c) => ({ id: c.id, nome: c.nome, opcoes: c.opcoes ?? [] }))}
        segmentos={segmentos.filter((s) => s.id !== id).map((s) => ({ id: s.id, nome: s.nome }))}
      />

      {contatos ? (
        <section className="mt-8">
          <Cabecalho titulo="Contatos" total={contatos.total ?? undefined} />
          <Quadro>
            {contatos.total == null ? (
              <Vazio>Não foi possível calcular este segmento. Revise as condições e salve de novo.</Vazio>
            ) : contatos.linhas.length ? (
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr>
                    <th className={TH}>Nome completo</th>
                    <th className={TH}>E-mail</th>
                    <th className={TH}>Data da criação</th>
                    <th className={TH}>Telefone</th>
                  </tr>
                </thead>
                <tbody>
                  {contatos.linhas.map((c) => (
                    <tr key={c.id} className="hover:bg-accent/50">
                      <td className={TD}><Link href={`/email/contatos/${c.id}`} className="font-medium hover:underline">{[c.nome, c.sobrenome].filter(Boolean).join(' ') || '(sem nome)'}</Link></td>
                      <td className={TD}>{c.email}</td>
                      <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(c.criado_em)}</td>
                      <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{c.telefone || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Vazio>Nenhum contato corresponde a este segmento agora.</Vazio>
            )}
          </Quadro>
          <Paginacao pagina={pagina} total={contatos.total ?? 0} porPagina={POR_PAGINA} href={(p) => (p > 1 ? `/email/segmentos/${id}?p=${p}` : `/email/segmentos/${id}`)} />
        </section>
      ) : null}
    </>
  )
}
