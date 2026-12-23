import type { Metadata } from 'next'

import { PainelWebinarios } from '@/components/webinarios/painel'
import { requireColaborador } from '@/lib/auth'
import { getWebinarios } from '@/lib/webinarios'

export const metadata: Metadata = { title: 'Webinários' }
export const dynamic = 'force-dynamic'

export default async function WebinariosPage() {
  const colaborador = await requireColaborador()
  const linhas = await getWebinarios()
  return <PainelWebinarios linhas={linhas} nome={colaborador.nome ?? ''} />
}
