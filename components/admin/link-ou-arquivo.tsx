'use client'

import * as React from 'react'
import { FileUp, Link2, Loader2, Paperclip, X } from 'lucide-react'

import { pedirUploadDeDocumento } from '@/app/admin/actions'
import { Field } from '@/components/admin/field'
import { Input } from '@/components/ui/input'
import { BUCKET_DOCUMENTOS, TAMANHO_MAX_DOCUMENTO, tamanhoLegivel, tipoDoArquivo } from '@/lib/documentos'
import { PROVIDER_OPTIONS } from '@/lib/icons'
import { getSupabaseBrowserClient } from '@/lib/supabase/client'
import type { DocumentItem } from '@/lib/types'
import { cn } from '@/lib/utils'

const SELECT_CLASS =
  'h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25'

interface Arquivo {
  caminho: string
  nome: string
  mime: string
  tamanho: number
}

/**
 * Escolha entre colar um link ou enviar um arquivo (imagem, PDF, vídeo…).
 * O arquivo vai direto do navegador para o bucket privado "documentos"
 * por um endereço de upload assinado; o formulário só guarda o caminho.
 */
export function LinkOuArquivo({
  uid,
  document,
  limpar,
}: {
  uid: string
  document?: DocumentItem
  /** Muda quando o formulário de "novo documento" foi salvo: volta ao estado inicial. */
  limpar?: unknown
}) {
  const inicial: Arquivo | null = document?.arquivo_caminho
    ? {
        caminho: document.arquivo_caminho,
        nome: document.arquivo_nome ?? 'arquivo',
        mime: document.arquivo_mime ?? '',
        tamanho: document.arquivo_tamanho ?? 0,
      }
    : null
  const [modo, setModo] = React.useState<'link' | 'arquivo'>(inicial ? 'arquivo' : 'link')
  const [arquivo, setArquivo] = React.useState<Arquivo | null>(inicial)
  const [enviando, setEnviando] = React.useState(0)
  const [erro, setErro] = React.useState<string | null>(null)
  const entrada = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    if (limpar === undefined || document) return
    setModo('link')
    setArquivo(null)
    setErro(null)
  }, [limpar, document])

  async function enviar(file: File) {
    setErro(null)
    if (file.size > TAMANHO_MAX_DOCUMENTO) return setErro('Arquivo maior que 50 MB.')
    const supabase = getSupabaseBrowserClient()
    if (!supabase) return setErro('Supabase não configurado neste navegador.')

    setEnviando(1)
    const pedido = await pedirUploadDeDocumento(file.name, file.size)
    if (!pedido.ok) {
      setEnviando(0)
      return setErro(pedido.message)
    }
    const { error } = await supabase.storage
      .from(BUCKET_DOCUMENTOS)
      .uploadToSignedUrl(pedido.caminho, pedido.token, file, { contentType: file.type || undefined })
    setEnviando(0)
    if (error) return setErro(`Falha no envio: ${error.message}`)
    setArquivo({ caminho: pedido.caminho, nome: file.name, mime: file.type, tamanho: file.size })
  }

  const usarArquivo = modo === 'arquivo'

  return (
    <div className="space-y-2 sm:col-span-2">
      <div className="inline-flex rounded-lg border border-border p-0.5 text-xs" role="tablist" aria-label="Tipo do item">
        {(
          [
            ['link', 'Link', Link2],
            ['arquivo', 'Arquivo', Paperclip],
          ] as const
        ).map(([valor, rotulo, Icone]) => (
          <button
            key={valor}
            type="button"
            role="tab"
            aria-selected={modo === valor}
            onClick={() => setModo(valor)}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors',
              modo === valor ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icone className="size-3.5" />
            {rotulo}
          </button>
        ))}
      </div>

      {usarArquivo ? (
        <>
          {/* Só o caminho e os dados do arquivo vão no formulário. */}
          <input type="hidden" name="arquivo_caminho" value={arquivo?.caminho ?? ''} />
          <input type="hidden" name="arquivo_nome" value={arquivo?.nome ?? ''} />
          <input type="hidden" name="arquivo_mime" value={arquivo?.mime ?? ''} />
          <input type="hidden" name="arquivo_tamanho" value={arquivo?.tamanho ?? ''} />
          <input type="hidden" name="url" value="" />
          <input type="hidden" name="provider" value="arquivo" />

          {arquivo ? (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <FileUp className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" title={arquivo.nome}>
                {arquivo.nome}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {[tipoDoArquivo(arquivo.mime, arquivo.nome), tamanhoLegivel(arquivo.tamanho)].filter(Boolean).join(' · ')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setArquivo(null)
                  if (entrada.current) entrada.current.value = ''
                }}
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                aria-label="Trocar arquivo"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => entrada.current?.click()}
              disabled={enviando > 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-4 text-xs text-muted-foreground transition-colors hover:border-input hover:text-foreground disabled:opacity-60"
            >
              {enviando ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}
              {enviando ? 'Enviando…' : 'Escolher arquivo (imagem, PDF, vídeo… até 50 MB)'}
            </button>
          )}
          <input
            ref={entrada}
            type="file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void enviar(file)
            }}
          />
          {erro ? <p className="text-xs text-destructive">{erro}</p> : null}
        </>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          <Field label="URL" htmlFor={`doc-url-${uid}`} required>
            <Input
              id={`doc-url-${uid}`}
              name="url"
              type="url"
              defaultValue={document?.url ?? ''}
              placeholder="https://drive.google.com/..."
              required
            />
          </Field>
          <Field label="Origem" htmlFor={`doc-provider-${uid}`}>
            <select
              id={`doc-provider-${uid}`}
              name="provider"
              defaultValue={document && document.provider !== 'arquivo' ? document.provider : 'link'}
              className={SELECT_CLASS}
            >
              {PROVIDER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </div>
  )
}
