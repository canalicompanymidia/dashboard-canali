import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import { achatar, indexar, type Gatilho, type Passo } from '@/lib/email/automacao-tipos'
import { enviadosHoje, enviarUm, lerConfigEnvio, montar, type CampoVar } from '@/lib/email/envio'
import { acrescentarLinha, idDaPlanilha } from '@/lib/email/planilhas'
import { entregarWebhooks, urlSegura } from '@/lib/email/webhooks'

/**
 * Motor das automações. O cron chama rodarAutomacoes a cada minuto:
 *   1. eventos (tag adicionada, entrou na lista, campo mudou) viram execuções;
 *   2. cada execução vencida anda pelo fluxo até um "Aguarde" ou o fim.
 * Em ensaio, nada sai do Hub: cada passo só é registrado no log.
 */

type Automacao = { id: number; status: string; gatilhos: Gatilho[]; passos: Passo[] }
type Execucao = { id: number; automacao_id: number; contato_id: number; passo: string | null; ensaio: boolean; espera_desde: string | null; passos_feitos: number }
type Contato = { id: number; email: string; nome: string; sobrenome: string; telefone: string; campos: Record<string, string> }

const MAX_PASSOS_POR_VEZ = 40
const MAX_PASSOS_TOTAL = 500
const MIN = 60_000

/** Próxima ocorrência de HH:MM (horário de Brasília) em um dos dias da semana dados. */
function proximaHora(hora: string, dias: number[]): Date {
  const [h, m] = hora.split(':').map(Number)
  const agoraSp = new Date(Date.now() - 3 * 3_600_000)
  for (let i = 0; i < 8; i++) {
    const alvo = new Date(Date.UTC(agoraSp.getUTCFullYear(), agoraSp.getUTCMonth(), agoraSp.getUTCDate() + i, h + 3, m))
    const diaSp = new Date(alvo.getTime() - 3 * 3_600_000).getUTCDay()
    if (alvo.getTime() > Date.now() && (!dias.length || dias.includes(diaSp))) return alvo
  }
  return new Date(Date.now() + 24 * 60 * MIN)
}

function dentroDaJanela(de: string, ate: string, dias: number[]): boolean {
  const sp = new Date(Date.now() - 3 * 3_600_000)
  const agora = `${String(sp.getUTCHours()).padStart(2, '0')}:${String(sp.getUTCMinutes()).padStart(2, '0')}`
  return agora >= de && agora <= ate && (!dias.length || dias.includes(sp.getUTCDay()))
}

export async function criarExecucao(db: SupabaseClient, a: Automacao, contatoId: number, gatilho: Gatilho | null): Promise<boolean> {
  if (a.status !== 'ativa' && a.status !== 'ensaio') return false
  if (!gatilho || gatilho.vezes !== 'varias') {
    const { count } = await db.from('em_execucoes').select('id', { count: 'exact', head: true }).eq('automacao_id', a.id).eq('contato_id', contatoId)
    if (count) return false
  } else {
    // "Várias vezes": entra de novo, mas não enquanto ainda está dentro.
    const { count } = await db.from('em_execucoes').select('id', { count: 'exact', head: true }).eq('automacao_id', a.id).eq('contato_id', contatoId).eq('status', 'ativa')
    if (count) return false
  }
  if (gatilho?.segmento) {
    const { data } = await db.rpc('em_contato_corresponde', { p_contato: contatoId, def: gatilho.segmento })
    if (data !== true) return false
  }
  const { error } = await db.from('em_execucoes').insert({ automacao_id: a.id, contato_id: contatoId, passo: a.passos[0]?.id ?? null, ensaio: a.status === 'ensaio' })
  return !error
}

export async function rodarAutomacoes(db: SupabaseClient, prazoMs: number): Promise<{ entradas: number; passos: number; motivo: string }> {
  const inicio = Date.now()
  const { data: trava } = await db.from('em_sync').select('valor').eq('chave', 'automacoes').maybeSingle()
  const desde = (trava?.valor as { rodando_desde?: string } | null)?.rodando_desde
  if (desde && Date.now() - new Date(desde).getTime() < 70_000) return { entradas: 0, passos: 0, motivo: 'ocupado' }
  const marcar = (v: string | null) => db.from('em_sync').upsert({ chave: 'automacoes', valor: { rodando_desde: v }, atualizado_em: new Date().toISOString() })
  await marcar(new Date().toISOString())

  let entradas = 0
  let passos = 0
  try {
    const { data: lidas } = await db.from('em_automacoes').select('id,status,gatilhos,passos').in('status', ['ativa', 'ensaio'])
    const automacoes = new Map<number, Automacao>(((lidas ?? []) as Automacao[]).map((a) => [a.id, a]))

    // 1. Eventos → execuções.
    const { data: eventos } = await db.from('em_eventos').select('id,tipo,contato_id,alvo').order('id').limit(400)
    const { data: ganchos } = await db.from('em_webhooks').select('id,url,eventos,lista_id,status').neq('status', 'inativo')
    for (const e of eventos ?? []) {
      if (e.tipo.startsWith('wh_')) { await entregarWebhooks(db, e, ganchos ?? []); continue }
      for (const a of automacoes.values()) {
        const g = a.gatilhos.find((x) => x.tipo === e.tipo && (x.alvo === e.alvo || x.alvo === 0))
        if (g && (await criarExecucao(db, a, e.contato_id, g))) entradas++
      }
    }
    if (eventos?.length) await db.from('em_eventos').delete().lte('id', eventos[eventos.length - 1].id)

    // Objetivos: quem está antes de um objetivo e atingiu as condições pula para depois dele.
    for (const a of automacoes.values()) {
      const planos = achatar(a.passos)
      const mapa = planos.some((p) => p.tipo === 'objetivo') ? indexar(a.passos) : null
      if (!mapa) continue
      for (const [i, p] of planos.entries()) {
        if (p.tipo !== 'objetivo' || !p.condicoes?.grupos.some((g) => g.cond.length)) continue
        // null no destino = o objetivo é o último passo; o contato conclui na próxima passada.
        await db.rpc('em_objetivo_aplicar', { p_automacao: a.id, p_objetivo: p.id, p_antes: planos.slice(0, i + 1).map((x) => x.id), p_destino: mapa.get(p.id)?.prox ?? null, def: p.condicoes })
      }
    }

    // 2. Execuções vencidas.
    const { data: campos } = await db.from('em_campos').select('id,variavel')
    const config = await lerConfigEnvio(db)
    let saldo = config.por_dia - (await enviadosHoje(db))
    const { data: fila } = await db.from('em_execucoes').select('id,automacao_id,contato_id,passo,ensaio,espera_desde,passos_feitos')
      .eq('status', 'ativa').lte('proxima_em', new Date().toISOString()).order('proxima_em').limit(300)

    for (const x of (fila ?? []) as Execucao[]) {
      if (Date.now() - inicio > prazoMs) break
      const a = automacoes.get(x.automacao_id)
      // Automação desligada: o contato fica parado onde está e volta a andar quando ela for religada.
      if (!a) { await db.from('em_execucoes').update({ proxima_em: new Date(Date.now() + 30 * MIN).toISOString() }).eq('id', x.id); continue }
      const { data: contato } = await db.from('em_contatos').select('id,email,nome,sobrenome,telefone,campos').eq('id', x.contato_id).maybeSingle()
      if (!contato) continue
      const r = await andar(db, a, x, contato as Contato, (campos ?? []) as CampoVar[], saldo)
      passos += r.passos
      saldo -= r.enviados
    }
    return { entradas, passos, motivo: 'ok' }
  } finally {
    await marcar(null)
  }
}

/** Anda uma execução até um "Aguarde", o fim ou o limite de passos por vez. */
async function andar(db: SupabaseClient, a: Automacao, x: Execucao, c: Contato, campos: CampoVar[], saldo: number): Promise<{ passos: number; enviados: number }> {
  const mapa = indexar(a.passos)
  const log: { execucao_id: number; automacao_id: number; passo: string; acao: string; detalhe: string }[] = []
  const registrar = (passo: string, acao: string, detalhe = '') => log.push({ execucao_id: x.id, automacao_id: a.id, passo, acao, detalhe: detalhe.slice(0, 500) })
  const ensaio = x.ensaio
  let atual = x.passo
  let feitos = 0
  let enviados = 0
  let esperaDesde = x.espera_desde
  let fim: { status: 'concluida' | 'erro'; erro?: string } | null = null
  let proxima: Date | null = null

  while (!proxima && !fim) {
    const no = atual ? mapa.get(atual) : undefined
    if (!no) { fim = { status: 'concluida' }; break }
    if (feitos >= MAX_PASSOS_POR_VEZ) { proxima = new Date(Date.now() + MIN); break }
    if (x.passos_feitos + feitos >= MAX_PASSOS_TOTAL) { fim = { status: 'erro', erro: 'O fluxo deu voltas demais (laço com "Vá para").' }; break }
    const p = no.passo
    feitos++

    switch (p.tipo) {
      case 'esperar': {
        if (p.modo === 'condicao') {
          const { data } = await db.rpc('em_contato_corresponde', { p_contato: c.id, def: p.condicoes })
          const estourou = p.limite_dias && esperaDesde && Date.now() - new Date(esperaDesde).getTime() > p.limite_dias * 24 * 60 * MIN
          if (data === true || estourou) { registrar(p.id, 'aguardou', estourou ? 'limite de tempo atingido' : 'condição atendida'); esperaDesde = null; atual = no.prox; break }
          esperaDesde ??= new Date().toISOString()
          proxima = new Date(Date.now() + 10 * MIN)
          feitos--
          break
        }
        // Com janela (de–até): se agora já está dentro dela, segue na hora.
        if (p.modo === 'hora' && p.ate && dentroDaJanela(p.hora ?? '00:00', p.ate, p.dias ?? [])) { registrar(p.id, 'aguardou', 'já dentro do horário'); atual = no.prox; break }
        const ate = p.modo === 'hora' ? proximaHora(p.hora ?? '09:00', p.dias ?? [])
          : new Date(Date.now() + (p.valor ?? 1) * (p.unidade === 'minutos' ? MIN : p.unidade === 'horas' ? 60 * MIN : 24 * 60 * MIN))
        registrar(p.id, 'aguardando', `até ${ate.toISOString()}`)
        proxima = ate
        atual = no.prox
        break
      }
      case 'se': {
        const { data } = await db.rpc('em_contato_corresponde', { p_contato: c.id, def: p.condicoes })
        const ramo = data === true ? p.sim : p.nao
        registrar(p.id, data === true ? 'sim' : 'não')
        atual = ramo?.[0]?.id ?? null
        break
      }
      case 'email': {
        if (ensaio) { registrar(p.id, 'ensaio', `enviaria "${p.assunto}"`); atual = no.prox; break }
        const [{ count: bloqueado }, { count: ativo }] = await Promise.all([
          db.from('em_bloqueios').select('email', { count: 'exact', head: true }).eq('email', c.email),
          db.from('em_contato_lista').select('lista_id', { count: 'exact', head: true }).eq('contato_id', c.id).eq('status', 1),
        ])
        if (bloqueado || !ativo) { registrar(p.id, 'pulado', bloqueado ? 'contato bloqueado' : 'sem inscrição ativa'); atual = no.prox; break }
        if (saldo - enviados <= 0) { proxima = new Date(Date.now() + 15 * MIN); feitos--; break }
        const { data: envio, error } = await db.from('em_envios').insert({ automacao_id: a.id, passo: p.id, contato_id: c.id, email: c.email }).select('id').single()
        if (error || !envio) { proxima = new Date(Date.now() + 5 * MIN); feitos--; break }
        const pronto = montar({ assunto: p.assunto ?? '', pre_cabecalho: p.pre_cabecalho ?? '', html: p.html ?? '', remetente_nome: p.remetente_nome ?? '', remetente_email: p.remetente_email ?? '', responder_para: '' }, c, campos, envio.id as number)
        const r = await enviarUm(pronto)
        if (r.ok) {
          await db.from('em_envios').update({ status: 'enviado', provedor_id: r.ids[0], enviado_em: new Date().toISOString() }).eq('id', envio.id)
          registrar(p.id, 'enviado', p.assunto ?? '')
          enviados++
          atual = no.prox
        } else if (r.status === 429 || r.status === 0 || r.status >= 500) {
          await db.from('em_envios').delete().eq('id', envio.id)
          proxima = new Date(Date.now() + 5 * MIN)
          feitos--
        } else {
          await db.from('em_envios').update({ status: 'falha', erro: r.erro }).eq('id', envio.id)
          registrar(p.id, 'falha', `provedor recusou (${r.status}): ${r.erro}`)
          atual = no.prox
        }
        break
      }
      case 'tag_add': case 'tag_rem': case 'lista_add': case 'lista_rem': case 'campo': {
        if (ensaio) { registrar(p.id, 'ensaio', 'alteraria o contato'); atual = no.prox; break }
        if (p.tipo === 'tag_add') await db.from('em_contato_tag').upsert({ contato_id: c.id, tag_id: p.alvo }, { onConflict: 'contato_id,tag_id', ignoreDuplicates: true })
        else if (p.tipo === 'tag_rem') await db.from('em_contato_tag').delete().eq('contato_id', c.id).eq('tag_id', p.alvo)
        // Cadastrar não reinscreve quem cancelou ou foi devolvido.
        else if (p.tipo === 'lista_add') await db.from('em_contato_lista').upsert({ contato_id: c.id, lista_id: p.alvo, status: 1, origem: 'automação' }, { onConflict: 'contato_id,lista_id', ignoreDuplicates: true })
        else if (p.tipo === 'lista_rem') {
          // alvo 0 = todas as listas.
          const q = db.from('em_contato_lista').update({ status: 2, cancelado_em: new Date().toISOString() }).eq('contato_id', c.id).in('status', [0, 1])
          await (p.alvo ? q.eq('lista_id', p.alvo) : q)
        }
        else {
          const novos = { ...c.campos }
          // %HOJE% vira a data do dia (horário de Brasília).
          if (p.texto) novos[String(p.alvo)] = p.texto === '%HOJE%' ? new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10) : p.texto
          else delete novos[String(p.alvo)]
          await db.from('em_contatos').update({ campos: novos, atualizado_em: new Date().toISOString() }).eq('id', c.id)
          c.campos = novos
        }
        registrar(p.id, 'feito')
        atual = no.prox
        break
      }
      case 'webhook': {
        if (ensaio) { registrar(p.id, 'ensaio', `chamaria ${p.url}`); atual = no.prox; break }
        if (!urlSegura(p.url ?? '')) { registrar(p.id, 'falha', 'endereço não permitido'); atual = no.prox; break }
        // Mesmo formato que a ActiveCampaign envia: campos de formulário contact[...].
        const corpo = new URLSearchParams({ type: 'automation', 'contact[id]': String(c.id), 'contact[email]': c.email, 'contact[first_name]': c.nome, 'contact[last_name]': c.sobrenome, 'contact[phone]': c.telefone })
        for (const f of campos) if (c.campos?.[String(f.id)]) corpo.set(`contact[fields][${f.variavel.toLowerCase()}]`, c.campos[String(f.id)])
        try {
          const res = await fetch(p.url!, { method: 'POST', body: corpo, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
          registrar(p.id, res.ok ? 'feito' : 'falha', `resposta ${res.status}`)
        } catch (e) {
          registrar(p.id, 'falha', e instanceof Error ? e.message : 'sem resposta')
        }
        atual = no.prox
        break
      }
      case 'planilha': {
        if (ensaio) { registrar(p.id, 'ensaio', 'adicionaria uma linha na planilha'); atual = no.prox; break }
        const planilha = idDaPlanilha(p.url ?? '')
        const quando = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }).format(new Date())
        const falhou = planilha ? await acrescentarLinha(planilha, p.texto ?? '', [quando, c.email, c.nome, c.sobrenome, c.telefone]) : 'endereço da planilha inválido'
        registrar(p.id, falhou ? 'falha' : 'feito', falhou ?? '')
        atual = no.prox
        break
      }
      case 'iniciar': {
        const { data: outra } = await db.from('em_automacoes').select('id,status,gatilhos,passos').eq('id', p.alvo).maybeSingle()
        const entrou = outra && !ensaio ? await criarExecucao(db, outra as Automacao, c.id, null) : false
        registrar(p.id, ensaio ? 'ensaio' : entrou ? 'feito' : 'pulado', ensaio ? 'iniciaria outra automação' : '')
        atual = no.prox
        break
      }
      case 'encerrar_outra': {
        if (!ensaio) await db.from('em_execucoes').update({ status: 'encerrada', terminou_em: new Date().toISOString() }).eq('automacao_id', p.alvo).eq('contato_id', c.id).eq('status', 'ativa')
        registrar(p.id, ensaio ? 'ensaio' : 'feito', ensaio ? 'encerraria outra automação' : '')
        atual = no.prox
        break
      }
      case 'ir_para': registrar(p.id, 'feito'); atual = p.destino ?? null; break
      // Chegou andando: segue em frente. (Quem atinge as condições antes pula para cá pelo motor.)
      case 'objetivo': registrar(p.id, 'passou'); atual = no.prox; break
      default: registrar(p.id, 'fim'); fim = { status: 'concluida' }
    }
    if (!proxima && !fim && !atual) fim = { status: 'concluida' }
  }

  if (log.length) await db.from('em_execucao_log').insert(log)
  await db.from('em_execucoes').update(
    fim
      ? { status: fim.status, erro: fim.erro ?? null, passo: null, terminou_em: new Date().toISOString(), passos_feitos: x.passos_feitos + feitos }
      : { passo: atual, proxima_em: (proxima ?? new Date()).toISOString(), espera_desde: esperaDesde, passos_feitos: x.passos_feitos + feitos },
  ).eq('id', x.id)
  return { passos: feitos, enviados }
}
