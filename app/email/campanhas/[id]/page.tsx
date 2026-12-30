import Link from 'next/link'
import { notFound } from 'next/navigation'

import { controlarCampanha, duplicarCampanha, excluirCampanha } from '@/app/email/actions'
import { BotaoAcao } from '@/components/email/dialogo-form'
import { EditorCampanha } from '@/components/email/editor-campanha'
import { Cabecalho, Quadro, Selo, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { FILTROS_DE_ENVIO, STATUS_CAMPANHA, getCampanha, getCampos, getEnviosDaCampanha, getLinksDaCampanha, getListas, getModelos, getResumoDaCampanha, getSegmentos } from '@/lib/email/dados'
import { fDataHora, fNum } from '@/lib/email/formato'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const pct = (parte: number, todo: number) => (todo ? `${((parte / todo) * 100).toFixed(1).replace('.', ',')}%` : '—')

/** AAAA-MM-DDTHH:MM no horário de Brasília, para o campo de agendamento. */
const paraCampo = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 16) : '')

export default async function CampanhaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const colab = await requireColaborador()
  const { id: bruto } = await params
  if (!/^\d+$/.test(bruto)) notFound()
  const id = Number(bruto)
  const k = await getCampanha(id)
  if (!k) notFound()
  const voltar = <p className="mb-2 text-sm"><Link href="/email/campanhas" className="text-muted-foreground hover:underline">← Campanhas</Link></p>

  if (k.status === 'rascunho' || k.status === 'agendada') {
    const db = getSupabaseAdminClient()
    const [modelos, listas, segmentos, campos, conta] = await Promise.all([
      getModelos(), getListas(), getSegmentos(), getCampos(),
      db && k.listas.length ? db.rpc('em_destinatarios_contar', { p_listas: k.listas, p_segmento: k.segmento_id }) : null,
    ])
    return (
      <>
        {voltar}
        <Cabecalho titulo={k.nome}>
          {k.status === 'agendada' ? <Selo status="agendada">Agendada para {fDataHora(k.agendada_para!)}</Selo> : null}
          {k.status === 'agendada' ? <BotaoAcao acao={controlarCampanha.bind(null, id, 'cancelar')} confirmar="Cancelar o agendamento?" variante="outline">Cancelar agendamento</BotaoAcao> : null}
          {colab.papel === 'admin' && k.status === 'rascunho' ? <BotaoAcao acao={excluirCampanha.bind(null, id)} confirmar="Excluir a campanha?" irPara="/email/campanhas" className="text-destructive">Excluir</BotaoAcao> : null}
        </Cabecalho>
        <EditorCampanha
          key={k.status}
          id={id}
          inicial={{ nome: k.nome, assunto: k.assunto, pre_cabecalho: k.pre_cabecalho, remetente_nome: k.remetente_nome, remetente_email: k.remetente_email, responder_para: k.responder_para, html: k.html, blocos: k.blocos, listas: k.listas, segmento_id: k.segmento_id }}
          agendadaPara={paraCampo(k.agendada_para)}
          listas={listas.map((l) => ({ id: l.id, nome: l.nome }))}
          segmentos={segmentos.map((s) => ({ id: s.id, nome: s.nome }))}
          variaveis={campos.map((c) => c.variavel)}
          meuEmail={colab.email}
          modelos={modelos}
          destinatarios={conta && !conta.error ? Number(conta.data) : null}
        />
      </>
    )
  }

  const ver = (await searchParams).ver ?? ''
  const [r, links, envios] = await Promise.all([getResumoDaCampanha(id), getLinksDaCampanha(id), getEnviosDaCampanha(id, ver)])
  const cartoes: { rotulo: string; valor: string; detalhe: string; ver: string }[] = [
    { rotulo: 'Enviados', valor: fNum(r.enviados), detalhe: `de ${fNum(r.total)}${r.fila ? ` · ${fNum(r.fila)} na fila` : ''}`, ver: '' },
    { rotulo: 'Aberturas', valor: pct(r.abertos, r.enviados), detalhe: `${fNum(r.abertos)} contatos`, ver: 'abertos' },
    { rotulo: 'Cliques', valor: pct(r.clicados, r.enviados), detalhe: `${fNum(r.clicados)} contatos`, ver: 'clicados' },
    { rotulo: 'Cancelamentos', valor: pct(r.descadastros, r.enviados), detalhe: `${fNum(r.descadastros)} contatos`, ver: 'descadastros' },
  ]
  const menores: [string, number, string][] = [['Devolvidos', r.devolvidos, 'devolvidos'], ['Spam', r.reclamacoes, 'reclamacoes'], ['Falhas', r.falhas, 'falhas']]
  const titulos: Record<string, string> = { '': 'Enviados', falhas: 'Falhas', ...Object.fromEntries(Object.entries(FILTROS_DE_ENVIO).map(([c, f]) => [c, f.rotulo])) }

  return (
    <>
      {voltar}
      <Cabecalho titulo={k.nome}>
        <Selo status={k.status}>{STATUS_CAMPANHA[k.status]}</Selo>
        {k.iniciada_em ? <span className="tabular text-sm text-muted-foreground">{fDataHora(k.iniciada_em)}</span> : null}
        {k.status === 'enviando' ? <BotaoAcao acao={controlarCampanha.bind(null, id, 'pausar')} variante="outline">Pausar</BotaoAcao> : null}
        {k.status === 'pausada' ? <BotaoAcao acao={controlarCampanha.bind(null, id, 'retomar')} variante="outline">Retomar</BotaoAcao> : null}
        {k.status === 'enviando' || k.status === 'pausada' ? <BotaoAcao acao={controlarCampanha.bind(null, id, 'cancelar')} confirmar="Parar de vez? Quem está na fila não recebe." className="text-destructive">Cancelar envio</BotaoAcao> : null}
        <BotaoAcao acao={duplicarCampanha.bind(null, id)} variante="outline" irPara="/email/campanhas">Duplicar</BotaoAcao>
      </Cabecalho>

      {k.erro ? <p className="mb-4 rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive" role="alert">{k.erro}</p> : null}
      <p className="mb-4 text-sm text-muted-foreground">Assunto: <span className="text-foreground">{k.assunto}</span></p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cartoes.map((c) => (
          <Link key={c.rotulo} href={c.ver ? `/email/campanhas/${id}?ver=${c.ver}` : `/email/campanhas/${id}`} className={`rounded-xl border bg-card p-4 hover:bg-accent/50 ${ver === c.ver ? 'border-foreground/40' : 'border-border'}`}>
            <p className="rotulo">{c.rotulo}</p>
            <p className="tabular mt-1 font-serif text-3xl">{c.valor}</p>
            <p className="tabular text-xs text-muted-foreground">{c.detalhe}</p>
          </Link>
        ))}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
        {menores.map(([rotulo, n, v]) => <Link key={v} href={`/email/campanhas/${id}?ver=${v}`} className="tabular hover:underline">{rotulo}: <b className={n ? 'text-foreground' : ''}>{fNum(n)}</b></Link>)}
      </p>

      {links.length ? (
        <section className="mt-8">
          <Cabecalho titulo="Links clicados" />
          <Quadro>
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr><th className={TH}>Link</th><th className={`${TH} text-right`}>Cliques</th><th className={`${TH} text-right`}>Contatos</th></tr></thead>
              <tbody>
                {links.map((l) => (
                  <tr key={l.url}><td className={`${TD} max-w-md truncate`}>{l.url}</td><td className={`${TD} tabular text-right`}>{fNum(l.cliques)}</td><td className={`${TD} tabular text-right`}>{fNum(l.pessoas)}</td></tr>
                ))}
              </tbody>
            </table>
          </Quadro>
        </section>
      ) : null}

      <section className="mt-8">
        <Cabecalho titulo={titulos[ver] ?? 'Enviados'} />
        <Quadro>
          {envios.length ? (
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr><th className={TH}>E-mail</th><th className={TH}>{ver === 'falhas' ? 'Motivo' : 'Quando'}</th></tr></thead>
              <tbody>
                {envios.map((e) => (
                  <tr key={e.id} className="hover:bg-accent/50">
                    <td className={TD}>{e.contato_id ? <Link href={`/email/contatos/${e.contato_id}`} className="hover:underline">{e.email}</Link> : e.email}</td>
                    <td className={`${TD} tabular text-muted-foreground`}>{ver === 'falhas' ? (e.erro ?? '—') : e.quando ? fDataHora(e.quando) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Vazio>Nenhum contato aqui ainda.</Vazio>
          )}
        </Quadro>
        {envios.length === 100 ? <p className="mt-2 text-xs text-muted-foreground">Mostrando os 100 mais recentes.</p> : null}
      </section>
    </>
  )
}
