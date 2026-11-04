'use client'

import * as React from 'react'
import { useSearchParams } from 'next/navigation'

import { statusEncerra, type Status, type Tarefa } from '@/lib/tasks/types'

/**
 * Tarefas fechadas (status concluído ou encerrado) ficam fora das visões
 * da lista. O filtro "Fechadas" as traz de volta e vive na URL
 * (?fechadas=1), então o link compartilhado abre do mesmo jeito.
 *
 * O botão troca só a URL (sem ir ao servidor) e avisa as visões por um
 * evento próprio: o useSearchParams do Next não acompanha essa troca.
 */
const EVENTO = 'tasks:fechadas'

function lerDaUrl(): boolean {
  return new URLSearchParams(window.location.search).get('fechadas') === '1'
}

function assinar(aoMudar: () => void) {
  window.addEventListener(EVENTO, aoMudar)
  window.addEventListener('popstate', aoMudar)
  return () => {
    window.removeEventListener(EVENTO, aoMudar)
    window.removeEventListener('popstate', aoMudar)
  }
}

export function useMostrarFechadas(): [boolean, (mostrar: boolean) => void] {
  // No servidor (e na primeira pintura) vale o que veio no link.
  const doLink = useSearchParams().get('fechadas') === '1'
  const mostrar = React.useSyncExternalStore(assinar, lerDaUrl, () => doLink)

  const definir = React.useCallback((valor: boolean) => {
    const url = new URL(window.location.href)
    if (valor) url.searchParams.set('fechadas', '1')
    else url.searchParams.delete('fechadas')
    window.history.replaceState(window.history.state, '', url)
    window.dispatchEvent(new Event(EVENTO))
  }, [])

  return [mostrar, definir]
}

/** As tarefas e os status que a visão deve mostrar. */
export function useVisiveis(tarefas: Tarefa[], statuses: Status[]) {
  const [mostrar] = useMostrarFechadas()
  return React.useMemo(
    () =>
      mostrar
        ? { tarefas, statuses }
        : {
            tarefas: tarefas.filter((t) => !statusEncerra(t.status_tipo)),
            statuses: statuses.filter((s) => !statusEncerra(s.tipo)),
          },
    [mostrar, tarefas, statuses],
  )
}
