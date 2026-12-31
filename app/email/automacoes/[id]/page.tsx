import Link from 'next/link'
import { notFound } from 'next/navigation'

import { duplicarAutomacao, encerrarExecucao, entrarNaAutomacao, excluirAutomacao } from '@/app/email/actions'
import { ConstrutorAutomacao } from '@/components/email/construtor-automacao'
import { BotaoAcao, DialogoForm } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, Selo, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { ROTULO_DO_PASSO, achatar, type Gatilho, type Passo } from '@/lib/email/automacao-tipos'
import { getAutomacao, getAutomacoes, getCampos, getEmailsParaCondicao, getModelos, getListas, getNomesDeTags, getSegmentos } from '@/lib/email/dados'
import { fDataHora, fNum } from '@/lib/email/formato'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const SITUACAO: Record<string, string> = { ativa: 'Em andamento', concluida: 'Concluiu', encerrada: 'Encerrada', erro: 'Erro' }

export default async function AutomacaoPage({ params }: { params: Promise<{ id: string }> }) {
  const colab = await requireColaborador()
  const { id: bruto } = await params
  if (!/^\d+$/.test(bruto)) notFound()
  const id = Number(bruto)
  const [a, tags, listas, campos, segmentos, automacoes, emails, modelos] = await Promise.all([getAutomacao(id), getNomesDeTags(), getListas(), getCampos(), getSegmentos(), getAutomacoes(), getEmailsParaCondicao(), getModelos()])
  if (!a) notFound()
  const db = getSupabaseAdminClient()
  const { data: formularios } = db ? await db.from('em_formularios').select('id,nome').order('nome') : { data: [] }
  const passos = (a.passos ?? []) as Passo[]
  const planos = achatar(passos)
  const nomeDoPasso = (pid: string | null) => { const i = planos.findIndex((p) => p.id === pid); return i === -1 ? '—' : `${i + 1}. ${ROTULO_DO_PASSO[planos[i].tipo]}` }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm"><Link href="/email/automacoes" className="font-medium hover:underline">Automações</Link><span className="text-muted-foreground"> / {a.nome}</span></p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="tabular text-sm text-muted-foreground">{fNum(a.resumo.ativas)} em andamento · {fNum(a.resumo.concluidas)} concluíram</span>
          <BotaoAcao acao={duplicarAutomacao.bind(null, id)} variante="outline" irPara="/email/automacoes">Duplicar</BotaoAcao>
          {colab.papel === 'admin' ? <BotaoAcao acao={excluirAutomacao.bind(null, id)} confirmar="Excluir a automação e o histórico dela?" irPara="/email/automacoes" lixeira>Excluir</BotaoAcao> : null}
        </div>
      </div>
      {a.observacao ? (
        <details className="mb-4 rounded-md border border-border px-3 py-2 text-sm" open={a.observacao.includes('Pendências')}>
          <summary className="cursor-pointer font-medium">{a.observacao.includes('Pendências') ? 'Pendências da conversão' : 'Origem'}</summary>
          <p className="mt-2 whitespace-pre-line text-muted-foreground">{a.observacao}</p>
        </details>
      ) : null}

      <ConstrutorAutomacao
        key={a.atualizado_em}
        id={id} nome={a.nome} status={a.status} gatilhos={(a.gatilhos ?? []) as Gatilho[]} passos={passos}
        admin={colab.papel === 'admin'} resumo={a.resumo} emails={emails} modelos={modelos} variaveis={campos.map((c) => c.variavel)} formularios={(formularios ?? []) as { id: number; nome: string }[]}
        tags={tags} listas={listas.map((l) => ({ id: l.id, nome: l.nome }))}
        campos={campos.map((c) => ({ id: c.id, nome: c.nome, opcoes: c.opcoes ?? [] }))}
        segmentos={segmentos.map((s) => ({ id: s.id, nome: s.nome }))}
        automacoes={automacoes.filter((x) => x.id !== id).map((x) => ({ id: x.id, nome: x.nome }))}
      />

      <section id="contatos" className="mt-8 scroll-mt-24">
        <Cabecalho titulo="Contatos" total={a.resumo.total}>
          <DialogoForm gatilho="Adicionar contato" variante="outline" titulo="Adicionar contato à automação" salvar="Adicionar" acao={entrarNaAutomacao.bind(null, id)}
            campos={[{ nome: 'email', rotulo: 'E-mail do contato', tipo: 'email', obrigatorio: true, ajuda: 'O contato entra no primeiro passo.' }]} />
        </Cabecalho>
        <Quadro>
          {a.execucoes.length ? (
            <table className="w-full min-w-[680px] text-sm">
              <thead><tr><th className={TH}>E-mail</th><th className={TH}>Situação</th><th className={TH}>Passo atual</th><th className={TH}>Entrou em</th><th className={TH}><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {a.execucoes.map((e) => (
                  <tr key={e.id} className="hover:bg-accent/50">
                    <td className={TD}>{e.em_contatos ? <Link href={`/email/contatos/${e.em_contatos.id}`} className="hover:underline">{e.em_contatos.email}</Link> : '—'}</td>
                    <td className={TD}><Selo status={e.status === 'ativa' ? 'enviando' : e.status}>{SITUACAO[e.status]}{e.ensaio ? ' (ensaio)' : ''}</Selo>{e.erro ? <span className="block text-xs text-destructive">{e.erro}</span> : null}</td>
                    <td className={`${TD} text-muted-foreground`}>{e.status === 'ativa' ? `${nomeDoPasso(e.passo)} · anda em ${fDataHora(e.proxima_em)}` : '—'}</td>
                    <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(e.entrou_em)}</td>
                    <td className={`${TD} text-right`}>{e.status === 'ativa' ? <BotaoAcao acao={encerrarExecucao.bind(null, e.id)} confirmar="Tirar o contato da automação?">Encerrar</BotaoAcao> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Vazio>Nenhum contato entrou nesta automação ainda.</Vazio>
          )}
        </Quadro>
        {a.execucoes.length === 50 ? <p className="mt-2 text-xs text-muted-foreground">Mostrando os 50 mais recentes.</p> : null}
      </section>
    </>
  )
}
