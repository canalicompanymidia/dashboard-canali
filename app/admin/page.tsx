import {
  CheckCircle2,
  CircleAlert,
  Megaphone,
  Stethoscope,
  Webhook,
} from 'lucide-react'

import { MetaSyncButton } from '@/components/admin/meta-sync-button'
import { auditAdSpend } from '@/lib/ad-spend-audit'
import { runHealthChecks } from '@/lib/health'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { isVaultEncryptionConfigured } from '@/lib/crypto'
import { isMetaAdsConfigured, parseAccountIds } from '@/lib/integrations/meta-ads'
import { isServiceRoleConfigured, isSupabaseConfigured } from '@/lib/supabase/config'
import { isVaultConfigured } from '@/lib/vault'
import { cn, formatCurrency, monthName } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const ORIGEM_LABELS: Record<string, string> = {
  meta_ads: 'Meta Ads',
  google_ads: 'Google Ads',
  tiktok_ads: 'TikTok Ads',
  manual: 'Lançamento manual',
}

export default async function AdminOverviewPage() {
  const vaultReady = await isVaultConfigured()
  const contasMetaAds = parseAccountIds()

  const integrations = [
    {
      name: 'Supabase (leitura)',
      ok: isSupabaseConfigured(),
      hint: 'NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY',
    },
    {
      name: 'Supabase (escrita)',
      ok: isServiceRoleConfigured(),
      hint: 'SUPABASE_SERVICE_ROLE_KEY — necessária para webhooks e admin',
    },
    {
      name: 'Webhook Hotmart',
      ok: Boolean(process.env.HOTMART_HOTTOK),
      hint: 'HOTMART_HOTTOK',
    },
    {
      name: 'Webhook OnProfit',
      ok: Boolean(process.env.ONPROFIT_WEBHOOK_TOKEN || process.env.ONPROFIT_WEBHOOK_SECRET),
      hint: 'ONPROFIT_WEBHOOK_TOKEN ou ONPROFIT_WEBHOOK_SECRET',
    },
    {
      name: 'Webhook TMB',
      ok: Boolean(process.env.TMB_WEBHOOK_TOKEN || process.env.TMB_WEBHOOK_SECRET),
      hint: 'TMB_WEBHOOK_TOKEN ou TMB_WEBHOOK_SECRET',
    },
    {
      name: 'Meta Ads',
      ok: isMetaAdsConfigured(),
      hint: isMetaAdsConfigured()
        ? `${contasMetaAds.length} conta(s): ${contasMetaAds.join(', ')}`
        : 'META_ADS_ACCESS_TOKEN + META_ADS_ACCOUNT_ID',
    },
    {
      name: 'Chave do cofre',
      ok: isVaultEncryptionConfigured(),
      hint: 'VAULT_ENCRYPTION_KEY — gere com npm run vault:keygen',
    },
    {
      name: 'Senha Mestre',
      ok: vaultReady,
      hint: 'VAULT_MASTER_PASSWORD_HASH ou cadastro pelo cofre',
    },
    {
      name: 'Job agendado',
      ok: Boolean(process.env.CRON_SECRET),
      hint: 'CRON_SECRET — protege a sincronização do Meta Ads',
    },
  ]

  const pending = integrations.filter((item) => !item.ok).length

  const health = await runHealthChecks()
  const trafego = await auditAdSpend()
  const brokenChecks = health.filter((check) => check.status !== 'ok')

  // Só falha real de conexão acende o alerta; integração não configurada
  // pode ser intencional e aparece nos detalhes.
  const problemas = brokenChecks.length

  return (
    <div className="space-y-5">
      {/* Status: uma linha quando está tudo certo; os problemas aparecem
          sozinhos, com a solução. O resto fica em "Detalhes técnicos". */}
      <Card className={brokenChecks.length > 0 ? 'border-destructive/40' : undefined}>
        <CardContent className="space-y-3 pt-6">
          <div className="flex items-center gap-2.5">
            {problemas === 0 ? (
              <CheckCircle2 className="size-5 shrink-0 text-positive" />
            ) : (
              <CircleAlert className="size-5 shrink-0 text-destructive" />
            )}
            <p className="text-sm font-semibold">
              {problemas === 0
                ? 'Tudo funcionando'
                : `${problemas} ${problemas === 1 ? 'item precisa' : 'itens precisam'} de atenção`}
            </p>
          </div>

          {brokenChecks.length > 0 ? (
            <ul className="space-y-2">
              {brokenChecks.map((check) => (
                <li key={check.name} className="rounded-lg bg-destructive/5 px-3 py-2">
                  <p className="text-sm font-medium">{check.name}</p>
                  <p className="text-xs break-words text-destructive">{check.detail}</p>
                  {check.hint ? <p className="mt-1 text-xs text-muted-foreground">Como resolver: {check.hint}</p> : null}
                </li>
              ))}
            </ul>
          ) : null}

          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-muted-foreground select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
              <Stethoscope className="size-3.5" />
              Detalhes técnicos{pending > 0 ? ` · ${pending} integração(ões) sem configurar` : ''}
            </summary>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-semibold">Conexão com o banco</p>
                <ul className="divide-y divide-border">
                  {health.map((check) => (
                    <li key={check.name} className="flex items-start gap-2 py-1.5 text-xs">
                      {check.status === 'ok' ? (
                        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-positive" />
                      ) : (
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{check.name}</span>
                        <span className="block break-words text-muted-foreground">{check.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-1 text-xs font-semibold">Integrações</p>
                <ul className="divide-y divide-border">
                  {integrations.map((item) => (
                    <li key={item.name} className="flex items-start gap-2 py-1.5 text-xs">
                      {item.ok ? (
                        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-positive" />
                      ) : (
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning-foreground dark:text-warning" />
                      )}
                      <span className="min-w-0">
                        <span className="font-medium">{item.name}</span>
                        <span className="block font-mono text-[11px] break-words text-muted-foreground">{item.hint}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 mb-1 flex items-center gap-1.5 text-xs font-semibold">
                  <Webhook className="size-3.5" />
                  Endereços de webhook
                </p>
                {['hotmart', 'onprofit', 'tmb'].map((platform) => (
                  <code key={platform} className="mt-1 block rounded-md bg-muted px-2 py-1 font-mono text-[11px] break-all">
                    POST /api/webhooks/{platform}
                  </code>
                ))}
              </div>
            </div>
          </details>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <Megaphone className="size-4" />
              Investimento em tráfego · {monthName(trafego.month)}
            </CardTitle>
            <MetaSyncButton disabled={!isMetaAdsConfigured() || !isServiceRoleConfigured()} />
          </div>
        </CardHeader>
        <CardContent>
          {trafego.erro ? (
            <p className="text-xs text-destructive">{trafego.erro}</p>
          ) : trafego.origens.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum gasto registrado neste mês.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="text-xs text-muted-foreground">Total na Home</p>
                <p className="text-2xl font-semibold tabular-nums">{formatCurrency(trafego.total)}</p>
              </div>
              {trafego.origens.length > 1
                ? trafego.origens.map((origem) => (
                    <div key={origem.platform}>
                      <p className="text-xs text-muted-foreground">{ORIGEM_LABELS[origem.platform] ?? origem.platform}</p>
                      <p className="text-sm font-medium tabular-nums">{formatCurrency(origem.total)}</p>
                    </div>
                  ))
                : null}
            </div>
          )}

          {trafego.possivelDuplicidade ? (
            <p className="mt-3 rounded bg-warning/10 px-2 py-1.5 text-xs text-warning-foreground dark:text-warning">
              Este mês tem gasto do Meta Ads e um lançamento manual. Se o manual cobria só o período
              antes da integração, ele está sendo somado duas vezes: apague a linha{' '}
              <code className="font-mono">platform = &apos;manual&apos;</code> no Supabase.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
