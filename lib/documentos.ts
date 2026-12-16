import type { DocumentItem } from './types'

/**
 * Arquivos enviados para o Acesso rápido (imagem, PDF, vídeo...). Ficam
 * no bucket PRIVADO "documentos" do Supabase; quem abre passa pela rota
 * /api/documentos/<id>/arquivo, que confere o login de colaborador e só
 * então entrega um link assinado e temporário.
 */
export const BUCKET_DOCUMENTOS = 'documentos'

/** Limite por arquivo (igual ao do bucket). */
export const TAMANHO_MAX_DOCUMENTO = 50 * 1024 * 1024

/** Formato do caminho que o servidor gera: só esse é aceito ao salvar. */
export const CAMINHO_DOCUMENTO = /^docs\/[0-9a-f-]{36}-[A-Za-z0-9._-]{1,120}$/

/** Para onde o item aponta: o arquivo (pela rota protegida) ou o link. */
export function hrefDoDocumento(doc: Pick<DocumentItem, 'id' | 'url' | 'arquivo_caminho'>): string {
  return doc.arquivo_caminho ? `/api/documentos/${doc.id}/arquivo` : (doc.url ?? '#')
}

/** "PDF", "Imagem", "Vídeo"… a partir do tipo do arquivo. */
export function tipoDoArquivo(mime: string | null | undefined, nome?: string | null): string {
  const m = (mime ?? '').toLowerCase()
  if (m === 'application/pdf') return 'PDF'
  if (m.startsWith('image/')) return 'Imagem'
  if (m.startsWith('video/')) return 'Vídeo'
  if (m.startsWith('audio/')) return 'Áudio'
  if (m.includes('spreadsheet') || m.includes('excel') || /\.(xlsx?|csv)$/i.test(nome ?? '')) return 'Planilha'
  if (m.includes('presentation') || m.includes('powerpoint') || /\.(pptx?|key)$/i.test(nome ?? '')) return 'Apresentação'
  if (m.includes('word') || /\.(docx?)$/i.test(nome ?? '')) return 'Documento'
  if (m.includes('zip') || /\.(zip|rar|7z)$/i.test(nome ?? '')) return 'Compactado'
  return 'Arquivo'
}

export function tamanhoLegivel(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} MB`
}

/** Nome de arquivo seguro para o caminho no bucket (sem acento nem espaço). */
export function nomeDeArquivoSeguro(nome: string): string {
  const limpo = nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
  return limpo || 'arquivo'
}
