'use client'

import * as React from 'react'
import { BellRing, X } from 'lucide-react'

import { salvarAssinaturaPush } from '@/app/tasks/chat/actions'
import { Button } from '@/components/ui/button'

/*
 * Notificação push: o aparelho se inscreve (com a chave pública VAPID) e
 * a inscrição fica guardada no servidor. Daí em diante menção, mensagem
 * individual e tarefa atribuída chegam mesmo com o Hub fechado.
 *
 * No iPhone, a Apple só libera push para o Hub instalado na tela de
 * início (Compartilhar › Adicionar à Tela de Início).
 */

const CHAVE_PUBLICA = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''
const CHAVE_DISPENSA = 'tasks:avisos-dispensado'

function base64ParaBytes(base64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const bruto = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(bruto.length))
  for (let i = 0; i < bruto.length; i += 1) bytes[i] = bruto.charCodeAt(i)
  return bytes
}

export function pushSuportado(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && Boolean(CHAVE_PUBLICA)
}

/** iPhone/iPad no Safari, sem o Hub instalado: push não existe ainda. */
export function precisaInstalarNoIphone(): boolean {
  if (typeof window === 'undefined') return false
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const instalado = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  return ios && !instalado
}

async function inscrever(): Promise<boolean> {
  const registro = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const existente = await registro.pushManager.getSubscription()
  const assinatura =
    existente ??
    (await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ParaBytes(CHAVE_PUBLICA) }))
  const r = await salvarAssinaturaPush(assinatura.toJSON())
  return r.ok
}

/** Pede a permissão (precisa vir de um clique) e inscreve o aparelho. */
export async function ativarPush(): Promise<NotificationPermission | 'indisponivel'> {
  if (!('Notification' in window)) return 'indisponivel'
  const permissao = await Notification.requestPermission()
  if (permissao === 'granted' && pushSuportado()) {
    try {
      await inscrever()
    } catch (e) {
      console.error('[push] não foi possível inscrever o aparelho:', e)
    }
  }
  return permissao
}

/**
 * Com a permissão já dada, garante em silêncio que este aparelho está
 * inscrito (a inscrição pode expirar ou ter sido feita antes do push).
 */
export function SincronizarPush() {
  React.useEffect(() => {
    if (!pushSuportado() || Notification.permission !== 'granted') return
    void inscrever().catch(() => {})
  }, [])
  return null
}

/** Faixa "Ativar avisos": some quando já ativou, recusou ou dispensou. */
export function FaixaAtivarAvisos({ className }: { className?: string }) {
  const [estado, setEstado] = React.useState<'oculto' | 'pedir' | 'iphone'>('oculto')

  React.useEffect(() => {
    try {
      if (localStorage.getItem(CHAVE_DISPENSA)) return
    } catch {
      // sem armazenamento: mostra normalmente
    }
    if (precisaInstalarNoIphone()) return setEstado('iphone')
    if ('Notification' in window && Notification.permission === 'default') setEstado('pedir')
  }, [])

  if (estado === 'oculto') return null

  const dispensar = () => {
    try {
      localStorage.setItem(CHAVE_DISPENSA, '1')
    } catch {
      // idem
    }
    setEstado('oculto')
  }

  return (
    <div className={className}>
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
        <BellRing className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 text-muted-foreground">
          {estado === 'iphone'
            ? 'Para receber avisos no iPhone: toque em Compartilhar › Adicionar à Tela de Início e abra o Hub por lá.'
            : 'Receba aviso de menções, mensagens e tarefas novas, mesmo com o Hub fechado.'}
        </span>
        {estado === 'pedir' ? (
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await ativarPush()
              setEstado('oculto')
            }}
          >
            Ativar
          </Button>
        ) : null}
        <Button variant="ghost" size="icon-sm" onClick={dispensar} aria-label="Dispensar">
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  )
}
