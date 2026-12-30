/** Enquanto a página carrega: a mesma forma de cabeçalho e tabela, sem pular na tela. */
export default function Carregando() {
  return (
    <div aria-busy="true" aria-label="Carregando" className="animate-pulse">
      <div className="mb-4 h-8 w-48 rounded-md bg-muted" />
      <div className="h-9 w-full max-w-md rounded-md bg-muted" />
      <div className="mt-3 space-y-px overflow-hidden rounded-xl border border-border">
        {Array.from({ length: 8 }, (_, i) => <div key={i} className="h-11 bg-card" />)}
      </div>
    </div>
  )
}
