import { NextResponse } from 'next/server'

import { safeCompare } from '@/lib/crypto'
import { acConfigurada } from '@/lib/email/ac'
import { capturarAutomacoes } from '@/lib/email/capturar-ac'
import { converterAutomacoes } from '@/lib/email/converter-ac'
import { importarAberturas } from '@/lib/email/aberturas-ac'
import { copiarImagens } from '@/lib/email/imagens-ac'
import { lerEstado, rodarEspelho, rodarImportacao } from '@/lib/email/importar-ac'
import { getSupabaseAdminClient } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Carga da ActiveCampaign, chamada pelo Vercel Cron a cada minuto.
 * Só trabalha depois que um admin clica em "Importar da ActiveCampaign";
 * parada ou terminada, responde na hora sem tocar em nada.
 */
function autorizado(request: Request): boolean {
  const esperado = process.env.CRON_SECRET
  if (!esperado) return false
  const header = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  return Boolean(header && safeCompare(header, esperado))
}

export async function GET(request: Request) {
  if (!autorizado(request)) return NextResponse.json({ ok: false, error: 'Não autorizado.' }, { status: 401 })
  const db = getSupabaseAdminClient()
  if (!db) return NextResponse.json({ ok: false, error: 'Banco não configurado.' }, { status: 500 })
  if (!acConfigurada()) return NextResponse.json({ ok: true, fase: 'sem-chave' })

  // Com a carga dos bloqueios ainda rodando, o tempo é dividido com o espelho.
  const inicio = Date.now()
  const emCarga = ['meta', 'contatos'].includes((await lerEstado(db)).fase)
  const antes = await rodarImportacao(db, emCarga ? 45_000 : 35_000)
  const espelho = await rodarEspelho(db, emCarga ? 5_000 : 8_000)
  const estado = antes
  // Quem abriu há pouco na ActiveCampaign (base do aquecimento do domínio).
  if (!emCarga) await importarAberturas(db, 12_000)
  // Com o tempo que sobrar: cópia da estrutura das automações (para o conversor).
  const sobra = 50_000 - (Date.now() - inicio)
  if (!emCarga && sobra > 6_000) {
    await capturarAutomacoes(db, sobra - 4_000)
    // Cópia completa: converte para o formato do Hub (uma vez por versão do conversor).
    const resto = 52_000 - (Date.now() - inicio)
    // As imagens dos e-mails vêm antes da conversão, que troca os endereços.
    const imagens = resto > 8_000 ? await copiarImagens(db, resto - 6_000) : null
    const sobrou = 52_000 - (Date.now() - inicio)
    if (imagens?.terminou_em && sobrou > 5_000) await converterAutomacoes(db, sobrou - 3_000)
  }
  return NextResponse.json({
    ok: !estado.erro && !espelho?.erro, fase: estado.fase, contatos: estado.contatos, bloqueios: estado.bloqueios, erro: estado.erro,
    espelho: espelho ? { ultimo_em: espelho.ultimo_em, contatos: espelho.contatos, erro: espelho.erro } : null,
  })
}
