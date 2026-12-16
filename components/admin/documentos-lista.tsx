'use client'

import * as React from 'react'
import { ExternalLink, FileText, Link2, Pencil, Plus, X } from 'lucide-react'

import { CategoryEditor, DocumentEditor } from '@/components/admin/document-editors'
import { Button } from '@/components/ui/button'
import { hrefDoDocumento, tamanhoLegivel, tipoDoArquivo } from '@/lib/documentos'
import { getProviderMeta, resolveIcon } from '@/lib/icons'
import type { CategoryWithDocuments } from '@/lib/types'
import { cn } from '@/lib/utils'

/**
 * Lista de documentos do Acesso rápido: cada item numa linha (título,
 * tipo, abrir). O formulário só aparece ao clicar em Editar ou Adicionar,
 * um por vez, para a tela não virar uma parede de campos.
 */
export function DocumentosLista({ categories }: { categories: CategoryWithDocuments[] }) {
  // Chave do que está aberto: 'nova-categoria', 'cat:<id>', 'novo:<catId>' ou 'doc:<id>'.
  const [aberto, setAberto] = React.useState<string | null>(categories.length === 0 ? 'nova-categoria' : null)
  const alternar = (chave: string) => setAberto((atual) => (atual === chave ? null : chave))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {categories.length} categoria(s) · {categories.reduce((n, c) => n + c.documents.length, 0)} documento(s)
        </p>
        <Button size="sm" variant={aberto === 'nova-categoria' ? 'secondary' : 'outline'} onClick={() => alternar('nova-categoria')}>
          {aberto === 'nova-categoria' ? <X className="size-4" /> : <Plus className="size-4" />}
          Nova categoria
        </Button>
      </div>

      {aberto === 'nova-categoria' ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/30 p-4">
          <CategoryEditor />
        </div>
      ) : null}

      {categories.map((category) => {
        const Icone = resolveIcon(category.icon)
        return (
          <section key={category.id} className="rounded-xl border border-border bg-card">
            <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
              <Icone className="size-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">{category.name}</h2>
              <span className="text-xs text-muted-foreground">{category.documents.length}</span>
              <div className="ml-auto flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => alternar(`cat:${category.id}`)} aria-expanded={aberto === `cat:${category.id}`} aria-label={`Editar categoria ${category.name}`}>
                  <Pencil className="size-3.5" />
                  <span className="hidden sm:inline">Editar categoria</span>
                </Button>
                <Button size="sm" variant={aberto === `novo:${category.id}` ? 'secondary' : 'outline'} onClick={() => alternar(`novo:${category.id}`)}>
                  {aberto === `novo:${category.id}` ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
                  Adicionar
                </Button>
              </div>
            </header>

            {aberto === `cat:${category.id}` ? (
              <div className="border-b border-border bg-muted/30 p-4">
                <CategoryEditor category={category} />
              </div>
            ) : null}

            {aberto === `novo:${category.id}` ? (
              <div className="border-b border-border bg-muted/30 p-4">
                <DocumentEditor categoryId={category.id} />
              </div>
            ) : null}

            {category.documents.length === 0 ? (
              <p className="px-4 py-3 text-sm text-muted-foreground">Nenhum documento ainda.</p>
            ) : (
              <ul className="divide-y divide-border">
                {category.documents.map((doc) => {
                  const arquivo = Boolean(doc.arquivo_caminho)
                  const tipo = arquivo
                    ? [tipoDoArquivo(doc.arquivo_mime, doc.arquivo_nome), tamanhoLegivel(doc.arquivo_tamanho)].filter(Boolean).join(' · ')
                    : getProviderMeta(doc.provider).label
                  const editando = aberto === `doc:${doc.id}`
                  return (
                    <li key={doc.id}>
                      <div className={cn('flex items-center gap-3 px-4 py-2.5', editando && 'bg-accent/40')}>
                        {arquivo ? (
                          <FileText className="size-4 shrink-0 text-muted-foreground" />
                        ) : (
                          <Link2 className="size-4 shrink-0 text-muted-foreground" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{doc.title}</p>
                          <p className="truncate text-xs text-muted-foreground">{tipo}</p>
                        </div>
                        <a
                          href={hrefDoDocumento(doc)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                          aria-label={`Abrir ${doc.title}`}
                          title="Abrir"
                        >
                          <ExternalLink className="size-4" />
                        </a>
                        <Button size="sm" variant={editando ? 'secondary' : 'ghost'} onClick={() => alternar(`doc:${doc.id}`)} aria-expanded={editando}>
                          {editando ? 'Fechar' : 'Editar'}
                        </Button>
                      </div>
                      {editando ? (
                        <div className="border-t border-border bg-muted/30 p-4">
                          <DocumentEditor categoryId={category.id} document={doc} />
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
