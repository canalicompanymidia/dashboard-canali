/** Etiquetas de personalização (%NOME%) que o envio sabe preencher. */
export const VARIAVEIS_BASE: [string, string][] = [
  ['FIRSTNAME', 'Primeiro nome'], ['LASTNAME', 'Sobrenome'], ['FULLNAME', 'Nome completo'], ['EMAIL', 'E-mail'],
  ['PHONE', 'Telefone'], ['TODAY', 'Data de hoje'], ['UNSUBSCRIBELINK', 'Link de descadastro'],
]
const OUTRAS = ['SENDER-INFO', 'SENDER-INFO-SINGLELINE', 'UPDATELINK', 'LISTNAME']
export const PADRAO_DE_VARIAVEL = /%([A-Za-z][A-Za-z0-9_-]{0,60})%/g

export function variaveisValidas(campos: string[]): Set<string> {
  return new Set([...VARIAVEIS_BASE.map(([v]) => v), ...OUTRAS, ...campos.map((c) => c.toUpperCase())])
}

/** Etiquetas escritas no texto que o envio não conhece (erro de digitação, quase sempre). */
export function variaveisDesconhecidas(texto: string, validas: Set<string>): string[] {
  const semTags = texto.replace(/<[^>]*>/g, ' ')
  return [...new Set([...semTags.matchAll(PADRAO_DE_VARIAVEL)].filter((m) => !validas.has(m[1].toUpperCase())).map((m) => m[0]))]
}
