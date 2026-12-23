export type LinhaWebinario = { id: string; funil: string; data: string; [campo: string]: unknown }

export type Resultado = { ok: true } | { ok: false; code: string }

export type ApiPainel = {
  linhas: LinhaWebinario[]
  nome: string
  podeEscrever: boolean
  salvar: (id: string, doc: Record<string, unknown>) => Promise<Resultado>
  excluir: (id: string) => Promise<Resultado>
  listar: () => Promise<LinhaWebinario[] | null>
}
