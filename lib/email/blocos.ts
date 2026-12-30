// Editor de blocos do e-mail: tipos e a montagem do HTML.
// Sem dependência de servidor: o editor (cliente) e as ações usam o mesmo arquivo.

export type Alinhamento = 'left' | 'center' | 'right'
export type Bloco =
  | { tipo: 'texto'; html: string; alinhamento: Alinhamento; tamanho: number }
  | { tipo: 'imagem'; url: string; alt: string; link: string; largura: number; alinhamento: Alinhamento }
  | { tipo: 'botao'; texto: string; link: string; cor: string; alinhamento: Alinhamento }
  | { tipo: 'espaco'; altura: number }
  | { tipo: 'divisor' }
  | { tipo: 'html'; html: string }

export const TIPOS_DE_BLOCO: { tipo: Bloco['tipo']; rotulo: string }[] = [
  { tipo: 'texto', rotulo: 'Texto' },
  { tipo: 'imagem', rotulo: 'Imagem' },
  { tipo: 'botao', rotulo: 'Botão' },
  { tipo: 'espaco', rotulo: 'Espaçador' },
  { tipo: 'divisor', rotulo: 'Linha' },
  { tipo: 'html', rotulo: 'HTML' },
]

export function blocoPadrao(tipo: Bloco['tipo']): Bloco {
  switch (tipo) {
    case 'texto': return { tipo, html: 'Olá, %FIRSTNAME%!', alinhamento: 'left', tamanho: 16 }
    case 'imagem': return { tipo, url: '', alt: '', link: '', largura: 560, alinhamento: 'center' }
    case 'botao': return { tipo, texto: 'Quero participar', link: 'https://', cor: '#1c1917', alinhamento: 'center' }
    case 'espaco': return { tipo, altura: 24 }
    case 'divisor': return { tipo }
    default: return { tipo: 'html', html: '' }
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = (v: unknown, min: number, max: number, padrao: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : padrao)
const alinh = (v: unknown): Alinhamento => (v === 'center' || v === 'right' ? v : 'left')
const cor = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : '#1c1917')
const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
/** Só http(s), mailto, tel ou uma variável (%LINK%): nada de javascript:. */
const url = (v: unknown) => { const s = txt(v, 2000).trim(); return /^(https?:\/\/|mailto:|tel:|%[A-Z0-9_-]+%$)/i.test(s) ? s : '' }

/** O que o editor de texto produz: remove script, eventos e endereços perigosos. */
function textoSeguro(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|form)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|form|input|link|meta)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|data|vbscript):[^"']*\2/gi, '$1="#"')
}

/** Aceita só blocos conhecidos, com valores dentro dos limites. */
export function normalizarBlocos(bruto: unknown): Bloco[] | null {
  if (!Array.isArray(bruto)) return null
  const saida: Bloco[] = []
  for (const b of bruto.slice(0, 200) as Record<string, unknown>[]) {
    switch (b?.tipo) {
      case 'texto': saida.push({ tipo: 'texto', html: textoSeguro(txt(b.html, 50_000)), alinhamento: alinh(b.alinhamento), tamanho: num(b.tamanho, 12, 40, 16) }); break
      case 'imagem': saida.push({ tipo: 'imagem', url: url(b.url), alt: txt(b.alt, 300), link: url(b.link), largura: num(b.largura, 40, 600, 560), alinhamento: alinh(b.alinhamento) }); break
      case 'botao': saida.push({ tipo: 'botao', texto: txt(b.texto, 120), link: url(b.link), cor: cor(b.cor), alinhamento: alinh(b.alinhamento) }); break
      case 'espaco': saida.push({ tipo: 'espaco', altura: num(b.altura, 4, 200, 24) }); break
      case 'divisor': saida.push({ tipo: 'divisor' }); break
      case 'html': saida.push({ tipo: 'html', html: txt(b.html, 200_000) }); break
    }
  }
  return saida
}

/** Texto do botão legível sobre a cor escolhida. */
function contraste(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1c1917' : '#ffffff'
}

function umBloco(b: Bloco): string {
  const linha = (conteudo: string, align: Alinhamento = 'left', pad = '8px 24px') => `<tr><td align="${align}" style="padding:${pad}">${conteudo}</td></tr>`
  switch (b.tipo) {
    case 'texto':
      return linha(`<div style="font:${b.tamanho}px/1.6 Arial,Helvetica,sans-serif;color:#1c1917;text-align:${b.alinhamento}">${b.html}</div>`, b.alinhamento)
    case 'imagem': {
      if (!b.url) return ''
      const img = `<img src="${esc(b.url)}" alt="${esc(b.alt)}" width="${b.largura}" style="display:block;max-width:100%;height:auto;border:0${b.alinhamento === 'center' ? ';margin:0 auto' : ''}">`
      return linha(b.link ? `<a href="${esc(b.link)}">${img}</a>` : img, b.alinhamento, '8px 20px')
    }
    case 'botao':
      return linha(`<a href="${esc(b.link || '#')}" style="display:inline-block;background:${b.cor};color:${contraste(b.cor)};font:bold 16px/1 Arial,Helvetica,sans-serif;text-decoration:none;padding:14px 28px;border-radius:8px">${esc(b.texto)}</a>`, b.alinhamento, '12px 24px')
    case 'espaco':
      return `<tr><td height="${b.altura}" style="height:${b.altura}px;font-size:0;line-height:0">&nbsp;</td></tr>`
    case 'divisor':
      return linha('<div style="border-top:1px solid #e5e5e5;font-size:0;line-height:0">&nbsp;</div>', 'left', '12px 24px')
    default:
      return `<tr><td>${b.html}</td></tr>`
  }
}

/** E-mail completo, em tabela de 600px, como os leitores de e-mail esperam. */
export function blocosParaHtml(blocos: Bloco[]): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px">
<tr><td height="16" style="height:16px;font-size:0;line-height:0">&nbsp;</td></tr>
${blocos.map(umBloco).join('\n')}
<tr><td height="16" style="height:16px;font-size:0;line-height:0">&nbsp;</td></tr>
</table>
</td></tr></table>
</body></html>`
}
