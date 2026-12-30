import { excluirCampo, salvarCampo } from '@/app/email/actions'
import { BotaoAcao, DialogoForm, type CampoForm } from '@/components/email/dialogo-form'
import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { TIPOS_DE_CAMPO, getCampos, type Campo } from '@/lib/email/dados'

export const dynamic = 'force-dynamic'

const FIXOS = [
  { nome: 'Nome', tipo: 'Linha de texto', variavel: 'FIRSTNAME' },
  { nome: 'Sobrenome', tipo: 'Linha de texto', variavel: 'LASTNAME' },
  { nome: 'Email', tipo: 'Linha de texto', variavel: 'EMAIL' },
  { nome: 'Telefone', tipo: 'Linha de texto', variavel: 'PHONE' },
]

export default async function CamposPage() {
  const colab = await requireColaborador()
  const campos = await getCampos()
  const comOpcoes = ['lista', 'multipla', 'unica', 'caixa']
  const form = (c?: Campo): CampoForm[] => [
    { nome: 'nome', rotulo: 'Nome do campo', obrigatorio: true, valor: c?.nome },
    { nome: 'tipo', rotulo: 'Tipo do campo', tipo: 'select', obrigatorio: true, valor: c?.tipo ?? 'texto', opcoes: Object.entries(TIPOS_DE_CAMPO).map(([valor, rotulo]) => ({ valor, rotulo })) },
    { nome: 'opcoes', rotulo: 'Opções', tipo: 'textarea', valor: c?.opcoes.join('\n'), quando: { de: 'tipo', em: comOpcoes }, ajuda: 'Uma opção por linha.' },
  ]
  return (
    <>
      <Cabecalho titulo="Campos" total={campos.length}>
        <DialogoForm gatilho="Adicionar campo" titulo="Adicionar campo" campos={form()} acao={salvarCampo.bind(null, null)} />
      </Cabecalho>
      <Quadro>
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr>
              <th className={TH}>Nome do campo</th>
              <th className={TH}>Tipo</th>
              <th className={TH}>Variável</th>
              <th className={TH}><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {FIXOS.map((c) => (
              <tr key={c.variavel}>
                <td className={TD}>{c.nome}</td>
                <td className={`${TD} text-muted-foreground`}>{c.tipo}</td>
                <td className={`${TD} font-mono text-xs text-muted-foreground`}>%{c.variavel}%</td>
                <td className={TD} />
              </tr>
            ))}
            {campos.map((c) => (
              <tr key={c.id} className="hover:bg-accent/50">
                <td className={TD}>
                  {c.nome}
                  {c.opcoes.length ? <span className="block text-xs text-muted-foreground">{c.opcoes.length} opções</span> : null}
                </td>
                <td className={`${TD} whitespace-nowrap text-muted-foreground`}>{TIPOS_DE_CAMPO[c.tipo] ?? c.tipo}</td>
                <td className={`${TD} max-w-[280px] truncate font-mono text-xs text-muted-foreground`} title={`%${c.variavel}%`}>%{c.variavel}%</td>
                <td className={`${TD} text-right whitespace-nowrap`}>
                  <DialogoForm gatilho="Editar" variante="ghost" titulo="Editar campo" campos={form(c)} acao={salvarCampo.bind(null, c.id)} />
                  {colab.papel === 'admin' ? (
                    <BotaoAcao acao={excluirCampo.bind(null, c.id)} confirmar="Excluir o campo?" className="text-destructive">Excluir</BotaoAcao>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {campos.length ? null : <Vazio>Os campos personalizados aparecem aqui depois da importação.</Vazio>}
      </Quadro>
    </>
  )
}
