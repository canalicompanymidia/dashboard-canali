// @ts-nocheck
/* Painel de Webinários: a lógica do painel antigo (artifact do claude.ai),
   trazida para o Hub quase sem mudanças. Opera sobre a marcação de
   ./marcacao.ts dentro do contêiner .pw; os dados chegam por `api`. */
import type { ApiPainel } from './tipos'

export function iniciarPainel(api: ApiPainel): () => void {


const FUNIS = {
  'loja-pronta': { nome:'Loja Pronta', aplicacoes:false, dow:3, hora:'20h' },
  'sellerup':    { nome:'SellerUp',    aplicacoes:false, dow:1, hora:'20h' },
  'high-ticket': { nome:'High Ticket', aplicacoes:true,  dow:2, hora:'20h' },
};
const ORDEM = ['sellerup','high-ticket','loja-pronta'];
const DIAS = ['domingo','segunda','terça','quarta','quinta','sexta','sábado'];

const $ = (s, el=document) => el.querySelector(s);
const el = (tag, attrs={}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k,v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === false || v == null) continue;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
};

/* ---------- estado ---------- */
let db = null, dbTentado = false, downloads = null;
let podeEscrever = null;
let linhas = [];
let aba = 'geral';
let periodo = '8';
let editandoId = null;
let ultimaAtualizacao = null;
let abertos = new Set();
try { const a = localStorage.getItem('pw-aba'); if (a) aba = a; } catch(e){}
try { const p = localStorage.getItem('pw-periodo'); if (p) periodo = p; } catch(e){}
const hashAba = (location.hash||'').replace('#','');
if (FUNIS[hashAba] || hashAba === 'geral') aba = hashAba;

/* ---------- utilidades ---------- */
const fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits:0 });
const fmtPct1 = new Intl.NumberFormat('pt-BR', { style:'percent', minimumFractionDigits:1, maximumFractionDigits:1 });
const fmtPct0 = new Intl.NumberFormat('pt-BR', { style:'percent', maximumFractionDigits:0 });
const n = v => (v == null || v === '' || Number.isNaN(Number(v))) ? null : Number(v);
const ratio = (a, b) => (n(a) == null || !n(b)) ? null : n(a) / n(b);
const fInt = v => n(v) == null ? '—' : fmtInt.format(v);
const fPct = v => v == null ? '—' : fmtPct1.format(v);
const fBRL = v => n(v) == null ? '—' : new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL', maximumFractionDigits:0 }).format(v);
const fBRLc = v => { const x = n(v); if (x == null) return '—'; if (Math.abs(x) >= 1e6) return 'R$ '+(x/1e6).toLocaleString('pt-BR',{maximumFractionDigits:2})+' mi'; if (Math.abs(x) >= 1e4) return 'R$ '+(x/1e3).toLocaleString('pt-BR',{maximumFractionDigits:1})+' mil'; return fBRL(x); };
const corteAcompanhamento = () => isoData(addDias(inicioSemana(new Date()), -21));   // só as últimas 4 semanas entram no controle de pendências
const ytUrl = id => id ? 'https://youtu.be/' + id : '';
function parseData(s){ const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); }
function isoData(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function ddmm(s){ const d = parseData(s); return String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0'); }
function ddmmaa(s){ return ddmm(s)+'/'+s.slice(0,4); }
function diaSemana(s){ return DIAS[parseData(s).getDay()]; }
function hojeISO(){ return isoData(new Date()); }
function inicioSemana(d){ const x = new Date(d); const dow = (x.getDay()+6)%7; x.setDate(x.getDate()-dow); x.setHours(0,0,0,0); return x; }
function addDias(d, k){ const x = new Date(d); x.setDate(x.getDate()+k); return x; }
function cap(s){ return s.charAt(0).toUpperCase()+s.slice(1); }

/* VIP só vale quando vem do disparo, da planilha ou foi digitado; o "grupo mais recente" (sendflow-grupo) não representa os presentes. */
function vipValido(r){ return n(r.vip) != null && r.vipFonte !== 'sendflow-grupo' ? n(r.vip) : null; }
function metricas(r){
  const vip = vipValido(r), pico = n(r.pico);
  const bruto = ratio(pico, vip);
  const showup = bruto != null && bruto <= 1 ? bruto : null;    // acima de 100% o dado não serve de show-up
  return {
    showup, showupBruto: bruto, noshow: showup == null ? null : 1 - showup,
    retencao: ratio(r.pitch, pico),
    conversao: ratio(r.vendas, pico),
    aplic: ratio(r.aplicacoes, pico),
    vendasAplic: ratio(r.vendas, r.aplicacoes),
  };
}
function media(arr){ const v = arr.filter(x => x != null); return v.length ? v.reduce((a,b)=>a+b,0)/v.length : null; }
function soma(arr){ const v = arr.filter(x => x != null); return v.length ? v.reduce((a,b)=>a+b,0) : null; }
function doFunil(f){ return linhas.filter(r => r.funil === f).sort((a,b) => a.data < b.data ? -1 : 1); }
function noPeriodo(arr){
  if (periodo === 'tudo') return arr;
  const k = Number(periodo);
  const corte = isoData(addDias(inicioSemana(new Date()), -7*(k-1)));
  return arr.filter(r => r.data >= corte);
}
function realizados(arr){ return arr.filter(r => r.status === 'realizado'); }

/* O que falta em cada registro (e qual rotina preenche) */
function faltas(r){
  const out = [];
  if (r.status === 'nao-teve') { if (!r.motivo) out.push(['motivo', 'equipe']); return out; }
  if (r.status === 'pendente' && r.data > hojeISO()) return out;
  const F = FUNIS[r.funil];
  if (n(r.pico) == null || n(r.pitch) == null) out.push(['YouTube', '9h']);
  if (vipValido(r) == null) out.push(['grupo VIP', '20h']);
  if (F.aplicacoes && n(r.aplicacoes) == null) out.push(['aplicações', '17h']);
  if (n(r.vendas) == null) out.push(['vendas', F.aplicacoes ? 'manual' : '17h']);
  if (n(r.custoMsg) == null) out.push(['custo de mensagens', '9h']);
  return out;
}
function avisos(r){
  const out = [];
  const m = metricas(r);
  if (m.showupBruto != null && m.showupBruto > 1) out.push('pico maior que o grupo VIP: show-up não calculado');
  if (n(r.pitch) != null && n(r.pico) != null && r.pitch > r.pico) out.push('pitch maior que o pico');
  if (r.vipFonte === 'sendflow-grupo') out.push('VIP veio do grupo mais recente, não do disparo');
  return out;
}

/* ---------- toast ---------- */
let toastT;
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.classList.add('ver'); clearTimeout(toastT); toastT = setTimeout(()=>t.classList.remove('ver'), 2600); }

/* ---------- cabeçalho ---------- */
function renderCabecalho(){
  const hoje = new Date();
  $('#hoje').textContent = cap(DIAS[hoje.getDay()])+', '+String(hoje.getDate()).padStart(2,'0')+'/'+String(hoje.getMonth()+1).padStart(2,'0')+'/'+hoje.getFullYear();
  const rz = realizados(linhas);
  const vendas = soma(rz.map(r => n(r.vendas)));
  $('#resumo-geral').textContent = rz.length ? `${rz.length} webinários realizados em 2026 · ${fmtInt.format(vendas||0)} vendas` : '';
  $('#atualizado').textContent = ultimaAtualizacao ? 'Dados ao vivo · última alteração '+ultimaAtualizacao : '';
}

/* ---------- esta semana ---------- */
function renderSemana(){
  const ini = inicioSemana(new Date()), fim = addDias(ini, 6);
  const a = isoData(ini), b = isoData(fim), hoje = hojeISO();
  $('#semana-datas').textContent = `${ddmm(a)} a ${ddmm(b)}`;
  const grid = $('#semana-grid'); grid.innerHTML = '';
  for (const f of ORDEM) {
    const F = FUNIS[f];
    const prevista = isoData(addDias(ini, (F.dow+6)%7));
    const regs = doFunil(f).filter(r => r.data >= a && r.data <= b);
    const r = regs[regs.length-1];
    const dataRef = r ? r.data : prevista;
    let selo, estado, extras = null, acoes = [];
    const quando = `${cap(diaSemana(dataRef))}, ${ddmm(dataRef)}`;
    if (!r) {
      if (prevista > hoje) { selo = el('span', {class:'selo prev'}, 'Previsto'); estado = `Live prevista às ${F.hora}. O registro é criado pela rotina das 20h.`; }
      else { selo = el('span', {class:'selo vazio'}, 'Sem registro'); estado = 'A live deste dia ainda não tem registro.'; }
      if (podeEscrever !== false) acoes.push(el('button', {class:'btn secundario pequeno', onclick:()=>abrirForm({funil:f, data:prevista, status: prevista > hoje ? 'pendente' : 'realizado'})}, prevista > hoje ? 'Agendar' : 'Registrar'));
    } else if (r.status === 'realizado') {
      const m = metricas(r), fl = faltas(r);
      selo = el('span', {class:'selo ok'}, fl.length ? 'Parcial' : 'Realizado');
      estado = el('span', {}, 'Pico ', el('b', {}, fInt(r.pico)), ' · show-up ', el('b', {}, fPct(m.showup)), ' · ', el('b', {}, fInt(r.vendas)), n(r.vendas)===1?' venda':' vendas', m.conversao!=null ? ` (${fPct(m.conversao)})` : '');
      extras = chipsFaltas(fl, avisos(r));
      if (podeEscrever !== false) acoes.push(el('button', {class:'btn discreto pequeno', onclick:()=>abrirForm(r)}, 'Editar'));
    } else if (r.status === 'nao-teve') {
      selo = el('span', {class:'selo nao'}, 'Não teve');
      estado = r.motivo || 'Motivo não informado.';
      if (podeEscrever !== false) acoes.push(el('button', {class:'btn discreto pequeno', onclick:()=>abrirForm(r)}, 'Editar'));
    } else {
      const passou = r.data <= hoje;
      selo = el('span', {class:'selo '+(passou?'pend':'prev')}, passou ? 'Aguardando dados' : 'Agendado');
      estado = passou ? 'A live aconteceu e os números ainda estão chegando.' : `Live marcada para as ${F.hora}.`;
      if (passou) extras = chipsFaltas(faltas(r), []);
      if (podeEscrever !== false) acoes.push(el('button', {class:'btn '+(passou?'primario':'secundario')+' pequeno', onclick:()=>abrirForm(r)}, 'Preencher'));
    }
    acoes.push(el('button', {class:'link', onclick:()=>irAba(f)}, 'Ver histórico'));
    grid.append(el('div', {class:'cartao sem-item'},
      el('div', {class:'topo'}, el('span', {class:'rotulo'}, F.nome), selo),
      el('div', {class:'quando num'}, quando),
      el('div', {class:'estado num'}, estado),
      extras,
      el('div', {class:'acoes'}, acoes)));
  }
}
function chipsFaltas(fl, av){
  if (!fl.length && !av.length) return el('div', {class:'faltas'}, el('span', {class:'falta ok'}, 'Completo'));
  const box = el('div', {class:'faltas'});
  for (const [o, q] of fl) box.append(el('span', {class:'falta', title: q === 'equipe' || q === 'manual' ? 'Preenchimento manual' : 'Rotina das '+q}, 'falta '+o));
  for (const a of av) box.append(el('span', {class:'falta neutro'}, a));
  return box;
}

/* ---------- pendências ---------- */
function renderPendencias(){
  const box = $('#pend-lista'); box.innerHTML = '';
  const corte = corteAcompanhamento();
  const hoje = hojeISO();
  const itens = linhas.filter(r => r.data >= corte && r.data <= hoje).map(r => ({ r, fl: faltas(r), av: avisos(r) })).filter(x => x.fl.length || x.av.length).sort((a,b) => a.r.data < b.r.data ? 1 : -1);
  if (!itens.length) { box.append(el('div', {class:'pend-vazio'}, 'Tudo registrado nas últimas 4 semanas.')); return; }
  for (const {r, fl, av} of itens) {
    const chips = el('div', {class:'oque'});
    for (const [o, q] of fl) chips.append(el('span', {class:'falta'}, o, el('span', {class:'fraco'}, q === 'equipe' || q === 'manual' ? ' · manual' : ' · rotina '+q)));
    for (const a of av) chips.append(el('span', {class:'falta neutro'}, a));
    box.append(el('div', {class:'pend-item'},
      el('div', {class:'qual num'}, `${FUNIS[r.funil].nome} · ${ddmm(r.data)}`, el('span', {class:'legenda'}, cap(diaSemana(r.data))+(r.status==='nao-teve'?' · não teve':r.status==='pendente'?' · aguardando dados':''))),
      chips,
      podeEscrever !== false ? el('button', {class:'btn discreto pequeno', onclick:()=>abrirForm(r)}, 'Preencher') : el('span')));
  }
}

/* ---------- abas ---------- */
function irAba(a){ aba = a; try{ localStorage.setItem('pw-aba', a); }catch(e){} renderAbas(); renderPainel(); $('#abas').scrollIntoView({block:'start', behavior:'smooth'}); }
function renderAbas(){
  const box = $('#abas'); box.innerHTML = '';
  const itens = [['geral','Visão geral'], ...ORDEM.map(f => [f, FUNIS[f].nome])];
  for (const [k, nome] of itens) box.append(el('button', {class:'aba', role:'tab', 'aria-selected': String(aba===k), onclick:()=>irAba(k)}, nome));
}

/* ---------- painel ---------- */
function renderPainel(){
  const p = $('#painel'); p.innerHTML = '';
  if (!db && !dbTentado) { p.append(el('div', {class:'estado-vazio'}, el('h3', {}, 'Carregando os dados'), el('div', {}, 'Conectando ao banco compartilhado do painel.'))); return; }
  if (!db) { p.append(el('div', {class:'estado-vazio'}, el('h3', {}, 'Os dados não carregaram'), el('div', {}, 'Recarregue a página.'))); return; }
  if (!linhas.length) { p.append(el('div', {class:'estado-vazio'}, el('h3', {}, 'Nenhum webinário registrado ainda'), el('div', {}, 'Use "Registrar webinário" para lançar a primeira semana.'))); return; }
  if (aba === 'geral') renderGeral(p); else renderFunil(p, aba);
}

function seletorPeriodo(){
  const s = el('select', {class:'campo auto', id:'sel-periodo', onchange:(e)=>{ periodo = e.target.value; try{ localStorage.setItem('pw-periodo', periodo);}catch(x){} renderPainel(); }},
    el('option', {value:'4'}, 'Últimas 4 semanas'), el('option', {value:'8'}, 'Últimas 8 semanas'), el('option', {value:'13'}, 'Últimas 13 semanas'), el('option', {value:'tudo'}, 'Todo o histórico'));
  s.value = ['4','8','13','tudo'].includes(periodo) ? periodo : '8'; return s;
}
function nomePeriodo(){ return periodo === 'tudo' ? 'todo o histórico' : `últimas ${periodo} semanas`; }

function renderGeral(p){
  p.append(el('div', {class:'sec-cab'}, el('div', {}, el('h2', {}, 'Os três funis'), el('div', {class:'legenda sub'}, 'Último webinário realizado de cada funil e o acumulado do período.')), el('div', {class:'dir'}, el('label', {for:'sel-periodo'}, 'Período'), seletorPeriodo(), podeEscrever !== false ? el('button', {class:'btn primario', onclick:()=>abrirForm({})}, 'Registrar webinário') : null)));
  const grid = el('div', {class:'geral'});
  for (const f of ORDEM) {
    const todas = noPeriodo(doFunil(f));
    const rzTudo = realizados(doFunil(f));
    const rz = realizados(todas);
    const ult = rzTudo[rzTudo.length-1];
    const card = el('div', {class:'cartao funil-card'});
    card.append(el('div', {class:'cab'}, el('div', {}, el('div', {class:'rotulo'}, 'Funil'), el('h3', {}, FUNIS[f].nome)), el('button', {class:'link', onclick:()=>irAba(f)}, 'Abrir')));
    if (!ult) { card.append(el('div', {class:'legenda'}, 'Nenhum webinário realizado ainda.')); grid.append(card); continue; }
    const m = metricas(ult);
    card.append(el('div', {class:'legenda num'}, `Último realizado: ${diaSemana(ult.data)} ${ddmm(ult.data)}${ult.plataforma ? ' · '+ult.plataforma : ''}`));
    card.append(el('div', {class:'mini num'},
      kv(fInt(ult.pico), 'pico de audiência'), kv(fPct(m.showup), 'show-up'),
      kv(fInt(ult.vendas), 'vendas'), kv(fBRLc(ult.receita), 'receita líquida')));
    card.append(sparkline(todas.length ? todas : doFunil(f)));
    const vendas = soma(rz.map(r => n(r.vendas)));
    const receita = soma(rz.map(r => n(r.receita)));
    const naoTeve = todas.filter(r => r.status === 'nao-teve').length;
    card.append(el('div', {class:'periodo num', html:
      `${cap(nomePeriodo())}: <b>${rz.length}</b> ${rz.length===1?'webinário':'webinários'} · <b>${fmtInt.format(vendas||0)}</b> vendas${receita ? ' · <b>'+fBRLc(receita)+'</b>' : ''} · conversão média <b>${fPct(media(rz.map(r=>metricas(r).conversao)))}</b> · show-up médio <b>${fPct(media(rz.map(r=>metricas(r).showup)))}</b>${naoTeve ? ' · '+naoTeve+' sem live' : ''}`}));
    grid.append(card);
  }
  p.append(grid);
  function kv(v, l){ return el('div', {}, el('div', {class:'v'}, v), el('div', {class:'l'}, l)); }
}

function sparkline(regs){
  const W = 300, H = 44, pontos = regs.slice(-12);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class','spark'); svg.setAttribute('preserveAspectRatio','none');
  const max = Math.max(1, ...pontos.map(r => n(r.pico)||0));
  const passo = W / Math.max(pontos.length, 1), bw = Math.min(18, passo*0.6);
  pontos.forEach((r, i) => {
    const x = i*passo + passo/2;
    const t = el('title', {}, `${ddmm(r.data)} · ${r.status==='realizado' ? 'pico '+fInt(r.pico) : (r.status==='nao-teve' ? 'não teve' : 'pendente')}`);
    if (r.status === 'realizado' && n(r.pico) != null) {
      const h = Math.max(2, (n(r.pico)/max) * (H-4));
      const rect = document.createElementNS(svg.namespaceURI,'rect');
      rect.setAttribute('x', x-bw/2); rect.setAttribute('y', H-h); rect.setAttribute('width', bw); rect.setAttribute('height', h); rect.setAttribute('rx', 2);
      if (!pontos.slice(i+1).some(q => q.status==='realizado' && n(q.pico) != null)) rect.setAttribute('class','ult');
      rect.append(t); svg.append(rect);
    }
  });
  return svg;
}

function renderFunil(p, f){
  const F = FUNIS[f];
  const tudoF = doFunil(f);
  const rzTudo = realizados(tudoF);
  p.append(el('div', {class:'sec-cab'}, el('h2', {}, F.nome),
    el('div', {class:'dir'}, podeEscrever !== false ? el('button', {class:'btn primario', onclick:()=>abrirForm({funil:f})}, 'Registrar webinário') : null)));

  /* BLOCO 1 — último webinário realizado, comparado com a média dos 8 anteriores (independe do período) */
  const ult = rzTudo[rzTudo.length-1];
  const ants = rzTudo.slice(Math.max(0, rzTudo.length-9), -1);
  const b1 = el('div', {class:'bloco'});
  const fl = ult && ult.data >= corteAcompanhamento() ? faltas(ult) : [], av = ult ? avisos(ult) : [];
  b1.append(el('div', {class:'sec-cab'}, el('div', {}, el('h3', {}, 'Último webinário'), el('div', {class:'legenda num sub'}, ult ? `${cap(diaSemana(ult.data))}, ${ddmmaa(ult.data)}${ult.plataforma?' · '+ult.plataforma:''}${vipValido(ult)!=null?' · grupo VIP '+fInt(ult.vip)+(ult.vipGrupos>1?' ('+ult.vipGrupos+' grupos)':''):''} · comparado com a média dos ${ants.length} anteriores` : 'Nenhum webinário realizado ainda.')),
    ult ? el('div', {class:'dir'}, chipsFaltas(fl, av), podeEscrever !== false ? el('button', {class:'btn discreto pequeno', onclick:()=>abrirForm(ult)}, 'Editar') : null) : null));
  const kpis = el('div', {class:'kpis'});
  const defs = [
    ['Pico de audiência', r => n(r.pico), fInt, 'abs'],
    ['Show-up', r => metricas(r).showup, fPct, 'pct'],
    ['Retenção no pitch', r => metricas(r).retencao, fPct, 'pct'],
    ...(F.aplicacoes ? [['Aplicações', r => n(r.aplicacoes), fInt, 'abs'], ['Conversão em aplicações', r => metricas(r).aplic, fPct, 'pct']] : []),
    ['Vendas pagas', r => n(r.vendas), fInt, 'abs'],
    ...(F.aplicacoes ? [['Vendas fechadas (comercial)', r => n(r.vendasFechadas), fInt, 'abs'], ['Vendas de outras origens', r => n(r.vendasOutras), fInt, 'abs']] : []),
    ['Conversão', r => metricas(r).conversao, fPct, 'pct'],
    ...(F.aplicacoes ? [['Vendas ÷ aplicações', r => metricas(r).vendasAplic, fPct, 'pct']] : []),
    ['Receita líquida', r => n(r.receita), fBRL, 'brl'],
    ['Custo de mensagens', r => n(r.custoMsg), fBRL, 'brl'],
  ];
  for (const [nome, get, fmt, tipo] of defs) {
    const v = ult ? get(ult) : null;
    const md = media(ants.map(get));
    let comp = '';
    if (v != null && md != null) {
      const d = tipo === 'pct' ? (v - md) * 100 : v - md;
      const txt = tipo === 'pct' ? `${d>=0?'+':''}${d.toLocaleString('pt-BR',{maximumFractionDigits:1})} pts` : (tipo === 'brl' ? `${d>=0?'+':''}${fBRL(Math.round(d))}` : `${d>=0?'+':''}${fmtInt.format(Math.round(d))}`);
      const bom = nome === 'Custo de mensagens' ? d <= 0 : d >= 0;
      comp = `<span class="${bom?'mais':'menos'}">${txt}</span> vs média <b>${fmt(md)}</b>`;
    } else if (md != null) comp = `média anterior <b>${fmt(md)}</b>`;
    else if (v != null) comp = 'primeiro registro';
    else comp = 'sem dado';
    const txtV = v==null ? '—' : fmt(v);
    const suspeito = nome === 'Show-up' && ult && metricas(ult).showupBruto > 1;
    kpis.append(el('div', {class:'kpi'}, el('div', {class:'rotulo'}, nome), el('div', {class:'valor num'+(v==null?' vazio':'')+(txtV.length>9?' longo':'')+(suspeito?' suspeito':'')}, suspeito ? '> 100%' : txtV), el('div', {class:'comp num', html: suspeito ? 'pico maior que o grupo VIP' : comp})));
  }
  b1.append(kpis);
  p.append(b1);

  /* BLOCO 2 — análise do período */
  const todas = noPeriodo(tudoF);
  const rz = realizados(todas);
  const naoTeve = todas.filter(r => r.status === 'nao-teve').length;
  const b2 = el('div', {class:'bloco'});
  b2.append(el('div', {class:'sec-cab'}, el('div', {}, el('h3', {}, 'Análise do período'), el('div', {class:'legenda num sub'}, rz.length ? `${rz.length} ${rz.length===1?'webinário realizado':'webinários realizados'} em ${nomePeriodo()}${naoTeve ? ' · '+naoTeve+' sem live' : ''}` : `Nenhum webinário realizado em ${nomePeriodo()}.`)),
    el('div', {class:'dir'}, el('label', {for:'sel-periodo'}, 'Período'), seletorPeriodo())));
  const ms = rz.map(metricas);
  const aggDefs = [
    ['Pico médio', media(rz.map(r=>n(r.pico))), fInt, 'por webinário'],
    ['Show-up médio', media(ms.map(m=>m.showup)), fPct, 'pico ÷ grupo VIP'],
    ['Retenção média', media(ms.map(m=>m.retencao)), fPct, 'pitch ÷ pico'],
    ...(F.aplicacoes ? [['Aplicações', soma(rz.map(r=>n(r.aplicacoes))), fInt, 'total'], ['Conv. em aplicações', media(ms.map(m=>m.aplic)), fPct, 'aplicações ÷ pico']] : []),
    ['Vendas', soma(rz.map(r=>n(r.vendas))), fInt, 'total'],
    ['Conversão média', media(ms.map(m=>m.conversao)), fPct, 'vendas ÷ pico'],
    ...(F.aplicacoes ? [['Vendas ÷ aplicações', ratio(soma(rz.map(r=>n(r.vendas))), soma(rz.map(r=>n(r.aplicacoes)))), fPct, 'no período'], ['Outras origens', soma(rz.map(r=>n(r.vendasOutras))), fInt, 'vendas sem aplicação · '+fBRLc(soma(rz.map(r=>n(r.receitaOutras))))]] : []),
    ['Receita líquida', soma(rz.map(r=>n(r.receita))), fBRLc, 'total'],
    ['Custo de mensagens', soma(rz.map(r=>n(r.custoMsg))), fBRLc, 'total'],
  ];
  const agg = el('div', {class:'kpis'});
  for (const [nome, v, fmt, rot] of aggDefs) { const t = v==null?'—':fmt(v); agg.append(el('div', {class:'kpi'}, el('div', {class:'rotulo'}, nome), el('div', {class:'valor num'+(v==null?' vazio':'')+(t.length>9?' longo':'')}, t), el('div', {class:'comp num'}, rot))); }
  b2.append(agg);

  const g = el('div', {class:'graficos'});
  g.append(grafico('Pico de audiência', 'pessoas ao vivo', todas, r => n(r.pico), fInt, 'barras'));
  g.append(grafico('Vendas', 'por webinário', todas, r => n(r.vendas), fInt, 'barras'));
  g.append(grafico('Conversão', 'vendas ÷ pico', todas, r => metricas(r).conversao, fPct, 'linha', true));
  g.append(grafico('Show-up', 'pico ÷ grupo VIP', todas, r => metricas(r).showup, fPct, 'linha', true, r => metricas(r).showupBruto > 1));
  if (F.aplicacoes) g.append(grafico('Conversão em aplicações', 'aplicações ÷ pico', todas, r => metricas(r).aplic, fPct, 'linha', true));
  b2.append(g);

  /* tabela */
  const cols = ['Data','Status','Grupo VIP','Pico','Show-up','Pitch','Retenção', ...(F.aplicacoes?['Aplicações','Conv. aplic.']:[]), 'Vendas','Conversão','Receita','Msgs', ''];
  const numCols = new Set(['Grupo VIP','Pico','Show-up','Pitch','Retenção','Aplicações','Conv. aplic.','Vendas','Conversão','Receita','Msgs']);
  const thead = el('thead', {}, el('tr', {}, cols.map(c => el('th', {class: numCols.has(c)?'n':''}, c))));
  const tbody = el('tbody');
  const desc = [...todas].reverse();
  for (const r of desc) {
    const tr = el('tr', {class:'linha'});
    tr.append(el('td', {class:'data num'}, ddmm(r.data), el('span', {class:'dia'}, diaSemana(r.data)+' · '+r.data.slice(0,4))));
    const acoes = el('td', {class:'acao'});
    if (r.status === 'realizado') {
      const m = metricas(r), fl = r.data >= corteAcompanhamento() ? faltas(r) : [];
      tr.append(el('td', {}, el('span', {class:'selo ok'}, fl.length ? 'Parcial' : 'Realizado'), r.plataforma ? el('span', {class:'sub'}, r.plataforma) : null));
      const vip = vipValido(r);
      tr.append(td(fInt(vip), vip != null ? (r.vipFonte === 'sendflow-disparo' ? `${r.vipGrupos || 1} grupo${(r.vipGrupos||1)>1?'s':''} · disparo` : r.vipFonte === 'planilha' ? 'planilha' : r.vipFonte === 'manual' ? 'manual' : null) : (r.vipFonte === 'sendflow-grupo' ? 'grupo novo (inválido)' : null)));
      tr.append(td(fInt(r.pico), n(r.ytMedia) != null ? 'média '+fInt(r.ytMedia) : null));
      tr.append(m.showupBruto > 1 ? td(el('span', {class:'alerta-ico', title:'Pico maior que o grupo VIP'}, '> 100%')) : td(fPct(m.showup)));
      tr.append(td(fInt(r.pitch)), td(fPct(m.retencao)));
      if (F.aplicacoes) tr.append(td(fInt(r.aplicacoes)), td(fPct(m.aplic)));
      tr.append(td(fInt(r.vendas), n(r.vendasFechadas) != null ? `${fInt(r.vendasFechadas)} fechadas` : (n(r.vendasBrutas) != null && r.vendasBrutas !== r.vendas ? `de ${fInt(r.vendasBrutas)} pedidos` : null)));
      tr.append(td(fPct(m.conversao)));
      tr.append(td(fBRL(r.receita)));
      tr.append(td(fBRL(r.custoMsg), n(r.custoMsgUSD) != null ? 'US$ '+fInt(r.custoMsgUSD) : null));
      acoes.append(el('button', {class:'btn discreto pequeno', onclick:()=>{ abertos.has(r.id) ? abertos.delete(r.id) : abertos.add(r.id); renderPainel(); }}, abertos.has(r.id) ? 'Fechar' : 'Detalhes'));
    } else if (r.status === 'nao-teve') {
      tr.append(el('td', {}, el('span', {class:'selo nao'}, 'Não teve')));
      tr.append(el('td', {class:'texto', colspan: cols.length-3}, r.motivo ? 'Motivo: '+r.motivo : 'Motivo não informado'));
    } else {
      const passou = r.data <= hojeISO();
      tr.append(el('td', {}, el('span', {class:'selo '+(passou?'pend':'prev')}, passou ? 'Aguardando dados' : 'Agendado')));
      tr.append(el('td', {class:'texto', colspan: cols.length-3}, passou ? 'A live aconteceu e os números ainda estão chegando: '+faltas(r).map(x=>x[0]).join(', ')+'.' : 'Ainda vai acontecer.'));
    }
    if (podeEscrever !== false) acoes.append(el('button', {class:'btn discreto pequeno', onclick:()=>abrirForm(r)}, 'Editar'));
    tr.append(acoes);
    tbody.append(tr);
    if (r.status === 'realizado' && abertos.has(r.id)) tbody.append(linhaDetalhe(r, cols.length));
  }
  const tabela = el('table', {}, thead, tbody);
  if (rz.length) {
    const tf = el('tbody', {class:'tfoot'});
    const tr = el('tr');
    tr.append(el('td', {colspan:2}, 'Média do período', el('div', {class:'legenda'}, `${rz.length} ${rz.length===1?'webinário':'webinários'}`)));
    tr.append(td(fInt(media(rz.map(vipValido)))), td(fInt(media(rz.map(r=>n(r.pico))))), td(fPct(media(ms.map(m=>m.showup)))), td(fInt(media(rz.map(r=>n(r.pitch))))), td(fPct(media(ms.map(m=>m.retencao)))));
    if (F.aplicacoes) tr.append(td(fInt(soma(rz.map(r=>n(r.aplicacoes)))), 'total'), td(fPct(media(ms.map(m=>m.aplic)))));
    tr.append(td(fInt(soma(rz.map(r=>n(r.vendas)))), 'total'), td(fPct(media(ms.map(m=>m.conversao)))), td(fBRL(soma(rz.map(r=>n(r.receita)))), 'total'), td(fBRL(soma(rz.map(r=>n(r.custoMsg)))), 'total'));
    tr.append(el('td'));
    tf.append(tr); tabela.append(tf);
  }
  b2.append(el('div', {class:'tabela-wrap'}, el('div', {class:'scroll'}, tabela)));
  p.append(b2);
  function td(v, nota){ const c = el('td', {class:'n num'}, v === '—' ? el('span', {class:'fraco'}, '—') : v); if (nota) c.append(el('span', {class:'sub'}, nota)); return c; }
}

function linhaDetalhe(r, span){
  const m = metricas(r);
  const itens = [
    ['Grupo VIP', vipValido(r) != null ? `${fInt(r.vip)}${r.vipGrupos ? ' · '+r.vipGrupos+' grupo'+(r.vipGrupos>1?'s':'') : ''} · ${({'sendflow-disparo':'disparo SendFlow','sendflow-grupo':'grupo mais recente (inválido)','planilha':'planilha','manual':'manual'})[r.vipFonte] || (r.vipFonte||'origem não informada')}` : '—'],
    ['Entradas no grupo (semana)', fInt(r.vipEntradas)],
    ['No-show', fPct(m.noshow)],
    ['Média ao vivo', fInt(r.ytMedia)],
    ['Visualizações', fInt(r.ytViews)],
    ['Pedidos com cancelados', fInt(r.vendasBrutas)],
    ['Receita bruta', fBRL(r.receitaBruta)],
    ...(FUNIS[r.funil].aplicacoes ? [['Vendas fechadas (comercial)', fInt(r.vendasFechadas)], ['Vendas de outras origens', n(r.vendasOutras) != null ? `${fInt(r.vendasOutras)} · ${fBRL(r.receitaOutras)}` : '—'], ['Vendas do funil de entrada', fInt(r.vendasEntrada)], ['Vendas ÷ aplicações', fPct(m.vendasAplic)]] : []),
    ['Mensagens entregues', n(r.msgConviteEntregues) != null || n(r.msgAoVivoEntregues) != null ? `${fInt(r.msgConviteEntregues||0)} convites · ${fInt(r.msgAoVivoEntregues||0)} ao vivo` : '—'],
    ['Custo de mensagens', n(r.custoMsg) != null ? `${fBRL(r.custoMsg)}${n(r.custoMsgUSD)!=null?' · US$ '+r.custoMsgUSD.toLocaleString('pt-BR',{maximumFractionDigits:2}):''} · ${({'waba-manychat+tarifas':'WABA ManyChat × tarifas','clint+meta-insights':'Clint × Meta Insights'})[r.custoMsgFonte] || (r.custoMsgFonte||'')}` : '—'],
    ['Atualizado em', r.atualizadoEm ? r.atualizadoEm.slice(0,16).replace('T',' ')+' UTC' : '—'],
  ];
  const det = el('div', {class:'det'});
  for (const [l, v] of itens) det.append(el('div', {}, el('div', {class:'l'}, l), el('div', {class:'v num'}, v)));
  if (r.ytId) det.append(el('div', {}, el('div', {class:'l'}, 'YouTube'), el('a', {class:'link', href:ytUrl(r.ytId), target:'_blank', rel:'noopener noreferrer'}, 'youtu.be/'+r.ytId)));
  if (r.obs) det.append(el('div', {class:'obs'}, r.obs));
  return el('tr', {class:'detalhe'}, el('td', {colspan:span}, det));
}

/* ---------- gráfico genérico ---------- */
function grafico(titulo, sub, regs, get, fmt, tipo, pct, foraFn){
  const box = el('div', {class:'grafico'});
  box.append(el('div', {class:'cab'}, el('h3', {}, titulo), el('span', {class:'legenda'}, sub)));
  const pontos = regs.filter(r => r.status === 'realizado').map(r => ({ r, v: get(r), fora: foraFn ? !!foraFn(r) : false }));
  const comDado = pontos.filter(p => p.v != null || p.fora);
  if (!comDado.length) { box.append(el('div', {class:'vazio'}, 'Sem dados no período.')); return box; }
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  box.append(svg);
  const nFora = pontos.filter(p => p.fora).length;
  if (nFora) box.append(el('div', {class:'nota'}, `${nFora} ${nFora===1?'webinário':'webinários'} com pico maior que o grupo VIP (marcados em amarelo, sem valor).`));
  const desenhar = () => {
    const W = Math.max(240, box.clientWidth - 36), H = 170;
    const padL = 44, padR = 12, padT = 16, padB = 26;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = '';
    const ns = svg.namespaceURI, mk = (t, a) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
    const vals = comDado.map(p => p.v).filter(v => v != null);
    let max = vals.length ? Math.max(...vals) : 1;
    if (pct) max = Math.min(1, Math.max(0.1, Math.ceil(max*10)/10)); else max = nice(max);
    const iw = W - padL - padR, ih = H - padT - padB;
    const serie = comDado;
    const passo = iw / Math.max(serie.length, 1);
    const x = i => padL + i*passo + passo/2;
    const y = v => padT + ih - (v/max)*ih;
    const grade = mk('g', {class:'grade'});
    for (const t of [0, max/2, max]) {
      grade.append(mk('line', {x1:padL, x2:W-padR, y1:y(t), y2:y(t)}));
      const tx = mk('text', {x:padL-6, y:y(t)+4, 'text-anchor':'end'}); tx.textContent = pct ? fmtPct0.format(t) : fmtInt.format(t); grade.append(tx);
    }
    svg.append(grade);
    svg.append(mk('line', {class:'eixo', x1:padL, x2:W-padR, y1:y(0), y2:y(0)}));
    const cada = Math.ceil(serie.length / Math.max(1, Math.floor(iw/48)));
    serie.forEach((p, i) => { if ((serie.length-1-i) % cada === 0) { const tx = mk('text', {x:x(i), y:H-8, 'text-anchor':'middle'}); tx.textContent = ddmm(p.r.data); svg.append(tx); } });
    const ultIdx = serie.map(p=>p.v!=null).lastIndexOf(true);
    if (tipo === 'barras') {
      const bw = Math.min(28, passo*0.62);
      serie.forEach((p, i) => {
        if (p.v == null) return;
        const h = Math.max(0, y(0) - y(p.v)), rr = Math.min(4, h/2);
        const bx = x(i)-bw/2, top = y(p.v), base = y(0);
        svg.append(mk('path', {class:'barra', d:`M${bx},${base} V${top+rr} Q${bx},${top} ${bx+rr},${top} H${bx+bw-rr} Q${bx+bw},${top} ${bx+bw},${top+rr} V${base} Z`}));
        if (i === ultIdx) { const tx = mk('text', {class:'rotulo-direto', x:x(i), y:top-5, 'text-anchor':'middle'}); tx.textContent = fmt(p.v); svg.append(tx); }
        svg.append(hit(i, p));
      });
    } else {
      let d = '', area = '', aberto = false;
      serie.forEach((p, i) => {
        if (p.v == null) { if (aberto) { area += ` V${y(0)} Z`; aberto = false; } return; }
        if (!aberto) { d += ` M${x(i)},${y(p.v)}`; area += ` M${x(i)},${y(0)} L${x(i)},${y(p.v)}`; aberto = true; }
        else { d += ` L${x(i)},${y(p.v)}`; area += ` L${x(i)},${y(p.v)}`; }
      });
      if (aberto) area += ` V${y(0)} Z`;
      svg.append(mk('path', {class:'area', d:area}));
      svg.append(mk('path', {class:'linha-serie', d}));
      serie.forEach((p, i) => {
        if (p.v == null) { if (p.fora) { svg.append(mk('circle', {class:'ponto fora', cx:x(i), cy:y(max), r:4})); svg.append(hit(i, p)); } return; }
        svg.append(mk('circle', {class:'ponto', cx:x(i), cy:y(p.v), r:i===ultIdx?5:3.5}));
        if (i === ultIdx) { const tx = mk('text', {class:'rotulo-direto', x:x(i), y:y(p.v)-10, 'text-anchor':'middle'}); tx.textContent = fmt(p.v); svg.append(tx); }
        svg.append(hit(i, p));
      });
    }
    function hit(i, p){
      const h = mk('rect', {class:'hit', x:x(i)-passo/2, y:padT, width:passo, height:ih+padB});
      const m = metricas(p.r);
      const l = [`<b>${diaSemana(p.r.data)} ${ddmmaa(p.r.data)}</b>${p.r.plataforma?' · '+p.r.plataforma:''}`, `${titulo}: <b>${p.fora ? 'pico maior que o grupo VIP' : (p.v==null?'—':fmt(p.v))}</b>`, `Pico ${fInt(p.r.pico)} · VIP ${fInt(vipValido(p.r))} · vendas ${fInt(p.r.vendas)} (${fPct(m.conversao)})`];
      h.addEventListener('mouseenter', e => mostrarDica(e, l.join('<br>')));
      h.addEventListener('mousemove', e => moverDica(e));
      h.addEventListener('mouseleave', esconderDica);
      return h;
    }
  };
  requestAnimationFrame(desenhar);
  redesenhos.push(desenhar);
  return box;
  function nice(v){ if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const f = v/p; const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10; return m*p; }
}
let redesenhos = [];
let resizeT; const aoRedimensionar = () => { clearTimeout(resizeT); resizeT = setTimeout(() => redesenhos.forEach(d => d()), 120); }; window.addEventListener('resize', aoRedimensionar);
const dica = $('#dica');
function mostrarDica(e, html){ dica.innerHTML = html; dica.hidden = false; moverDica(e); }
function moverDica(e){ const w = dica.offsetWidth, h = dica.offsetHeight; let x = e.clientX + 14, y = e.clientY + 14; if (x + w > window.innerWidth - 8) x = e.clientX - w - 14; if (y + h > window.innerHeight - 8) y = e.clientY - h - 14; dica.style.left = x+'px'; dica.style.top = y+'px'; }
function esconderDica(){ dica.hidden = true; }

/* ---------- formulário ---------- */
const dlg = $('#form'), formEl = $('#form-el');
const campos = { funil:$('#f-funil'), data:$('#f-data'), plataforma:$('#f-plataforma'), vip:$('#f-vip'), pico:$('#f-pico'), pitch:$('#f-pitch'), aplicacoes:$('#f-aplicacoes'), vendas:$('#f-vendas'), obs:$('#f-obs'), motivo:$('#f-motivo'), ytMedia:$('#f-ytmedia'), ytViews:$('#f-ytviews'), receita:$('#f-receita'), receitaBruta:$('#f-receitabruta'), custoMsg:$('#f-customsg'), vendasBrutas:$('#f-vendasbrutas'), ytId:$('#f-ytid'), vendasEntrada:$('#f-vendasentrada'), vendasFechadas:$('#f-vendasfechadas'), vendasOutras:$('#f-vendasoutras'), receitaOutras:$('#f-receitaoutras') };
const NUMERICOS = ['vip','pico','pitch','aplicacoes','vendas','ytMedia','ytViews','vendasBrutas','vendasEntrada','vendasFechadas','vendasOutras'];
const DECIMAIS = ['receita','receitaBruta','custoMsg','receitaOutras'];
let original = null;   // documento como estava antes de editar: campos que o formulário não mostra são preservados
function statusSel(){ return formEl.querySelector('input[name=status]:checked').value; }
function abrirForm(r){
  editandoId = r.id || null;
  original = editandoId ? linhas.find(x => x.id === editandoId) || null : null;
  $('#form-titulo').textContent = editandoId ? 'Editar webinário' : 'Registrar webinário';
  campos.funil.value = r.funil || (FUNIS[aba] ? aba : 'sellerup');
  campos.data.value = r.data || proximaData(campos.funil.value);
  /* Live que já passou e ainda está como agendada: abre direto em
     "Realizado", com os campos à mostra, porque é para preencher. */
  const statusInicial = r.status === 'pendente' && r.data && r.data <= hojeISO() ? 'realizado' : (r.status || 'realizado');
  formEl.querySelector(`input[name=status][value="${statusInicial}"]`).checked = true;
  campos.plataforma.value = r.plataforma || '';
  for (const k of [...NUMERICOS, ...DECIMAIS]) campos[k].value = r[k] == null ? '' : r[k];
  campos.ytId.value = ytUrl(r.ytId);
  campos.obs.value = r.obs || ''; campos.motivo.value = r.motivo || '';
  $('#zona-excluir').hidden = !editandoId; $('#confirmar-excluir').hidden = true; $('#btn-excluir').hidden = false;
  $('#f-erro').hidden = true;
  atualizarForm();
  dlg.showModal();
  setTimeout(() => (editandoId ? campos.pico : campos.data).focus(), 50);
}
function proximaData(f){
  const hoje = new Date(), ini = inicioSemana(hoje);
  let d = addDias(ini, (FUNIS[f].dow+6)%7);
  if (doFunil(f).some(x => x.data === isoData(d))) d = addDias(d, 7);
  return isoData(d);
}
function atualizarForm(){
  const st = statusSel();
  $('#bloco-realizado').hidden = st !== 'realizado';
  $('#bloco-nao').hidden = st !== 'nao-teve';
  $('#bloco-pend').hidden = st !== 'pendente';
  $('#grupo-aplicacoes').style.display = FUNIS[campos.funil.value].aplicacoes ? '' : 'none';
  $('#grupo-entrada').style.display = FUNIS[campos.funil.value].aplicacoes ? '' : 'none';
  $('#grupo-fechadas').style.display = FUNIS[campos.funil.value].aplicacoes ? '' : 'none';
  $('#grupo-outras').style.display = FUNIS[campos.funil.value].aplicacoes ? '' : 'none';
  $('#grupo-outras-rec').style.display = FUNIS[campos.funil.value].aplicacoes ? '' : 'none';
  const r = lerForm();
  const m = metricas(r);
  const pv = $('#previa'); pv.innerHTML = '';
  const itens = [['Show-up', m.showup], ['Retenção', m.retencao], ['Conversão', m.conversao]];
  if (FUNIS[r.funil].aplicacoes) itens.push(['Conv. aplicações', m.aplic]);
  for (const [l, v] of itens) pv.append(el('div', {}, el('div', {class:'l'}, l), el('div', {class:'v num'}, fPct(v))));
  const al = $('#f-alerta');
  if (m.showupBruto != null && m.showupBruto > 1) { al.textContent = 'O pico é maior que o grupo VIP, então o show-up não será calculado. Confira os números ou deixe o grupo VIP em branco se a live teve público de outras listas.'; al.hidden = false; }
  else if (m.retencao != null && m.retencao > 1) { al.textContent = 'Presentes no pitch maior que o pico de audiência. Confira os dois números.'; al.hidden = false; }
  else al.hidden = true;
}
function lerForm(){
  const st = statusSel();
  const r = { funil: campos.funil.value, data: campos.data.value, status: st, vipFonte: original ? original.vipFonte : null };
  if (st === 'realizado') {
    r.plataforma = campos.plataforma.value;
    for (const k of NUMERICOS) r[k] = n(campos[k].value);
    for (const k of DECIMAIS) r[k] = n(campos[k].value);
    const mm = (campos.ytId.value || '').match(/(?:v=|youtu\.be\/|live\/|shorts\/)?([A-Za-z0-9_-]{11})(?:[?&#].*)?$/);
    r.ytId = mm ? mm[1] : '';
    if (!FUNIS[r.funil].aplicacoes) { r.aplicacoes = null; r.vendasEntrada = null; r.vendasFechadas = null; r.vendasOutras = null; r.receitaOutras = null; }
    r.obs = campos.obs.value.trim();
    r.motivo = '';
    if (r.vip != null && (!original || n(original.vip) !== r.vip)) { r.vipFonte = 'manual'; r.vipGrupos = null; }
    if (r.vip == null) { r.vipFonte = null; r.vipGrupos = null; }
  } else if (st === 'nao-teve') { r.motivo = campos.motivo.value.trim(); }
  return r;
}
formEl.addEventListener('input', atualizarForm);
formEl.addEventListener('change', atualizarForm);
$('#form-fechar').addEventListener('click', () => dlg.close());
$('#btn-cancelar').addEventListener('click', () => dlg.close());
$('#btn-excluir').addEventListener('click', () => { $('#btn-excluir').hidden = true; $('#confirmar-excluir').hidden = false; });
$('#btn-excluir-nao').addEventListener('click', () => { $('#btn-excluir').hidden = false; $('#confirmar-excluir').hidden = true; });
$('#btn-excluir-sim').addEventListener('click', async () => {
  if (!db || !editandoId) return;
  try { await db.doc('webinarios/'+editandoId).delete(); dlg.close(); toast('Registro excluído.'); }
  catch(e) { mostrarErro(e); }
});
formEl.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const r = lerForm();
  const erro = $('#f-erro');
  if (!r.data) { erro.textContent = 'Informe a data do webinário.'; erro.hidden = false; campos.data.focus(); return; }
  for (const k of NUMERICOS) if (r[k] != null && (r[k] < 0 || !Number.isInteger(r[k]))) { erro.textContent = 'Use números inteiros, sem casas decimais (exceto receita e custo de mensagens).'; erro.hidden = false; return; }
  const id = r.funil+'_'+r.data;
  if (id !== editandoId && linhas.some(x => x.id === id)) { erro.textContent = `Já existe um registro de ${FUNIS[r.funil].nome} em ${ddmm(r.data)}. Edite aquele registro em vez de criar outro.`; erro.hidden = false; return; }
  if (!db) { erro.textContent = 'Sem conexão com o banco. Recarregue a página.'; erro.hidden = false; return; }
  const btn = $('#btn-salvar'); btn.disabled = true;
  try {
    /* preserva o que o formulário não mostra (custos em US$, entregas, fontes, entradas no grupo...) */
    const base = original ? { ...original } : {};
    delete base.id;
    const doc = { ...base, ...r, atualizadoEm: new Date().toISOString() };
    if (r.status !== 'realizado') { for (const k of ['plataforma','vip','vipGrupos','vipFonte','pico','pitch','aplicacoes','vendas','vendasBrutas','vendasEntrada','vendasFechadas','vendasOutras','receitaOutras','ytMedia','ytViews','receita','receitaBruta','custoMsg','ytId','obs']) if (!(k in r)) doc[k] = base[k] ?? null; }
    for (const k of Object.keys(doc)) if (doc[k] === undefined) delete doc[k];
    await db.doc('webinarios/'+id).set(doc);
    if (editandoId && editandoId !== id) await db.doc('webinarios/'+editandoId).delete();
    dlg.close();
    toast(editandoId ? 'Registro atualizado.' : `${FUNIS[r.funil].nome} de ${ddmm(r.data)} registrado.`);
    if (aba !== 'geral' && aba !== r.funil) irAba(r.funil);
  } catch(e) { mostrarErro(e); }
  finally { btn.disabled = false; }
});
function mostrarErro(e){
  const erro = $('#f-erro');
  const code = e && e.code;
  if (code === 'invalid_argument' || code === 'not_granted') { erro.textContent = 'Não foi possível salvar: sua conta só tem permissão de leitura neste painel.'; podeEscrever = false; renderTudo(); }
  else if (code === 'quota_exceeded') erro.textContent = 'Não foi possível salvar: o banco do painel está cheio.';
  else erro.textContent = 'Não foi possível salvar agora. Tente de novo em alguns segundos.';
  erro.hidden = false;
}

/* ---------- CSV ---------- */
$('#btn-csv').addEventListener('click', async () => {
  if (!downloads) return;
  const cab = ['Funil','Data','Dia','Status','Plataforma','Presentes no grupo VIP','Grupos VIP','Fonte do VIP','Entradas no grupo VIP','Pico de audiência','Média ao vivo','Show-up','No-show','Presentes no pitch','Retenção','Aplicações','Conversão em aplicações','Vendas pagas','Vendas fechadas (comercial)','Vendas de outras origens','Receita de outras origens','Vendas de alunos do funil de entrada','Pedidos (com cancelados)','Receita líquida','Receita bruta','Custo de mensagens (R$)','Custo de mensagens (US$)','Mensagens entregues (convites)','Mensagens entregues (ao vivo)','Conversão','Visualizações YouTube','Link YouTube','Observações','Motivo'];
  const pct = v => v == null ? '' : (v*100).toFixed(2).replace('.',',')+'%';
  const dec = v => v == null ? '' : String(v).replace('.',',');
  const q = s => '"'+String(s==null?'':s).replace(/"/g,'""')+'"';
  const rows = [...linhas].sort((a,b) => a.funil===b.funil ? (a.data<b.data?-1:1) : ORDEM.indexOf(a.funil)-ORDEM.indexOf(b.funil)).map(r => {
    const m = metricas(r);
    return [FUNIS[r.funil].nome, ddmmaa(r.data), diaSemana(r.data), r.status==='realizado'?'Realizado':r.status==='nao-teve'?'Não teve':'Pendente', r.plataforma||'', r.vip??'', r.vipGrupos??'', r.vipFonte||'', r.vipEntradas??'', r.pico??'', r.ytMedia??'', pct(m.showup), pct(m.noshow), r.pitch??'', pct(m.retencao), r.aplicacoes??'', pct(m.aplic), r.vendas??'', r.vendasFechadas??'', r.vendasOutras??'', dec(r.receitaOutras), r.vendasEntrada??'', r.vendasBrutas??'', dec(r.receita), dec(r.receitaBruta), dec(r.custoMsg), dec(r.custoMsgUSD), r.msgConviteEntregues??'', r.msgAoVivoEntregues??'', pct(m.conversao), r.ytViews??'', ytUrl(r.ytId), r.obs||'', r.motivo||''].map(q).join(';');
  });
  const csv = '﻿'+cab.map(q).join(';')+'\n'+rows.join('\n');
  try { await downloads.save({ filename:'webinarios-canali-'+hojeISO()+'.csv', data: csv }); toast('Planilha salva.'); }
  catch(e) { if (e && e.code !== 'declined') toast('Não foi possível baixar a planilha agora.'); }
});

/* ---------- render geral ---------- */
function renderTudo(){
  redesenhos = []; renderCabecalho(); renderSemana(); renderPendencias(); renderAbas(); renderPainel();
  $('#sec-pend').hidden = !db || !linhas.length;
  const av = $('#aviso-modo'); av.hidden = podeEscrever !== false;
  if (podeEscrever === false) av.innerHTML = '<span class="t">Modo leitura</span><span>Você pode acompanhar os números, mas sua conta não tem permissão para registrar ou editar webinários neste painel.</span>';
}
renderTudo();


/* ---------- conexão com o Hub ----------
   Leitura e gravação passam pelas server actions (service_role depois de
   conferir o colaborador). Depois de gravar, a lista local é atualizada na
   hora; a cada minuto ela é relida para trazer o que as rotinas gravaram. */
function aplicarLinhas(novas){
  linhas = novas.filter(r => FUNIS[r.funil] && r.data);
  let maxAt = null; for (const r of linhas) if (r.atualizadoEm && (!maxAt || r.atualizadoEm > maxAt)) maxAt = r.atualizadoEm;
  if (maxAt) { const d = new Date(maxAt); ultimaAtualizacao = String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
  renderTudo();
}
db = {
  doc(caminho){
    const id = caminho.replace(/^webinarios\//, '');
    return {
      async set(doc){
        const r = await api.salvar(id, doc);
        if (!r || !r.ok) throw { code: r && r.code || 'erro' };
        aplicarLinhas([...linhas.filter(x => x.id !== id), { id, ...doc }]);
      },
      async delete(){
        const r = await api.excluir(id);
        if (!r || !r.ok) throw { code: r && r.code || 'erro' };
        aplicarLinhas(linhas.filter(x => x.id !== id));
      },
    };
  },
};
downloads = {
  async save({ filename, data }){
    const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
dbTentado = true;
podeEscrever = api.podeEscrever;
const primeiro = (api.nome || '').trim().split(/\s+/)[0];
$('#saudacao').textContent = primeiro ? `Olá, ${primeiro}!` : 'Olá!';
$('#btn-csv').hidden = false;
aplicarLinhas(api.linhas);
let relendo = false;
const reler = async () => {
  if (relendo || document.hidden || dlg.open) return;
  relendo = true;
  try { const novas = await api.listar(); if (Array.isArray(novas)) aplicarLinhas(novas); } catch (e) {} finally { relendo = false; }
};
const timer = setInterval(reler, 60000);
document.addEventListener('visibilitychange', reler);
return () => { clearInterval(timer); document.removeEventListener('visibilitychange', reler); window.removeEventListener('resize', aoRedimensionar); };
}
