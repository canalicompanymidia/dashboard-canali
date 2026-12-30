import Link from 'next/link'

import { edicaoEmMassa, salvarContato } from '@/app/email/actions'
import { DialogoForm } from '@/components/email/dialogo-form'
import { EscolhaComBusca } from '@/components/email/escolha'
import { Importacao } from '@/components/email/importacao'
import { Cabecalho, Paginacao, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { acConfigurada } from '@/lib/email/ac'
import { POR_PAGINA, STATUS_LISTA, getCampos, getContatos, getListas, getNomesDeTags, getTotais } from '@/lib/email/dados'
import { fDataHora } from '@/lib/email/formato'
import { lerEspelho, lerEstado } from '@/lib/email/importar-ac'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const num = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : undefined)
const campo = 'h-11 rounded-md border border-input bg-background px-3 text-sm sm:h-9'

export default async function ContatosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const colab = await requireColaborador()
  const sp = await searchParams
  const filtro = { q: sp.q?.trim() || undefined, lista: num(sp.lista), tag: num(sp.tag), status: num(sp.status), pagina: num(sp.p) ?? 1 }
  const db = getSupabaseAdminClient()

  const [{ linhas, total }, totais, listas, tags, campos, estado, espelho] = await Promise.all([
    getContatos(filtro),
    getTotais(),
    getListas(),
    getNomesDeTags(),
    getCampos(),
    db ? lerEstado(db) : null,
    db ? lerEspelho(db) : null,
  ])
  const filtrando = Boolean(filtro.q || filtro.lista != null || filtro.tag != null || filtro.status != null)
  const href = (p: number) => {
    const u = new URLSearchParams()
    if (filtro.q) u.set('q', filtro.q)
    if (filtro.lista != null) u.set('lista', String(filtro.lista))
    if (filtro.tag != null) u.set('tag', String(filtro.tag))
    if (filtro.status != null) u.set('status', String(filtro.status))
    if (p > 1) u.set('p', String(p))
    const s = u.toString()
    return s ? `/email/contatos?${s}` : '/email/contatos'
  }

  return (
    <>
      <Cabecalho titulo="Contatos" total={totais.contatos}>
        <Link href="/email/contatos/importar" className="flex h-8 items-center rounded-md border border-input px-3 text-xs font-medium hover:bg-accent">
          Importar
        </Link>
        <DialogoForm
          gatilho="Adicionar contato"
          titulo="Adicionar contato"
          salvar="Adicionar contato"
          acao={salvarContato.bind(null, null)}
          irPara="/email/contatos/{id}"
          campos={[
            { nome: 'nome', rotulo: 'Nome' },
            { nome: 'sobrenome', rotulo: 'Sobrenome' },
            { nome: 'email', rotulo: 'E-mail', tipo: 'email', obrigatorio: true },
            { nome: 'telefone', rotulo: 'Número de telefone', tipo: 'tel' },
          ]}
        />
      </Cabecalho>

      {estado ? (
        <Importacao fase={estado.fase} contatos={estado.contatos} bloqueios={estado.bloqueios} erro={estado.erro} admin={colab.papel === 'admin'} temChave={acConfigurada()} />
      ) : null}

      {espelho?.erro ? (
        <p className="mb-3 text-sm text-destructive" role="alert">A sincronização com a ActiveCampaign falhou: {espelho.erro}</p>
      ) : espelho?.ultimo_em ? (
        <p className="mb-3 text-xs text-muted-foreground">Sincronizado com a ActiveCampaign em {fDataHora(espelho.ultimo_em)}.</p>
      ) : null}

      <form className="mb-3 flex flex-wrap gap-2" action="/email/contatos">
        <input name="q" defaultValue={filtro.q ?? ''} placeholder="Pesquisar por nome, e-mail ou telefone" aria-label="Pesquisar contatos" className={`${campo} min-w-0 flex-1 basis-64`} />
        <EscolhaComBusca nome="tag" rotulo="Tag" vazio="Tags" valor={filtro.tag} itens={tags} className="w-full max-w-[220px]" />
        <select name="lista" defaultValue={filtro.lista ?? ''} aria-label="Lista" className={`${campo} max-w-[220px]`}>
          <option value="">Lista</option>
          {listas.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
        <select name="status" defaultValue={filtro.status ?? ''} aria-label="Status" className={campo}>
          <option value="">Status</option>
          {STATUS_LISTA.map((s, i) => <option key={s} value={i}>{s}</option>)}
        </select>
        <button className="h-11 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:h-9">Filtrar</button>
        {filtrando ? <Link href="/email/contatos" className="flex h-9 items-center rounded-md px-3 text-sm text-muted-foreground hover:bg-accent">Limpar</Link> : null}
      </form>

      <div className="mb-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-sm text-muted-foreground">
        <span className="tabular mr-2">{filtrando ? `${new Intl.NumberFormat('pt-BR').format(total)} encontrados` : 'Todos os contatos'}</span>
        {filtrando && total > 0 ? (
          <>
        <DialogoForm
              gatilho={`Editar os ${new Intl.NumberFormat('pt-BR').format(total)}`}
              variante="ghost"
              titulo={`Edição em massa (${new Intl.NumberFormat('pt-BR').format(filtrando ? total : totais.contatos)} contatos)`}
              salvar="Aplicar"
              acao={edicaoEmMassa.bind(null, { q: filtro.q, lista: filtro.lista, tag: filtro.tag, status: filtro.status })}
              campos={[
                { nome: 'acao', rotulo: 'O que fazer', tipo: 'select', obrigatorio: true, opcoes: [
                  { valor: 'lista_add', rotulo: 'Inscrever-se em uma lista' },
                  { valor: 'lista_rem', rotulo: 'Cancelar inscrição de uma lista' },
                  { valor: 'tag_add', rotulo: 'Adicionar uma tag' },
                  { valor: 'tag_rem', rotulo: 'Remover uma tag' },
                  { valor: 'campo', rotulo: 'Atualize um campo' },
                ], ajuda: 'Vale para todos os contatos do filtro atual, não só os desta página.' },
                { nome: 'lista', rotulo: 'Lista', tipo: 'select', quando: { de: 'acao', em: ['lista_add', 'lista_rem'] }, opcoes: listas.map((l) => ({ valor: String(l.id), rotulo: l.nome })) },
                { nome: 'tag', rotulo: 'Tag', tipo: 'select', quando: { de: 'acao', em: ['tag_add', 'tag_rem'] }, opcoes: tags.map((t) => ({ valor: String(t.id), rotulo: t.nome })) },
                { nome: 'campo', rotulo: 'Campo', tipo: 'select', quando: { de: 'acao', em: ['campo'] }, opcoes: campos.map((c) => ({ valor: String(c.id), rotulo: c.nome })) },
                { nome: 'valor', rotulo: 'Novo valor', quando: { de: 'acao', em: ['campo'] }, ajuda: 'Em branco apaga o valor do campo.' },
              ]}
              sucesso="Pronto: {n} contatos alterados."
            />
          </>
        ) : null}
        <a href={href(1).replace('/email/contatos', '/api/email/exportar')} className="flex h-8 items-center rounded-md px-3 font-medium text-foreground hover:bg-accent">
          {filtrando ? 'Exportar estes' : 'Exportar'}
        </a>
      </div>

      <Quadro>
        {linhas.length ? (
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
              {linhas.map((c) => (
                <tr key={c.id} className="hover:bg-accent/50">
                  <td className={TD}>
                    <Link href={`/email/contatos/${c.id}`} className="font-medium hover:underline">
                      {[c.nome, c.sobrenome].filter(Boolean).join(' ') || '(sem nome)'}
                    </Link>
                  </td>
                  <td className={TD}>{c.email}</td>
                  <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{fDataHora(c.criado_em)}</td>
                  <td className={`${TD} tabular whitespace-nowrap text-muted-foreground`}>{c.telefone || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio dica={filtrando ? <Link href="/email/contatos" className="underline">Limpar os filtros</Link> : 'Use "Importar" ou "Adicionar contato", no alto da página.'}>{filtrando ? 'Nenhum contato com esses filtros.' : 'Nenhum contato ainda.'}</Vazio>
        )}
      </Quadro>

      <Paginacao pagina={filtro.pagina} total={total} porPagina={POR_PAGINA} href={href} />
    </>
  )
}
