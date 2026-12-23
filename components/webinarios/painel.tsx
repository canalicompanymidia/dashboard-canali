'use client'

import { useEffect, useRef } from 'react'

import { excluirWebinario, listarWebinarios, salvarWebinario } from '@/app/webinarios/actions'

import { MARCACAO } from './marcacao'
import { iniciarPainel } from './painel-dom'
import type { LinhaWebinario } from './tipos'
import './painel.css'

export function PainelWebinarios({ linhas, nome }: { linhas: LinhaWebinario[]; nome: string }) {
  const raiz = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = raiz.current
    if (!el) return
    // A marcação é recriada a cada montagem: no modo estrito o efeito roda
    // duas vezes e os ouvintes da primeira não podem ficar duplicados.
    el.innerHTML = MARCACAO
    const parar = iniciarPainel({
      linhas,
      nome,
      podeEscrever: true,
      salvar: salvarWebinario,
      excluir: excluirWebinario,
      listar: listarWebinarios,
    })
    return () => {
      parar()
      el.innerHTML = ''
    }
    // Os dados iniciais só valem na montagem; depois o painel se atualiza sozinho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <div ref={raiz} className="pw" />
}
