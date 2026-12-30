import { criarChaveDeApi, excluirFormulario, salvarFormulario, excluirPlanilha, excluirRegraHotmart, excluirWebhook, salvarRegraHotmart, revogarChaveDeApi, salvarPlanilha, salvarWebhook, sincronizarPlanilhaAgora } from '@/app/email/actions'
import { BotaoAcao, DialogoForm, type CampoForm } from '@/components/email/dialogo-form'
import Link from 'next/link'

import { Cabecalho, Quadro, Selo, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { getListas } from '@/lib/email/dados'
import { urlBase } from '@/lib/email/envio'
import { fDataHora, fNum } from '@/lib/email/formato'
import { EVENTOS_HOTMART } from '@/lib/email/hotmart'
import { contaDoGoogle } from '@/lib/email/planilhas'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const STATUS: Record<string, string> = { inativo: 'Inativo', ensaio: 'Ensaio', ativo: 'Ativo' }
const EVENTOS: Record<string, string> = { subscribe: 'Inscrição', unsubscribe: 'Cancelamento' }
type Chave = { id: number; nome: string; prefixo: string; criado_em: string; ultimo_uso: string | null }
type Webhook = { id: number; nome: string; url: string; eventos: string[]; lista_id: number | null; status: string }
type Regra = { id: number; nome: string; evento: string; produto_id: string; lista_id: number | null; tags: number[]; status: string; aplicacoes: number; ultima_em: string | null }
type Formulario = { id: number; nome: string; chave: string; campos: string; lista_id: number | null; tags: number[]; depois: string; botao: string; ativo: boolean; entradas: number; ultima_em: string | null }
type Planilha = { id: number; nome: string; planilha_id: string; aba: string; listas: number[]; tags: number[]; atualizar: boolean; ativo: boolean; sincronizado_em: string | null; resultado: Record<string, number> | null; erro: string | null; linhas_lidas: number }

const ABAS = [['formularios', 'Formulários'], ['hotmart', 'Hotmart'], ['webhooks', 'Webhooks'], ['planilhas', 'Google Sheets'], ['api', 'API']] as const

export default async function IntegracoesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const colab = await requireColaborador()
  const pedida = (await searchParams).aba
  const aba = ABAS.some(([a]) => a === pedida) ? pedida : 'formularios'
  const admin = colab.papel === 'admin'
  const db = getSupabaseAdminClient()
  const { data: formularios } = db ? await db.from('em_formularios').select('*').order('id') : { data: [] }
  const [regras, produtos] = await Promise.all([
    db ? db.from('em_regras_hotmart').select('*').order('id') : null,
    db ? db.rpc('em_hotmart_produtos') : null,
  ])
  const [listas, chaves, webhooks, planilhas, entregas] = await Promise.all([
    getListas(),
    db ? db.from('em_api_chaves').select('id,nome,prefixo,criado_em,ultimo_uso').order('id') : null,
    db ? db.from('em_webhooks').select('id,nome,url,eventos,lista_id,status').order('id') : null,
    db ? db.from('em_planilhas').select('*').order('id') : null,
    db ? db.from('em_webhook_entregas').select('webhook_id,ok,ensaio,resposta,em').order('id', { ascending: false }).limit(300) : null,
  ])
  const nomeDaLista = new Map(listas.map((l) => [l.id, l.nome]))
  const opLista = listas.map((l) => ({ valor: String(l.id), rotulo: l.nome }))
  const ultima = new Map<number, { ok: boolean; ensaio: boolean; resposta: string; em: string }>()
  for (const e of (entregas?.data ?? []) as { webhook_id: number; ok: boolean; ensaio: boolean; resposta: string; em: string }[]) if (!ultima.has(e.webhook_id)) ultima.set(e.webhook_id, e)
  const conta = contaDoGoogle()

  const formWebhook = (w?: Webhook): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, valor: w?.nome },
    { nome: 'url', rotulo: 'Endereço (URL)', obrigatorio: true, valor: w?.url, ajuda: 'Precisa começar com https://' },
    { nome: 'evento', rotulo: 'Avisar quando', tipo: 'select', obrigatorio: true, valor: !w ? 'subscribe' : w.eventos.length > 1 ? 'ambos' : w.eventos[0], opcoes: [{ valor: 'subscribe', rotulo: 'O contato se inscreve' }, { valor: 'unsubscribe', rotulo: 'O contato cancela a inscrição' }, { valor: 'ambos', rotulo: 'Os dois' }] },
    { nome: 'lista', rotulo: 'Lista', tipo: 'select', valor: w?.lista_id ? String(w.lista_id) : '', opcoes: opLista, ajuda: 'Sem escolher, vale para todas as listas.' },
    { nome: 'status', rotulo: 'Status', tipo: 'select', obrigatorio: true, valor: w?.status ?? 'ensaio', opcoes: [{ valor: 'inativo', rotulo: 'Inativo' }, { valor: 'ensaio', rotulo: 'Ensaio (só registra o que enviaria)' }, { valor: 'ativo', rotulo: 'Ativo (só administradores)' }] },
  ]
  const opProduto = ((produtos?.data ?? []) as { id: string; nome: string }[]).map((p) => ({ valor: p.id, rotulo: `${p.nome} (${p.id})` }))
  const nomeDoProduto = new Map(opProduto.map((p) => [p.valor, p.rotulo]))
  const nomeDoEvento = new Map(EVENTOS_HOTMART.map((e) => [e.valor, e.rotulo]))
  const formRegra = (r?: Regra): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, valor: r?.nome },
    { nome: 'evento', rotulo: 'Quando a Hotmart avisar', tipo: 'select', obrigatorio: true, valor: r?.evento, opcoes: EVENTOS_HOTMART },
    { nome: 'produto', rotulo: 'Produto', tipo: 'select', valor: r?.produto_id ?? '', opcoes: opProduto, ajuda: 'Sem escolher, vale para todos os produtos.' },
    { nome: 'lista', rotulo: 'Inscrever na lista', tipo: 'select', valor: r?.lista_id ? String(r.lista_id) : '', opcoes: opLista },
    { nome: 'tags', rotulo: 'Adicionar tags', ajuda: r?.tags?.length ? `Já aplica ${r.tags.length} tag(s). Preencha só para trocar.` : 'Separadas por vírgula.' },
    { nome: 'status', rotulo: 'Status', tipo: 'select', obrigatorio: true, valor: r?.status ?? 'ensaio', opcoes: [{ valor: 'inativo', rotulo: 'Inativo' }, { valor: 'ensaio', rotulo: 'Ensaio (só conta quantas vezes valeria)' }, { valor: 'ativo', rotulo: 'Ativo (só administradores)' }] },
  ]
  const formFormulario = (f?: Formulario): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, valor: f?.nome },
    { nome: 'campos', rotulo: 'O que o formulário pede', tipo: 'select', obrigatorio: true, valor: f?.campos ?? 'nome_email', opcoes: [{ valor: 'email', rotulo: 'Só o e-mail' }, { valor: 'nome_email', rotulo: 'Nome e e-mail' }, { valor: 'nome_email_telefone', rotulo: 'Nome, e-mail e telefone' }] },
    { nome: 'lista', rotulo: 'Inscrever na lista', tipo: 'select', valor: f?.lista_id ? String(f.lista_id) : '', opcoes: opLista },
    { nome: 'tags', rotulo: 'Adicionar tags', ajuda: f?.tags?.length ? `Já aplica ${f.tags.length} tag(s). Preencha só para trocar.` : 'Separadas por vírgula.' },
    { nome: 'depois', rotulo: 'Página depois do envio', valor: f?.depois, ajuda: 'Endereço completo, com https://. Em branco, mostra "Recebido!".' },
    { nome: 'botao', rotulo: 'Texto do botão', valor: f?.botao ?? 'Enviar' },
    { nome: 'ativo', rotulo: 'Situação', tipo: 'select', valor: f && !f.ativo ? 'nao' : 'sim', opcoes: [{ valor: 'sim', rotulo: 'Recebendo envios' }, { valor: 'nao', rotulo: 'Desligado' }] },
  ]
  const codigo = (f: Formulario) => `<form action="${urlBase()}/e/f/${f.chave}" method="post">\n${f.campos !== 'email' ? '  <input name="nome" placeholder="Nome">\n' : ''}  <input name="email" type="email" placeholder="E-mail" required>\n${f.campos === 'nome_email_telefone' ? '  <input name="telefone" type="tel" placeholder="Telefone">\n' : ''}  <input name="site" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px">\n  <button>${f.botao || 'Enviar'}</button>\n</form>`
  const formPlanilha = (p?: Planilha): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome', obrigatorio: true, valor: p?.nome },
    { nome: 'endereco', rotulo: 'Endereço da planilha', obrigatorio: true, valor: p ? `https://docs.google.com/spreadsheets/d/${p.planilha_id}` : '', ajuda: conta ? `Compartilhe a planilha (Leitor) com ${conta.client_email}` : 'A conta de serviço do Google ainda não está cadastrada.' },
    { nome: 'aba', rotulo: 'Aba', valor: p?.aba, ajuda: 'Em branco, lê a primeira aba. A primeira linha precisa ter os títulos (Email, Nome, ...).' },
    { nome: 'lista', rotulo: 'Inscrever na lista', tipo: 'select', valor: p?.listas?.[0] ? String(p.listas[0]) : '', opcoes: opLista },
    { nome: 'tags', rotulo: 'Adicionar tags', ajuda: p?.tags?.length ? `Já aplica ${p.tags.length} tag(s). Preencha só para trocar.` : 'Separadas por vírgula.' },
    { nome: 'atualizar', rotulo: 'Contatos que já existem', tipo: 'select', valor: p && !p.atualizar ? 'nao' : 'sim', opcoes: [{ valor: 'sim', rotulo: 'Atualizar' }, { valor: 'nao', rotulo: 'Não alterar' }] },
    { nome: 'ativo', rotulo: 'Sincronizar a cada hora', tipo: 'select', valor: p && !p.ativo ? 'nao' : 'sim', opcoes: [{ valor: 'sim', rotulo: 'Sim' }, { valor: 'nao', rotulo: 'Pausado' }] },
  ]

  return (
    <>
      <nav aria-label="Integrações" className="mb-5 flex gap-1 overflow-x-auto border-b border-border">
        {ABAS.map(([a, rotulo]) => (
          <Link key={a} href={`/email/integracoes?aba=${a}`} aria-current={aba === a ? 'page' : undefined}
            className={`-mb-px flex min-h-11 items-center border-b-2 px-3 text-sm whitespace-nowrap ${aba === a ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
            {rotulo}
          </Link>
        ))}
      </nav>

      {aba === 'formularios' ? (
        <>
          <Cabecalho titulo="Formulários">
            <DialogoForm gatilho="Adicionar formulário" titulo="Formulário" campos={formFormulario()} acao={salvarFormulario.bind(null, null)} />
          </Cabecalho>
          <p className="mb-3 text-sm text-muted-foreground">Cada formulário tem um link próprio e um código para colar no site. Quem envia entra na lista e recebe as tags.</p>
          <Quadro>
            {(formularios ?? []).length ? (
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr><th className={TH}>Nome</th><th className={TH}>Destino</th><th className={TH}>Situação</th><th className={`${TH} text-right`}>Envios</th><th className={TH}><span className="sr-only">Ações</span></th></tr></thead>
                <tbody>
                  {((formularios ?? []) as Formulario[]).map((f) => (
                    <tr key={f.id} className="align-top">
                      <td className={TD}>
                        <span className="font-medium">{f.nome}</span>
                        <a href={`${urlBase()}/e/f/${f.chave}`} target="_blank" rel="noreferrer" className="block text-xs text-muted-foreground hover:underline">Abrir o link do formulário</a>
                        <details className="mt-1 text-xs">
                          <summary className="cursor-pointer text-muted-foreground">Código para o site</summary>
                          <pre className="mt-1 max-w-md overflow-x-auto rounded-md border border-border bg-background p-2 whitespace-pre-wrap break-all">{codigo(f)}</pre>
                        </details>
                      </td>
                      <td className={`${TD} text-muted-foreground`}>{f.lista_id ? (nomeDaLista.get(f.lista_id) ?? 'lista removida') : 'sem lista'}{f.tags.length ? ` · ${f.tags.length} tag(s)` : ''}</td>
                      <td className={TD}><Selo status={f.ativo ? 'ativo' : 'inativo'}>{f.ativo ? 'Recebendo' : 'Desligado'}</Selo></td>
                      <td className={`${TD} tabular text-right`} title={f.ultima_em ? `Último: ${fDataHora(f.ultima_em)}` : undefined}>{fNum(f.entradas)}</td>
                      <td className={`${TD} text-right whitespace-nowrap`}>
                        <DialogoForm gatilho="Editar" variante="ghost" titulo="Formulário" campos={formFormulario(f)} acao={salvarFormulario.bind(null, f.id)} />
                        {admin ? <BotaoAcao acao={excluirFormulario.bind(null, f.id)} confirmar="Excluir o formulário?" lixeira>Excluir</BotaoAcao> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Vazio dica='Clique em "Adicionar formulário".'>Nenhum formulário ainda.</Vazio>}
          </Quadro>
        </>
      ) : null}

      {aba === 'hotmart' ? (
        <>
      <div>
        <Cabecalho titulo="Hotmart">
          <DialogoForm gatilho="Adicionar regra" titulo="Regra da Hotmart" campos={formRegra()} acao={salvarRegraHotmart.bind(null, null)} />
        </Cabecalho>
        <p className="mb-3 text-sm text-muted-foreground">Quando a Hotmart avisa um evento, o Hub coloca o comprador na lista e aplica as tags. Descadastrados e devolvidos ficam de fora.</p>
        <Quadro>
          {(regras?.data ?? []).length ? (
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr><th className={TH}>Nome</th><th className={TH}>Quando</th><th className={TH}>Destino</th><th className={TH}>Status</th><th className={`${TH} text-right`}>Vezes</th><th className={TH}><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {((regras?.data ?? []) as Regra[]).map((r) => (
                  <tr key={r.id}>
                    <td className={`${TD} font-medium`}>{r.nome}</td>
                    <td className={`${TD} text-muted-foreground`}>{nomeDoEvento.get(r.evento) ?? r.evento}<span className="block text-xs">{r.produto_id ? (nomeDoProduto.get(r.produto_id) ?? `produto ${r.produto_id}`) : 'todos os produtos'}</span></td>
                    <td className={`${TD} text-muted-foreground`}>{r.lista_id ? (nomeDaLista.get(r.lista_id) ?? 'lista removida') : 'sem lista'}{r.tags.length ? ` · ${r.tags.length} tag(s)` : ''}</td>
                    <td className={TD}><Selo status={r.status}>{STATUS[r.status]}</Selo></td>
                    <td className={`${TD} tabular text-right`} title={r.ultima_em ? `Última: ${fDataHora(r.ultima_em)}` : undefined}>{fNum(r.aplicacoes)}</td>
                    <td className={`${TD} text-right whitespace-nowrap`}>
                      <DialogoForm gatilho="Editar" variante="ghost" titulo="Regra da Hotmart" campos={formRegra(r)} acao={salvarRegraHotmart.bind(null, r.id)} />
                      {admin ? <BotaoAcao acao={excluirRegraHotmart.bind(null, r.id)} confirmar="Excluir a regra?" lixeira>Excluir</BotaoAcao> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Vazio>Nenhuma regra ainda.</Vazio>}
        </Quadro>
      </div>
        </>
      ) : null}

      {aba === 'webhooks' ? (
        <>
      <div>
        <Cabecalho titulo="Webhooks">
          <DialogoForm gatilho="Adicionar webhook" titulo="Adicionar webhook" campos={formWebhook()} acao={salvarWebhook.bind(null, null)} />
        </Cabecalho>
        <Quadro>
          {(webhooks?.data ?? []).length ? (
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr><th className={TH}>Nome</th><th className={TH}>Quando</th><th className={TH}>Status</th><th className={TH}>Última chamada</th><th className={TH}><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {((webhooks?.data ?? []) as Webhook[]).map((w) => {
                  const u = ultima.get(w.id)
                  return (
                    <tr key={w.id}>
                      <td className={TD}><span className="font-medium">{w.nome}</span><span className="block max-w-xs truncate text-xs text-muted-foreground">{w.url.replace(/^https:\/\//, '').split('?')[0]}</span></td>
                      <td className={`${TD} text-muted-foreground`}>{w.eventos.map((e) => EVENTOS[e] ?? e).join(' e ')} · {w.lista_id ? (nomeDaLista.get(w.lista_id) ?? 'lista removida') : 'todas as listas'}</td>
                      <td className={TD}><Selo status={w.status}>{STATUS[w.status]}</Selo></td>
                      <td className={`${TD} tabular text-xs ${u && !u.ok ? 'text-destructive' : 'text-muted-foreground'}`}>{u ? `${fDataHora(u.em)} · ${u.resposta}` : '—'}</td>
                      <td className={`${TD} text-right whitespace-nowrap`}>
                        <DialogoForm gatilho="Editar" variante="ghost" titulo="Editar webhook" campos={formWebhook(w)} acao={salvarWebhook.bind(null, w.id)} />
                        {admin ? <BotaoAcao acao={excluirWebhook.bind(null, w.id)} confirmar="Excluir o webhook?" lixeira>Excluir</BotaoAcao> : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : <Vazio>Nenhum webhook ainda.</Vazio>}
        </Quadro>
      </div>
        </>
      ) : null}

      {aba === 'planilhas' ? (
        <>
      <div>
        <Cabecalho titulo="Google Sheets">
          <DialogoForm gatilho="Adicionar planilha" titulo="Sincronizar uma planilha" campos={formPlanilha()} acao={salvarPlanilha.bind(null, null)} />
        </Cabecalho>
        {!conta ? <p className="mb-3 text-sm text-muted-foreground">A conta de serviço do Google ainda não está cadastrada na Vercel. Sem ela, as planilhas não são lidas.</p> : null}
        <Quadro>
          {(planilhas?.data ?? []).length ? (
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr><th className={TH}>Nome</th><th className={TH}>Destino</th><th className={TH}>Última sincronização</th><th className={TH}><span className="sr-only">Ações</span></th></tr></thead>
              <tbody>
                {((planilhas?.data ?? []) as Planilha[]).map((p) => (
                  <tr key={p.id}>
                    <td className={TD}><span className="font-medium">{p.nome}</span>{!p.ativo ? <span className="text-muted-foreground"> (pausada)</span> : null}{p.aba ? <span className="block text-xs text-muted-foreground">Aba: {p.aba}</span> : null}</td>
                    <td className={`${TD} text-muted-foreground`}>{p.listas[0] ? (nomeDaLista.get(p.listas[0]) ?? 'lista removida') : 'sem lista'}{p.tags.length ? ` · ${p.tags.length} tag(s)` : ''}</td>
                    <td className={`${TD} tabular text-xs ${p.erro ? 'text-destructive' : 'text-muted-foreground'}`}>
                      {p.erro ?? (p.sincronizado_em ? `${fDataHora(p.sincronizado_em)} · ${fNum(p.linhas_lidas)} linhas · ${fNum(p.resultado?.novos ?? 0)} novos` : 'Ainda não sincronizou')}
                    </td>
                    <td className={`${TD} text-right whitespace-nowrap`}>
                      <BotaoAcao acao={sincronizarPlanilhaAgora.bind(null, p.id)}>Sincronizar agora</BotaoAcao>
                      <DialogoForm gatilho="Editar" variante="ghost" titulo="Editar sincronização" campos={formPlanilha(p)} acao={salvarPlanilha.bind(null, p.id)} />
                      {admin ? <BotaoAcao acao={excluirPlanilha.bind(null, p.id)} confirmar="Excluir a sincronização?" lixeira>Excluir</BotaoAcao> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Vazio>Nenhuma planilha sincronizada.</Vazio>}
        </Quadro>
      </div>
        </>
      ) : null}

      {aba === 'api' ? (
        <>
      <Cabecalho titulo="Chaves de API">
        {admin ? (
          <DialogoForm gatilho="Criar chave" titulo="Criar chave de API" salvar="Criar" acao={criarChaveDeApi}
            campos={[{ nome: 'nome', rotulo: 'Para que serve', obrigatorio: true, ajuda: 'Ex.: Make, Clint, Typeform.' }]}
            sucesso={'Copie a chave agora. Ela não aparece de novo:\n\n{texto}'} />
        ) : null}
      </Cabecalho>
      <p className="mb-3 text-sm text-muted-foreground">Com uma chave, outros sistemas (Make, Clint) criam e atualizam contatos no Hub.</p>
      <details className="mb-3 rounded-md border border-border px-3 py-2 text-sm">
        <summary className="cursor-pointer font-medium">Como usar</summary>
        <div className="mt-2 space-y-1 text-muted-foreground">
          <p>Endereço: <code className="break-all text-foreground">{urlBase()}/api/email/v1/contatos</code></p>
          <p>Método POST, corpo em JSON, cabeçalho <code className="text-foreground">Authorization: Bearer SUA_CHAVE</code>.</p>
          <p>Campos aceitos: <code className="text-foreground">email</code> (obrigatório), <code className="text-foreground">nome</code>, <code className="text-foreground">sobrenome</code>, <code className="text-foreground">telefone</code>, <code className="text-foreground">campos</code>, <code className="text-foreground">tags</code>, <code className="text-foreground">remover_tags</code>, <code className="text-foreground">listas</code>.</p>
        </div>
      </details>
      <Quadro>
        {(chaves?.data ?? []).length ? (
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr><th className={TH}>Nome</th><th className={TH}>Chave</th><th className={TH}>Último uso</th><th className={TH}><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>
              {((chaves?.data ?? []) as Chave[]).map((k) => (
                <tr key={k.id}>
                  <td className={`${TD} font-medium`}>{k.nome}</td>
                  <td className={`${TD} tabular text-muted-foreground`}>{k.prefixo}…</td>
                  <td className={`${TD} tabular text-muted-foreground`}>{k.ultimo_uso ? fDataHora(k.ultimo_uso) : 'Nunca'}</td>
                  <td className={`${TD} text-right`}>{admin ? <BotaoAcao acao={revogarChaveDeApi.bind(null, k.id)} confirmar="Revogar? Quem usa esta chave para de funcionar." className="text-destructive">Revogar</BotaoAcao> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Vazio>Nenhuma chave criada.</Vazio>}
      </Quadro>
        </>
      ) : null}

    </>
  )
}
