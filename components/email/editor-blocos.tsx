'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Trash2 } from 'lucide-react'

import { pedirUploadDeImagem } from '@/app/email/actions'
import { TIPOS_DE_BLOCO, blocoPadrao, type Alinhamento, type Bloco } from '@/lib/email/blocos'
import { getSupabaseBrowserClient } from '@/lib/supabase/client'

const entrada = 'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring'
const icone = 'flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30'
const mini = 'h-8 rounded-md border border-input px-2 text-xs font-medium hover:bg-accent'
const ROTULOS: Record<string, string> = Object.fromEntries(TIPOS_DE_BLOCO.map((t) => [t.tipo, t.rotulo]))

function Alinhar({ valor, aoMudar }: { valor: Alinhamento; aoMudar: (a: Alinhamento) => void }) {
  return (
    <select aria-label="Alinhamento" value={valor} onChange={(e) => aoMudar(e.target.value as Alinhamento)} className={`${entrada.replace("w-full ", "")} w-auto`}>
      <option value="left">À esquerda</option>
      <option value="center">Centralizado</option>
      <option value="right">À direita</option>
    </select>
  )
}

/** Texto com negrito, itálico, link e lista. O conteúdo vive no próprio elemento. */
function Texto({ html, aoMudar }: { html: string; aoMudar: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  // Só escreve no elemento quando o valor veio de fora (duplicar, mover): escrever a cada tecla move o cursor.
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== html) ref.current.innerHTML = html
  }, [html])
  const [link, setLink] = useState<string | null>(null)
  const selecao = useRef<Range | null>(null)
  const aplicarLink = () => {
    const u = (link ?? '').trim()
    setLink(null)
    if (!/^(https?:\/\/|mailto:|%)/i.test(u)) return
    const sel = window.getSelection()
    if (selecao.current && sel) { sel.removeAllRanges(); sel.addRange(selecao.current) }
    cmd('createLink', u)
  }
  const cmd = (nome: string, valor?: string) => {
    ref.current?.focus()
    document.execCommand(nome, false, valor)
    if (ref.current) aoMudar(ref.current.innerHTML)
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={`${mini} font-bold`} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('bold')}>N</button>
        <button type="button" className={`${mini} italic`} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('italic')}>I</button>
        <button type="button" className={`${mini} underline`} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('underline')}>S</button>
        <button type="button" className={mini} onMouseDown={(e) => e.preventDefault()} onClick={() => { const sel = window.getSelection(); selecao.current = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null; setLink('https://') }}>Link</button>
        <button type="button" className={mini} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('insertUnorderedList')}>Lista</button>
        <button type="button" className={mini} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd('removeFormat')}>Limpar</button>
      </div>
      {link != null ? (
        <div className="flex gap-1.5">
          <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); aplicarLink() } }} aria-label="Endereço do link" placeholder="https://..." className={entrada} />
          <button type="button" className={mini} onClick={aplicarLink}>Aplicar</button>
          <button type="button" className={mini} onClick={() => setLink(null)}>Cancelar</button>
        </div>
      ) : null}
      <div ref={ref} contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label="Texto do bloco"
        onInput={(e) => aoMudar(e.currentTarget.innerHTML)}
        onPaste={(e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) }}
        className="min-h-24 rounded-md border border-input bg-background p-2.5 text-sm leading-relaxed focus-visible:outline-2 focus-visible:outline-ring [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5" />
    </div>
  )
}

function Imagem({ b, mudar }: { b: Extract<Bloco, { tipo: 'imagem' }>; mudar: (p: Partial<Bloco>) => void }) {
  const [estado, setEstado] = useState<string | null>(null)
  async function subir(arquivo: File | undefined) {
    if (!arquivo) return
    setEstado('Enviando…')
    const supabase = getSupabaseBrowserClient()
    const pedido = await pedirUploadDeImagem(arquivo.name, arquivo.size)
    if (!supabase || !pedido.ok) return setEstado(pedido.ok ? 'Supabase não configurado neste navegador.' : pedido.erro)
    const { error } = await supabase.storage.from('email-imagens').uploadToSignedUrl(pedido.caminho, pedido.token, arquivo, { contentType: arquivo.type || undefined })
    if (error) return setEstado('Falha no envio da imagem.')
    setEstado(null)
    mudar({ url: pedido.url })
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" aria-label="Enviar imagem" onChange={(e) => subir(e.target.files?.[0])} className="min-w-0 flex-1 text-xs file:mr-2 file:h-8 file:rounded-md file:border file:border-input file:bg-background file:px-2 file:text-xs file:font-medium" />
        {estado ? <span className="text-xs text-muted-foreground" role="status">{estado}</span> : null}
      </div>
      <input value={b.url} onChange={(e) => mudar({ url: e.target.value })} placeholder="ou cole o endereço da imagem (https://...)" aria-label="Endereço da imagem" className={entrada} />
      <div className="grid gap-2 sm:grid-cols-2">
        <input value={b.link} onChange={(e) => mudar({ link: e.target.value })} placeholder="Link ao clicar (opcional)" aria-label="Link da imagem" className={entrada} />
        <input value={b.alt} onChange={(e) => mudar({ alt: e.target.value })} placeholder="Descrição da imagem" aria-label="Descrição da imagem" className={entrada} />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Alinhar valor={b.alinhamento} aoMudar={(alinhamento) => mudar({ alinhamento })} />
        <label className="flex items-center gap-1.5">Largura <input type="number" min={40} max={600} value={b.largura} onChange={(e) => mudar({ largura: Number(e.target.value) || 560 })} className={`${entrada} w-20`} /> px</label>
      </div>
    </div>
  )
}

export function EditorBlocos({ blocos, aoMudar }: { blocos: Bloco[]; aoMudar: (b: Bloco[]) => void }) {
  const trocar = (i: number, parte: Partial<Bloco>) => aoMudar(blocos.map((b, j) => (j === i ? ({ ...b, ...parte } as Bloco) : b)))
  const mover = (i: number, d: -1 | 1) => { const n = [...blocos]; [n[i], n[i + d]] = [n[i + d], n[i]]; aoMudar(n) }
  const [inserirEm, setInserirEm] = useState<number | null>(null)

  return (
    <div className="space-y-2">
      {blocos.map((b, i) => (
        <div key={i} className="space-y-2">
        <div className="rounded-lg border border-border bg-background/40 p-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="rotulo">{ROTULOS[b.tipo]}</span>
            <span className="flex">
              <button type="button" className={icone} aria-label="Mover para cima" disabled={i === 0} onClick={() => mover(i, -1)}><ArrowUp className="size-4" /></button>
              <button type="button" className={icone} aria-label="Mover para baixo" disabled={i === blocos.length - 1} onClick={() => mover(i, 1)}><ArrowDown className="size-4" /></button>
              <button type="button" className={icone} aria-label="Duplicar bloco" onClick={() => aoMudar([...blocos.slice(0, i + 1), { ...b }, ...blocos.slice(i + 1)])}><Copy className="size-4" /></button>
              <button type="button" className={icone} aria-label="Remover bloco" onClick={() => aoMudar(blocos.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            </span>
          </div>
          {b.tipo === 'texto' ? (
            <div className="space-y-2">
              <Texto html={b.html} aoMudar={(html) => trocar(i, { html })} />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Alinhar valor={b.alinhamento} aoMudar={(alinhamento) => trocar(i, { alinhamento })} />
                <label className="flex items-center gap-1.5">Tamanho <input type="number" min={12} max={40} value={b.tamanho} onChange={(e) => trocar(i, { tamanho: Number(e.target.value) || 16 })} className={`${entrada} w-16`} /></label>
              </div>
            </div>
          ) : b.tipo === 'imagem' ? (
            <Imagem b={b} mudar={(p) => trocar(i, p)} />
          ) : b.tipo === 'botao' ? (
            <div className="space-y-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <input value={b.texto} onChange={(e) => trocar(i, { texto: e.target.value })} placeholder="Texto do botão" aria-label="Texto do botão" className={entrada} />
                <input value={b.link} onChange={(e) => trocar(i, { link: e.target.value })} placeholder="https://..." aria-label="Link do botão" className={entrada} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Alinhar valor={b.alinhamento} aoMudar={(alinhamento) => trocar(i, { alinhamento })} />
                <label className="flex items-center gap-1.5">Cor <input type="color" value={b.cor} onChange={(e) => trocar(i, { cor: e.target.value })} className="h-9 w-12 rounded-md border border-input bg-background p-1" /></label>
              </div>
            </div>
          ) : b.tipo === 'espaco' ? (
            <label className="flex items-center gap-1.5 text-sm">Altura <input type="number" min={4} max={200} value={b.altura} onChange={(e) => trocar(i, { altura: Number(e.target.value) || 24 })} className={`${entrada} w-20`} /> px</label>
          ) : b.tipo === 'html' ? (
            <textarea value={b.html} onChange={(e) => trocar(i, { html: e.target.value })} spellCheck={false} aria-label="HTML do bloco" placeholder="Cole o HTML deste trecho" className="h-32 w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs focus-visible:outline-2 focus-visible:outline-ring" />
          ) : null}
        </div>
        {i < blocos.length - 1 ? (
          inserirEm === i ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {TIPOS_DE_BLOCO.map((t) => <button key={t.tipo} type="button" className={mini} onClick={() => { aoMudar([...blocos.slice(0, i + 1), blocoPadrao(t.tipo), ...blocos.slice(i + 1)]); setInserirEm(null) }}>+ {t.rotulo}</button>)}
              <button type="button" className={`${mini} border-transparent text-muted-foreground`} onClick={() => setInserirEm(null)}>Cancelar</button>
            </div>
          ) : (
            <button type="button" aria-label="Inserir um bloco aqui" onClick={() => setInserirEm(i)} className="mx-auto flex h-6 w-full items-center justify-center rounded text-xs text-muted-foreground opacity-60 hover:bg-accent hover:opacity-100">+</button>
          )
        ) : null}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <span className="text-xs text-muted-foreground">Adicionar:</span>
        {TIPOS_DE_BLOCO.map((t) => (
          <button key={t.tipo} type="button" className={mini} onClick={() => aoMudar([...blocos, blocoPadrao(t.tipo)])}>+ {t.rotulo}</button>
        ))}
      </div>
    </div>
  )
}
