import Link from 'next/link'

import { ImportarArquivo } from '@/components/email/importar-arquivo'
import { Cabecalho } from '@/components/email/tabela'
import { requireColaborador } from '@/lib/auth'
import { getCampos, getListas } from '@/lib/email/dados'

export const dynamic = 'force-dynamic'

export default async function ImportarPage() {
  await requireColaborador()
  const [listas, campos] = await Promise.all([getListas(), getCampos()])
  return (
    <>
      <p className="mb-2 text-sm"><Link href="/email/contatos" className="text-muted-foreground hover:underline">← Contatos</Link></p>
      <Cabecalho titulo="Importar contatos" />
      <ImportarArquivo listas={listas.map((l) => ({ id: l.id, nome: l.nome }))} campos={campos.map((c) => ({ id: c.id, nome: c.nome, variavel: c.variavel }))} />
    </>
  )
}
