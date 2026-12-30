import { Cabecalho, Quadro, TD, TH, Vazio } from '@/components/email/tabela'
import { TIPOS_DE_CAMPO, getCampos } from '@/lib/email/dados'

export const dynamic = 'force-dynamic'

const FIXOS = [
  { nome: 'Nome', tipo: 'Linha de texto', variavel: 'FIRSTNAME' },
  { nome: 'Sobrenome', tipo: 'Linha de texto', variavel: 'LASTNAME' },
  { nome: 'Email', tipo: 'Linha de texto', variavel: 'EMAIL' },
  { nome: 'Telefone', tipo: 'Linha de texto', variavel: 'PHONE' },
]

export default async function CamposPage() {
  const campos = await getCampos()
  return (
    <>
      <Cabecalho titulo="Campos" total={campos.length} />
      <Quadro>
        <table className="w-full min-w-[620px] text-sm">
          <thead>
            <tr>
              <th className={TH}>Nome do campo</th>
              <th className={TH}>Tipo</th>
              <th className={TH}>Variável</th>
            </tr>
          </thead>
          <tbody>
            {FIXOS.map((c) => (
              <tr key={c.variavel}>
                <td className={TD}>{c.nome}</td>
                <td className={`${TD} text-muted-foreground`}>{c.tipo}</td>
                <td className={`${TD} font-mono text-xs text-muted-foreground`}>%{c.variavel}%</td>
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
              </tr>
            ))}
          </tbody>
        </table>
        {campos.length ? null : <Vazio>Os campos personalizados aparecem aqui depois da importação.</Vazio>}
      </Quadro>
    </>
  )
}
