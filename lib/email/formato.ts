const dataHora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const soData = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })
const inteiro = new Intl.NumberFormat('pt-BR')

/** Tudo no Hub aparece em horário de São Paulo. */
export const fDataHora = (iso: string | null | undefined) => (iso ? dataHora.format(new Date(iso)) : '—')
export const fData = (iso: string | null | undefined) => (iso ? soData.format(new Date(iso)) : '—')
export const fNum = (n: number) => inteiro.format(n)
