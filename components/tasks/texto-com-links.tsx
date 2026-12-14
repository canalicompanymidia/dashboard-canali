import * as React from 'react'

const URL = /(https?:\/\/[^\s<>"']+)/g
// Pontuação no fim costuma ser da frase, não do link ("veja https://x.com.").
const PONTUACAO_FINAL = /[.,;:!?)\]]+$/

/**
 * Texto simples com os endereços (http/https) clicáveis. Não interpreta
 * HTML: cada trecho vira texto do React, então nada do comentário é
 * executado como marcação.
 */
export function TextoComLinks({ texto }: { texto: string }) {
  const partes = texto.split(URL)
  return (
    <>
      {partes.map((parte, i) => {
        if (i % 2 === 0) return <React.Fragment key={i}>{parte}</React.Fragment>
        const sobra = parte.match(PONTUACAO_FINAL)?.[0] ?? ''
        const href = sobra ? parte.slice(0, -sobra.length) : parte
        return (
          <React.Fragment key={i}>
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="font-medium text-primary underline underline-offset-2 [overflow-wrap:anywhere] hover:opacity-80"
            >
              {href}
            </a>
            {sobra}
          </React.Fragment>
        )
      })}
    </>
  )
}
