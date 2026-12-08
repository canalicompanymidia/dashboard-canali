"use strict";
// Painel de automações — nenhum segredo aqui: a chave abaixo é a publicável (pública por definição).
// Toda autorização acontece no servidor (função ig-admin). Todo texto é renderizado com textContent.
(() => {
  const SUPABASE_URL = "https://yzpskszhuxeosfeaemrv.supabase.co";
  const SUPABASE_KEY = "sb_publishable_qTcWj_Y5SgDwrzxNo3mDXw_W8Gqz3lL";
  const API = SUPABASE_URL + "/functions/v1/ig-admin";
  const IDLE_MS = 30 * 60 * 1000;

  // ---------- autenticação (API REST do Supabase Auth, sem bibliotecas externas) ----------
  const AUTH = SUPABASE_URL + "/auth/v1";
  const SKEY = "cp_sess";
  let sess = null; // { access_token, refresh_token, expires_at }
  try { sess = JSON.parse(sessionStorage.getItem(SKEY) || "null"); } catch { sess = null; }
  const saveSess = (s) => { sess = s; try { s ? sessionStorage.setItem(SKEY, JSON.stringify(s)) : sessionStorage.removeItem(SKEY); } catch { /* ignore */ } };
  function claims(tok) {
    try {
      const p = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(decodeURIComponent(escape(atob(p.padEnd(Math.ceil(p.length / 4) * 4, "=")))));
    } catch { return {}; }
  }
  async function authFetch(path, { method = "POST", body, token } = {}) {
    const headers = { "apikey": SUPABASE_KEY, "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(AUTH + path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    let data = null; try { data = await res.json(); } catch { /* vazio */ }
    return { ok: res.ok, status: res.status, data };
  }
  const fromTokenResponse = (d) => d && d.access_token ? { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 3600) } : null;
  async function getToken() {
    if (!sess) return null;
    if (sess.expires_at - 60 > Date.now() / 1000) return sess.access_token;
    const r = await authFetch("/token?grant_type=refresh_token", { body: { refresh_token: sess.refresh_token } });
    const n = r.ok ? fromTokenResponse(r.data) : null;
    saveSess(n);
    return n ? n.access_token : null;
  }
  const sb = {
    async signIn(email, password) {
      const r = await authFetch("/token?grant_type=password", { body: { email, password } });
      const n = r.ok ? fromTokenResponse(r.data) : null;
      saveSess(n);
      return !!n;
    },
    async aal() { const t = await getToken(); return t ? claims(t).aal : null; },
    async factors() {
      const t = await getToken(); if (!t) return null;
      const r = await authFetch("/user", { method: "GET", token: t });
      return r.ok ? (r.data?.factors || []) : null;
    },
    async unenroll(id) { const t = await getToken(); if (t) await authFetch("/factors/" + encodeURIComponent(id), { method: "DELETE", token: t }); },
    async enroll() {
      const t = await getToken(); if (!t) return null;
      const r = await authFetch("/factors", { body: { factor_type: "totp", friendly_name: "Painel Automacoes " + Date.now() }, token: t });
      return r.ok ? r.data : null;
    },
    async verify(factorId, code) {
      const t = await getToken(); if (!t) return false;
      const fid = encodeURIComponent(factorId);
      const c = await authFetch("/factors/" + fid + "/challenge", { body: {}, token: t });
      if (!c.ok || !c.data?.id) return false;
      const v = await authFetch("/factors/" + fid + "/verify", { body: { challenge_id: c.data.id, code }, token: t });
      const n = v.ok ? fromTokenResponse(v.data) : null;
      if (n) saveSess(n);
      return !!n;
    },
    async signOut() {
      const t = sess?.access_token;
      saveSess(null);
      if (t) { try { await authFetch("/logout?scope=local", { token: t }); } catch { /* ignore */ } }
    },
  };

  // ---------- helpers DOM (sem innerHTML) ----------
  const $ = (id) => document.getElementById(id);
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = String(v);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked" || k === "selected" || k === "disabled" || k === "hidden") el[k] = !!v;
      else el.setAttribute(k, String(v));
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); };
  const show = (id) => {
    for (const v of ["v-login", "v-mfa", "v-main", "v-editor", "v-senha"]) $(v).hidden = v !== id;
    $("acesso-logo").hidden = !(id === "v-login" || id === "v-mfa");
  };

  // ---------- tema (preferência só deste navegador) ----------
  function aplicarTema(t) {
    const tema = t === "claro" ? "claro" : "escuro";
    document.documentElement.setAttribute("data-theme", tema);
    $("btn-tema").textContent = tema === "claro" ? "Tema escuro" : "Tema claro";
    try { localStorage.setItem("cc-tema", tema); } catch { /* ignore */ }
  }
  let temaSalvo = null;
  try { temaSalvo = localStorage.getItem("cc-tema"); } catch { /* ignore */ }
  aplicarTema(temaSalvo);
  $("btn-tema").addEventListener("click", () => aplicarTema(document.documentElement.getAttribute("data-theme") === "claro" ? "escuro" : "claro"));

  // ---------- saudação ----------
  const primeiroNome = (nome) => {
    const n = String(nome || "").trim().split(/\s+/)[0] || "";
    return n ? n.charAt(0).toLocaleUpperCase("pt-BR") + n.slice(1).toLocaleLowerCase("pt-BR") : "";
  };
  const msg = (id, text, kind = "err") => { const el = $(id); el.textContent = text || ""; el.className = "msg " + (text ? kind : ""); };
  const fmt = (iso) => {
    if (!iso) return "";
    try { return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Bahia", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)); }
    catch { return ""; }
  };
  const safeHttps = (u, hosts) => {
    try { const x = new URL(u); return x.protocol === "https:" && (!hosts || hosts.some((re) => re.test(x.hostname))) ? x.href : null; }
    catch { return null; }
  };
  const IMG_HOSTS = [/(^|\.)cdninstagram\.com$/, /(^|\.)fbcdn\.net$/];
  const IG_HOSTS = [/^www\.instagram\.com$/];

  // ---------- API ----------
  async function api(body) {
    const token = await getToken();
    if (!token) { await sair(); throw new Error("Sessão expirada. Entre novamente."); }
    let res;
    try {
      res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token, "apikey": SUPABASE_KEY },
        body: JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
    } catch { throw new Error("Sem conexão. Tente de novo."); }
    let out = {};
    try { out = await res.json(); } catch { /* resposta não-JSON */ }
    if (res.status === 401) { await sair(); throw new Error("Sessão expirada. Entre novamente."); }
    if (!res.ok) {
      const e = new Error(typeof out.error === "string" ? out.error : "Não foi possível concluir.");
      e.issues = Array.isArray(out.issues) ? out.issues : null;
      e.status = res.status;
      throw e;
    }
    return out;
  }

  // ---------- inatividade ----------
  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(async () => { await sair(); msg("login-msg", "Sessão encerrada por inatividade.", "err"); }, IDLE_MS);
  }
  ["click", "keydown", "mousemove", "touchstart"].forEach((ev) => document.addEventListener(ev, () => { if (!$("v-login").hidden) return; resetIdle(); }, { passive: true }));

  async function sair() {
    clearTimeout(idleTimer);
    try { await sb.signOut(); } catch { /* ignore */ }
    try { sessionStorage.clear(); } catch { /* ignore */ }
    $("who").textContent = "";
    $("ola").textContent = "Olá!"; $("ola-apoio").textContent = "";
    $("btn-sair").hidden = true;
    $("btn-senha").hidden = true;
    show("v-login");
  }
  $("btn-sair").addEventListener("click", sair);

  // ---------- trocar senha (exige sessão com 2 etapas) ----------
  $("btn-senha").addEventListener("click", () => { msg("senha-msg", ""); $("s-nova").value = ""; $("s-rep").value = ""; show("v-senha"); });
  $("s-cancelar").addEventListener("click", () => show("v-main"));
  $("f-senha").addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("s-nova").value, b = $("s-rep").value;
    if (a.length < 10 || !/[a-z]/.test(a) || !/[A-Z]/.test(a) || !/\d/.test(a) || !/[^A-Za-z0-9]/.test(a)) return msg("senha-msg", "Use pelo menos 10 caracteres, com maiúscula, minúscula, número e símbolo.");
    if (a !== b) return msg("senha-msg", "As senhas não conferem.");
    const t = await getToken(); if (!t) return sair();
    const r = await authFetch("/user", { method: "PUT", body: { password: a }, token: t });
    $("s-nova").value = ""; $("s-rep").value = "";
    if (!r.ok) return msg("senha-msg", "Não foi possível trocar a senha. Talvez ela seja fraca ou já tenha vazado; tente outra.");
    msg("senha-msg", "Senha alterada. Ela vale também para o Hub.", "ok");
  });

  // ---------- login + MFA ----------
  let mfaState = null; // { factorId, enrolling }
  $("f-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    msg("login-msg", "");
    const email = $("l-email").value.trim().toLowerCase();
    const password = $("l-senha").value;
    if (!email || !password) return msg("login-msg", "Preencha e-mail e senha.");
    const btn = e.submitter; if (btn) btn.disabled = true;
    try {
      const ok = await sb.signIn(email, password);
      $("l-senha").value = "";
      if (!ok) return msg("login-msg", "E-mail ou senha incorretos, ou muitas tentativas. Aguarde e tente de novo.");
      await etapaMfa();
    } finally { if (btn) btn.disabled = false; }
  });

  async function precheck() {
    const t = await getToken(); if (!t) return false;
    try {
      const res = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + t, "apikey": SUPABASE_KEY }, body: JSON.stringify({ action: "precheck" }), credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
      if (!res.ok) return false;
      const d = await res.json();
      return d && d.autorizado === true;
    } catch { return false; }
  }

  // O Supabase devolve o QR como SVG puro (ou data URI sem codificação): converte em data URI válido.
  // SVG carregado via <img> não executa scripts.
  function qrSrc(qr) {
    const q = String(qr || "").trim();
    if (!q) return null;
    if (/^data:image\/svg\+xml/i.test(q)) {
      const i = q.indexOf(",");
      if (/;base64/i.test(q.slice(0, i))) return q;
      return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(q.slice(i + 1));
    }
    if (/^(<\?xml|<svg)/i.test(q)) return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(q);
    return null;
  }

  async function etapaMfa() {
    // Só configura/pede o autenticador para quem está na lista do painel (não altera contas de outros usuários do Hub)
    if (!(await precheck())) { await sair(); return msg("login-msg", "Este e-mail não tem acesso ao painel de automações."); }
    if ((await sb.aal()) === "aal2") return entrar();
    const fl = await sb.factors();
    if (!fl) { await sair(); return msg("login-msg", "Sessão expirada. Entre novamente."); }
    const verified = fl.find((f) => f.factor_type === "totp" && f.status === "verified");
    $("mfa-code").value = "";
    msg("mfa-msg", "");
    if (verified) {
      mfaState = { factorId: verified.id, enrolling: false };
      $("mfa-enroll").hidden = true;
    } else {
      for (const f of fl) if (f.status !== "verified") await sb.unenroll(f.id);
      const data = await sb.enroll();
      if (!data?.id) return msg("login-msg", "Não foi possível configurar o autenticador.");
      mfaState = { factorId: data.id, enrolling: true };
      const src = qrSrc(data.totp?.qr_code);
      if (src) $("mfa-qr").src = src; else $("mfa-qr").removeAttribute("src");
      $("mfa-secret").textContent = String(data.totp?.secret || "");
      $("mfa-enroll").hidden = false;
    }
    show("v-mfa");
    $("mfa-code").focus();
  }

  $("f-mfa").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("mfa-code").value.trim();
    if (!/^\d{6}$/.test(code)) return msg("mfa-msg", "Digite os 6 números do app.");
    const btn = e.submitter; if (btn) btn.disabled = true;
    try {
      const ok = await sb.verify(mfaState.factorId, code);
      if (!ok) return msg("mfa-msg", "Código inválido ou expirado. Tente o próximo código.");
      $("mfa-qr").removeAttribute("src"); $("mfa-secret").textContent = "";
      await entrar();
    } finally { if (btn) btn.disabled = false; }
  });

  async function entrar() {
    try {
      const me = await api({ action: "me" });
      const pn = primeiroNome(me.nome);
      $("who").textContent = pn;
      $("ola").textContent = pn ? `Olá, ${pn}!` : "Olá!";
      $("btn-sair").hidden = false;
      $("btn-senha").hidden = false;
      resetIdle();
      show("v-main");
      await Promise.all([carregarStatus(), carregarRegras()]);
    } catch (err) {
      await sair();
      msg("login-msg", err.message || "Acesso não autorizado.");
    }
  }

  // ---------- abas ----------
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
    for (const p of ["regras", "leads", "assistente", "registro"]) $("t-" + p).hidden = p !== t.dataset.tab;
    if (t.dataset.tab === "assistente") carregarAssistente();
    if (t.dataset.tab === "leads") carregarLeads(0);
    if (t.dataset.tab === "registro") carregarAudit();
  }));

  // ---------- status ----------
  async function carregarStatus() {
    const box = $("status"); clear(box);
    try {
      const s = await api({ action: "status" });
      const dias = s.token_expira_em ? Math.floor((new Date(s.token_expira_em) - Date.now()) / 86400000) : null;
      box.append(
        h("span", {}, "Conta: ", h("b", { text: s.conta ? "@" + s.conta : "—" })),
        h("span", {}, "Conexão: ", h("b", { text: s.conectado ? "ativa" : "desconectada", class: s.conectado ? "" : "warn" })),
        h("span", { class: dias != null && dias < 10 ? "warn" : "" }, "Token renova sozinho · válido por ", String(dias ?? "?"), " dias"),
        h("span", {}, "Última leitura: ", fmt(s.ultima_leitura) || "—"),
        h("span", {}, "Avisos da Meta (24h): ", String(s.avisos_meta_24h)),
      );
    } catch (e) { box.append(h("span", { class: "warn", text: e.message })); }
  }

  // ---------- regras ----------
  // Lista em linhas: interruptor, nome + gatilho, leads e ações. Busca e filtro no topo.
  let regrasCache = [];
  let filtroRegras = { texto: "", estado: "todas" };
  const num = (x) => new Intl.NumberFormat("pt-BR").format(x);

  async function carregarRegras() {
    const box = $("lista-regras"); clear(box);
    try {
      const { rules } = await api({ action: "list_rules" });
      regrasCache = rules;
      const ativas = rules.filter((r) => r.ativo).length;
      const leads = rules.reduce((t, r) => t + (Number(r.leads) || 0), 0);
      $("ola-apoio").textContent = `${ativas === 1 ? "1 automação ativa" : num(ativas) + " automações ativas"} e ${leads === 1 ? "1 lead" : num(leads) + " leads"} no total.`;
      desenharRegras();
    } catch (e) { box.append(h("p", { class: "msg err", text: e.message })); }
  }

  function desenharRegras() {
    const box = $("lista-regras"); clear(box);
    const contagem = { todas: regrasCache.length, ativas: regrasCache.filter((r) => r.ativo).length };
    contagem.pausadas = contagem.todas - contagem.ativas;
    const seg = $("regras-filtro"); clear(seg);
    for (const [v, t] of [["todas", "Todas"], ["ativas", "Ativas"], ["pausadas", "Pausadas"]]) {
      seg.append(h("button", {
        type: "button", role: "radio", "aria-checked": String(filtroRegras.estado === v), class: "seg-op" + (filtroRegras.estado === v ? " on" : ""),
        onclick: () => { filtroRegras.estado = v; desenharRegras(); },
      }, t, h("span", { class: "seg-n", text: num(contagem[v]) })));
    }
    if (!regrasCache.length) {
      box.append(h("div", { class: "vazio-lista" },
        h("p", { text: "Nenhuma automação ainda." }),
        h("button", { type: "button", class: "btn primary", text: "Criar a primeira automação", onclick: () => abrirEditor(null) })));
      return;
    }
    const q = norm(filtroRegras.texto);
    const lista = regrasCache
      .filter((r) => filtroRegras.estado === "todas" || (filtroRegras.estado === "ativas") === !!r.ativo)
      .filter((r) => !q || norm(r.nome).includes(q) || (r.keywords || []).some((k) => norm(k).includes(q)))
      .sort((a, b) => (b.ativo - a.ativo) || (b.id - a.id));
    if (!lista.length) { box.append(h("p", { class: "muted vazio-lista", text: "Nenhuma automação encontrada com esse filtro." })); return; }
    for (const r of lista) box.append(linhaRegra(r));
  }
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  $("regras-busca").addEventListener("input", (e) => { filtroRegras.texto = e.target.value; desenharRegras(); });

  function destinoTxt(r) {
    if (r.destino.tipo === "proximo_post") return r.media_id ? "Post" : "Aguardando o próximo post";
    if (r.destino.tipo === "post") return "Post";
    if (r.destino.tipo === "live") return "Live";
    return "Qualquer post";
  }

  function linhaRegra(r) {
    const aviso = h("span", { class: "ajuda erro linha-aviso" });
    const sw = h("label", { class: "switch linha-switch", title: r.ativo ? "Pausar" : "Ativar" },
      h("input", {
        type: "checkbox", role: "switch", checked: r.ativo, "aria-label": `${r.ativo ? "Pausar" : "Ativar"} ${r.nome}`,
        onchange: async (e) => {
          e.target.disabled = true;
          try { await api({ action: "set_active", id: r.id, ativo: e.target.checked }); r.ativo = e.target.checked; await carregarRegras(); }
          catch (err) { e.target.checked = r.ativo; e.target.disabled = false; aviso.textContent = err.message; }
        },
      }),
      h("span", { class: "switch-ui", "aria-hidden": "true" }));
    const palavras = (r.keywords || []).slice(0, 4).join(", ") + ((r.keywords || []).length > 4 ? ` e mais ${r.keywords.length - 4}` : "");
    return h("div", { class: "linha-regra" + (r.ativo ? "" : " pausada") },
      sw,
      h("button", { type: "button", class: "linha-corpo", onclick: () => abrirEditor(r.id) },
        h("span", { class: "linha-nome", text: r.nome }),
        h("span", { class: "linha-gatilho" }, ic("comentario"), palavras || "sem palavra-chave", h("span", { class: "linha-onde", text: destinoTxt(r) }))),
      h("div", { class: "linha-leads" }, h("b", { text: num(Number(r.leads) || 0) }), h("span", { text: Number(r.leads) === 1 ? "lead" : "leads" })),
      h("div", { class: "linha-acoes" },
        btnIcone("lapis", `Editar ${r.nome}`, () => abrirEditor(r.id)),
        btnIcone("copiar", `Duplicar ${r.nome}`, async () => {
          try { await api({ action: "duplicate_rule", id: r.id }); await carregarRegras(); } catch (err) { aviso.textContent = err.message; }
        }),
        btnIcone("lixo", `Excluir ${r.nome}`, async () => {
          if (r.ativo) { aviso.textContent = "Pause a automação antes de excluir."; return; }
          const nome = window.prompt(`Para excluir, digite o nome exato:\n${r.nome}`);
          if (nome == null) return;
          try { await api({ action: "delete_rule", id: r.id, confirm_nome: nome.slice(0, 80) }); await carregarRegras(); } catch (err) { aviso.textContent = err.message; }
        })),
      aviso,
    );
  }

  // ---------- editor ----------
  // Uma automação = gatilho (comentário com palavra-chave) + etapas de DM.
  // Coluna da esquerda: o que acontece, de cima para baixo. Coluna da direita: prévia do direct.
  let ed = null; // { id, flow, destino, media_id, keywords, foco }

  const SVGNS = "http://www.w3.org/2000/svg";
  const ICONES = {
    voltar: "M15 18l-6-6 6-6",
    mais: "M12 5v14|M5 12h14",
    lixo: "M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13",
    lapis: "M4 20h4L19 9l-4-4L4 16z|M14 6l4 4",
    imagem: "M4 5h16v14H4z|M4 15l4-4 4 4 3-3 5 5|M15.5 9.5h.01",
    video: "M3 6h12v12H3z|M15 10l6-3v10l-6-3",
    botao: "M3 8h18v8H3z|M8 12h8",
    seta: "M5 12h14|M13 6l6 6-6 6",
    externo: "M14 4h6v6|M20 4l-9 9|M18 14v6H4V6h6",
    relogio: "M12 7v5l3 2|M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
    fechar: "M6 6l12 12|M18 6L6 18",
    comentario: "M4 5h16v11H9l-5 4z",
    copiar: "M9 9h11v11H9z|M5 15H4V4h11v1",
  };
  function ic(nome) {
    const s = document.createElementNS(SVGNS, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "ic");
    for (const d of ICONES[nome].split("|")) { const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); s.append(p); }
    return s;
  }
  const btnIcone = (nome, rotulo, onclick, extra = {}) =>
    h("button", { type: "button", class: "btn-ic", "aria-label": rotulo, title: rotulo, onclick, ...extra }, ic(nome));

  // Nome amigável da etapa a partir do identificador ("lembrete_3h" -> "Lembrete 3h").
  const nomeEtapa = (id) => { const t = String(id).replace(/_/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  const slug = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  const ordem = () => [ed.flow.start, ...Object.keys(ed.flow.steps).filter((k) => k !== ed.flow.start)];
  const numero = (id) => ordem().indexOf(id) + 1;
  const rotuloEtapa = (id) => `${numero(id)}. ${nomeEtapa(id)}`;

  const DESTINOS = [
    { v: "proximo_post", t: "No próximo post", ajuda: "A automação começa a valer no primeiro post publicado depois de salvar." },
    { v: "post", t: "Em um post", ajuda: "Escolha o post abaixo." },
    { v: "todos", t: "Em qualquer post", ajuda: "Vale para os posts mais recentes do perfil." },
    { v: "live", t: "Na live", ajuda: "Na live, a DM só sai enquanto a transmissão está no ar e não há resposta pública no comentário (regra da Meta)." },
  ];

  $("btn-nova").addEventListener("click", () => abrirEditor(null));
  $("ed-cancelar").addEventListener("click", () => { ed = null; show("v-main"); carregarRegras(); });

  const novoFluxo = () => ({
    start: "inicio",
    steps: {
      inicio: { messages: [{ text: "Oi, {primeiro_nome}! Toque no botão abaixo para receber o link 👇", buttons: [{ type: "postback", title: "Quero receber", next: "link" }] }] },
      link: { messages: [{ text: "Aqui está 👇", buttons: [{ type: "url", title: "Acessar", url: "https://" }] }] },
    },
    phone_webhook: null,
  });

  async function abrirEditor(id) {
    msg("ed-msg", ""); $("ed-erros").hidden = true;
    if (id) {
      try {
        const { rule } = await api({ action: "get_rule", id });
        ed = { id, flow: rule.flow || novoFluxo(), destino: rule.destino.tipo, media_id: rule.media_id, keywords: [...(rule.keywords || [])], publicas: (rule.public_replies || []).join("\n") };
        $("ed-nome").value = rule.nome;
      } catch (e) { return alert(e.message); }
    } else {
      ed = { id: null, flow: novoFluxo(), destino: "proximo_post", media_id: null, keywords: [], publicas: "" };
      $("ed-nome").value = "";
    }
    ed.foco = ed.flow.start;
    ed.publicasOn = !!ed.publicas;
    $("ed-webhook").value = ed.flow.phone_webhook?.url || "";
    $("ed-integracao").open = !!ed.flow.phone_webhook?.url;
    renderEditor();
    show("v-editor");
    window.scrollTo(0, 0);
    if (!id) $("ed-nome").focus();
  }

  function renderEditor() {
    renderGatilho();
    renderFluxo();
    renderPrevia();
  }

  // ---------- gatilho ----------
  let mediaCache = null;
  function renderGatilho() {
    const box = $("ed-gatilho"); clear(box);
    const chipsBox = h("div", { class: "chips" });
    const entrada = h("input", {
      class: "chip-input", maxlength: "40", "aria-label": "Nova palavra-chave",
      placeholder: ed.keywords.length ? "+ palavra" : "Ex.: QUERO, LINK, KIT",
      onkeydown: (e) => {
        if (e.key === "Enter" || e.key === ",") { e.preventDefault(); const v = e.target.value; e.target.value = ""; addPalavra(v); }
        else if (e.key === "Backspace" && !e.target.value && ed.keywords.length) { ed.keywords.pop(); renderGatilho(); renderPrevia(); $("ed-gatilho").querySelector(".chip-input").focus(); }
      },
      // blur também dispara quando o campo é removido ao redesenhar: adia e confere se ainda está na tela
      onblur: (e) => { const el = e.target; setTimeout(() => { if (ed && el.isConnected && el.value.trim()) addPalavra(el.value, false); }, 0); },
    });
    function addPalavra(v, focar = true) {
      for (const p of v.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (ed.keywords.length >= 10) break;
        if (!ed.keywords.some((k) => k.toLowerCase() === p.toLowerCase())) ed.keywords.push(p.slice(0, 40));
      }
      renderGatilho(); renderPrevia();
      if (focar) $("ed-gatilho").querySelector(".chip-input").focus();
    }
    for (const k of ed.keywords) {
      chipsBox.append(h("span", { class: "chip" }, k,
        btnIcone("fechar", `Remover ${k}`, () => { ed.keywords = ed.keywords.filter((x) => x !== k); renderGatilho(); renderPrevia(); })));
    }
    chipsBox.append(entrada);
    chipsBox.addEventListener("click", (e) => { if (e.target === chipsBox) entrada.focus(); });

    const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Onde vale" });
    for (const d of DESTINOS) {
      seg.append(h("button", {
        type: "button", role: "radio", "aria-checked": String(ed.destino === d.v), class: "seg-op" + (ed.destino === d.v ? " on" : ""), text: d.t,
        onclick: async () => { ed.destino = d.v; renderGatilho(); },
      }));
    }
    const destino = DESTINOS.find((d) => d.v === ed.destino) || DESTINOS[0];

    const publicasOn = ed.publicasOn && ed.destino !== "live";
    const sw = h("label", { class: "switch" + (ed.destino === "live" ? " off" : "") },
      h("input", {
        type: "checkbox", role: "switch", checked: publicasOn, disabled: ed.destino === "live",
        onchange: (e) => { ed.publicasOn = e.target.checked; renderGatilho(); renderPrevia(); },
      }),
      h("span", { class: "switch-ui", "aria-hidden": "true" }),
      "Também responder o comentário em público");

    box.append(
      h("div", { class: "bloco-cab" }, h("span", { class: "bloco-ic" }, ic("comentario")), h("h3", { text: "Quando alguém comentar" })),
      chipsBox,
      h("p", { class: "ajuda", text: "Aperte Enter depois de cada palavra. Não diferencia maiúsculas nem acentos." }),
      seg,
      h("p", { class: "ajuda", text: destino.ajuda }),
    );
    if (ed.destino === "post") box.append(h("div", { id: "ed-media", class: "mediagrid" }));
    box.append(sw);
    if (publicasOn) {
      box.append(h("label", { class: "sub-campo" }, "Respostas no comentário",
        h("textarea", { rows: "3", maxlength: "1600", value: ed.publicas, placeholder: "Uma por linha. O sistema sorteia uma a cada comentário.", oninput: (e) => { ed.publicas = e.target.value; } })));
    }
    if (ed.destino === "post") renderMedia();
  }

  async function renderMedia() {
    const box = $("ed-media"); if (!box) return;
    clear(box);
    try {
      if (!mediaCache) mediaCache = (await api({ action: "list_media" })).media;
      if (ed.media_id && !mediaCache.some((m) => m.id === ed.media_id)) box.append(h("p", { class: "ajuda full", text: "O post escolhido não está entre os 12 mais recentes, mas continua selecionado." }));
      for (const m of mediaCache) {
        const img = safeHttps(m.imagem, IMG_HOSTS);
        box.append(h("button", {
          type: "button", class: "media" + (ed.media_id === m.id ? " sel" : ""), "aria-pressed": String(ed.media_id === m.id),
          onclick: () => { ed.media_id = m.id; renderMedia(); },
        },
          img ? h("img", { src: img, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : h("span", { class: "media-vazia" }),
          h("span", { class: "leg", text: m.legenda || fmt(m.data) }),
        ));
      }
    } catch (e) { box.append(h("p", { class: "msg err", text: e.message })); }
  }

  // ---------- etapas ----------
  function renderFluxo() {
    const box = $("ed-fluxo"); clear(box);
    box.append(h("div", { class: "bloco-cab fluxo-cab" }, h("span", { class: "bloco-ic" }, ic("seta")), h("h3", { text: "Então enviar no direct" })));
    for (const id of ordem()) box.append(cartaoEtapa(id));
    box.append(h("button", { type: "button", class: "btn nova-etapa", onclick: () => { const id = novaEtapa(); focar(id); renderFluxo(); renderPrevia(); } }, ic("mais"), "Nova etapa"));
  }

  function novaEtapa() {
    let n = Object.keys(ed.flow.steps).length + 1, id = "etapa_" + n;
    while (ed.flow.steps[id]) id = "etapa_" + (++n);
    ed.flow.steps[id] = { messages: [{ text: "" }] };
    return id;
  }

  function focar(id) { ed.foco = id; }

  function referencias(id) {
    const refs = [];
    for (const [sid, st] of Object.entries(ed.flow.steps)) {
      if (sid === id) continue;
      st.messages.forEach((m) => (m.buttons || []).forEach((b) => { if (b.type === "postback" && b.next === id) refs.push(`botão "${b.title || "sem texto"}" da etapa ${rotuloEtapa(sid)}`); }));
      if (st.then?.step === id) refs.push(`espera da etapa ${rotuloEtapa(sid)}`);
    }
    return refs;
  }

  function cartaoEtapa(id) {
    const st = ed.flow.steps[id];
    const inicial = id === ed.flow.start;
    const card = h("section", { class: "etapa" + (inicial ? " inicial" : "") + (ed.foco === id ? " foco" : ""), "data-etapa": id, "aria-label": `Etapa ${rotuloEtapa(id)}` });
    card.addEventListener("focusin", () => { if (ed.foco !== id) { ed.foco = id; marcarFoco(); renderPrevia(); } });
    card.addEventListener("click", () => { if (ed.foco !== id) { ed.foco = id; marcarFoco(); renderPrevia(); } });

    card.append(h("div", { class: "etapa-cab" },
      h("span", { class: "etapa-num", text: String(numero(id)) }),
      h("div", { class: "etapa-tit" },
        h("b", { text: nomeEtapa(id) }),
        inicial ? h("span", { class: "ajuda", text: "Primeira DM: só texto e botões (regra da Meta)" }) : null),
      h("div", { class: "etapa-acoes" },
        btnIcone("lapis", "Renomear etapa", () => renomearEtapa(id)),
        inicial ? null : btnIcone("lixo", "Excluir etapa", () => {
          const refs = referencias(id);
          if (refs.length) return alert(`Esta etapa é usada por:\n• ${refs.join("\n• ")}\n\nTroque esses destinos antes de excluir.`);
          if (!confirm(`Excluir a etapa "${nomeEtapa(id)}"?`)) return;
          delete ed.flow.steps[id]; ed.foco = ed.flow.start; renderFluxo(); renderPrevia();
        }),
      ),
    ));

    st.messages.forEach((m, mi) => card.append(editorMensagem(id, st, m, mi, inicial)));
    if (!inicial && st.messages.length < 10) {
      card.append(h("button", { type: "button", class: "btn ghost small add-msg", onclick: () => { st.messages.push({ text: "" }); renderFluxo(); renderPrevia(); } }, ic("mais"), "Mensagem"));
    }
    if (!inicial) card.append(depoisDaEtapa(id, st));
    return card;
  }

  function marcarFoco() {
    document.querySelectorAll("#ed-fluxo .etapa").forEach((el) => el.classList.toggle("foco", el.dataset.etapa === ed.foco));
  }

  function resumoDepois(st) {
    const partes = [];
    if (st.then) partes.push(`espera ${duracao(st.then.delay_minutes)} e vai para ${ed.flow.steps[st.then.step] ? rotuloEtapa(st.then.step) : "?"}`);
    if (st.await) partes.push(st.await.field === "telefone" ? "pede o telefone" : "pede uma resposta");
    if (st.tag) partes.push(`etiqueta ${st.tag}`);
    return partes.length ? partes.join(" · ") : "";
  }
  const duracao = (min) => min % 1440 === 0 ? `${min / 1440} d` : min % 60 === 0 ? `${min / 60} h` : `${min} min`;

  function autoAltura(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight + 2, 420) + "px"; }

  function editorMensagem(id, st, m, mi, inicial) {
    const box = h("div", { class: "msg-ed" });
    if (m.image && imagemValida(m.image)) box.append(midiaThumb(h("img", { src: m.image, alt: "Imagem da mensagem" }), () => { delete m.image; renderFluxo(); renderPrevia(); }));
    if (m.video && videoValido(m.video)) box.append(midiaThumb(h("video", { src: m.video, controls: true, preload: "metadata", playsinline: true }), () => { delete m.video; renderFluxo(); renderPrevia(); }));

    const ta = h("textarea", {
      class: "bolha-ed", rows: "2", maxlength: "640", value: m.text, "aria-label": `Texto da mensagem ${mi + 1}`,
      placeholder: m.image || m.video ? "Texto depois da mídia (opcional)" : "Escreva a mensagem. Use {primeiro_nome} para o nome da pessoa.",
      oninput: (e) => { m.text = e.target.value; autoAltura(e.target); renderPrevia(); },
    });
    box.append(ta);
    requestAnimationFrame(() => autoAltura(ta));

    const btns = h("div", { class: "dm-botoes" });
    (m.buttons || []).forEach((b, bi) => btns.append(botaoDm(id, m, b, bi)));
    if (btns.childNodes.length) box.append(btns);

    const barra = h("div", { class: "msg-barra" });
    if ((m.buttons || []).length < 3) barra.append(h("button", { type: "button", class: "btn ghost small", onclick: () => {
      m.buttons = m.buttons || [];
      m.buttons.push({ type: "postback", title: "", next: ordem().find((x) => x !== id) || id });
      ed.abrirBotao = `${id}:${mi}:${m.buttons.length - 1}`;
      renderFluxo(); renderPrevia();
    } }, ic("botao"), "Botão"));
    if (!inicial && !m.image && !m.video) {
      barra.append(uploader("Imagem", "imagem", "image/jpeg,image/png", subirImagem, (url) => { m.image = url; }));
      barra.append(uploader("Vídeo", "video", "video/mp4,video/quicktime", subirVideo, (url) => { m.video = url; }));
    }
    if (st.messages.length > 1) barra.append(h("span", { class: "barra-fim" }, btnIcone("lixo", `Excluir mensagem ${mi + 1}`, () => { st.messages.splice(mi, 1); renderFluxo(); renderPrevia(); })));
    box.append(barra);
    return box;
  }

  function midiaThumb(el, remover) {
    return h("div", { class: "midia" }, el, btnIcone("fechar", "Remover mídia", remover, { class: "btn-ic midia-x" }));
  }

  function uploader(rotulo, icone, accept, subir, aplicar) {
    const wrap = h("span", { class: "uploader" });
    const aviso = h("span", { class: "ajuda" });
    const input = h("input", {
      type: "file", accept, hidden: true,
      onchange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        botao.disabled = true; aviso.textContent = "Enviando…"; aviso.className = "ajuda";
        try { aplicar(await subir(file)); renderFluxo(); renderPrevia(); }
        catch (err) { aviso.textContent = err.message; aviso.className = "ajuda erro"; botao.disabled = false; e.target.value = ""; }
      },
    });
    const botao = h("button", { type: "button", class: "btn ghost small", onclick: () => input.click() }, ic(icone), rotulo);
    wrap.append(input, botao, aviso);
    return wrap;
  }

  function botaoDm(id, m, b, bi) {
    const chave = `${id}:${m === undefined ? "" : ed.flow.steps[id].messages.indexOf(m)}:${bi}`;
    const aberto = ed.abrirBotao === chave;
    const destinoTxt = b.type === "url" ? (b.url && b.url !== "https://" ? b.url.replace(/^https:\/\//, "") : "link não definido")
      : ed.flow.steps[b.next] ? rotuloEtapa(b.next) : "escolha a etapa";
    const pill = h("button", {
      type: "button", class: "dm-botao" + (aberto ? " aberto" : ""), "aria-expanded": String(aberto),
      onclick: () => { ed.abrirBotao = aberto ? null : chave; renderFluxo(); },
    },
      h("span", { class: "dm-botao-t", text: b.title || "Sem texto" }),
      h("span", { class: "dm-botao-d" }, ic(b.type === "url" ? "externo" : "seta"), destinoTxt),
    );
    if (!aberto) return pill;

    const st = ed.flow.steps[id];
    const msgIdx = st.messages.indexOf(m);
    const tipo = h("div", { class: "seg seg-sm", role: "radiogroup", "aria-label": "O que o botão faz" },
      ...[["postback", "Vai para uma etapa"], ["url", "Abre um link"]].map(([v, t]) => h("button", {
        type: "button", role: "radio", "aria-checked": String(b.type === v), class: "seg-op" + (b.type === v ? " on" : ""), text: t,
        onclick: () => {
          if (b.type === v) return;
          m.buttons[bi] = v === "url" ? { type: "url", title: b.title, url: "https://" } : { type: "postback", title: b.title, next: ordem().find((x) => x !== id) || id };
          renderFluxo(); renderPrevia();
        },
      })));
    const destino = b.type === "postback"
      ? h("label", {}, "Etapa", (() => {
        const s = h("select", { onchange: (e) => {
          if (e.target.value === "__nova") { const nid = novaEtapa(); b.next = nid; ed.foco = nid; ed.abrirBotao = null; }
          else b.next = e.target.value;
          renderFluxo(); renderPrevia();
        } });
        for (const sid of ordem()) s.append(h("option", { value: sid, text: rotuloEtapa(sid), selected: sid === b.next }));
        s.append(h("option", { value: "__nova", text: "+ Criar nova etapa" }));
        return s;
      })())
      : h("label", {}, "Link (https)", h("input", { value: b.url, maxlength: "2000", inputmode: "url", placeholder: "https://", oninput: (e) => { b.url = e.target.value.trim(); } }));
    const painel = h("div", { class: "botao-ed" },
      h("label", {}, "Texto do botão", h("input", { value: b.title, maxlength: "20", placeholder: "Até 20 caracteres", oninput: (e) => { b.title = e.target.value; renderPrevia(); } })),
      tipo, destino,
      b.type === "url" ? h("label", {}, "Etiqueta quando clicar (opcional)", h("input", { value: b.tag || "", maxlength: "40", oninput: (e) => { b.tag = e.target.value.trim() || undefined; } })) : null,
      h("div", { class: "row between" },
        h("button", { type: "button", class: "btn ghost small perigo", onclick: () => { m.buttons.splice(bi, 1); if (!m.buttons.length) delete m.buttons; ed.abrirBotao = null; renderFluxo(); renderPrevia(); } }, ic("lixo"), "Remover botão"),
        h("button", { type: "button", class: "btn small", text: "Pronto", onclick: () => { ed.abrirBotao = null; renderFluxo(); renderPrevia(); } })),
    );
    void msgIdx;
    return h("div", { class: "dm-botao-wrap" }, pill, painel);
  }

  function depoisDaEtapa(id, st) {
    const det = h("details", { class: "depois" + (st.then || st.await || st.tag ? "" : " vazio") });
    det.open = !!(st.then || st.await || st.tag) && ed.foco === id;
    const resumo = resumoDepois(st);
    det.append(h("summary", {}, ic("relogio"), "Depois desta etapa", h("span", { class: "ajuda", text: resumo || "nada" })));
    const corpo = h("div", { class: "depois-corpo" });
    corpo.append(h("label", { class: "switch" },
      h("input", { type: "checkbox", role: "switch", checked: !!st.then, onchange: (e) => { st.then = e.target.checked ? { delay_minutes: 180, step: ordem().find((x) => x !== id) || ed.flow.start } : undefined; renderFluxo(); } }),
      h("span", { class: "switch-ui", "aria-hidden": "true" }), "Se a pessoa não clicar, mandar outra etapa depois de um tempo"));
    if (st.then) {
      const unidade = st.then.delay_minutes % 60 === 0 ? "h" : "min";
      const valor = unidade === "h" ? st.then.delay_minutes / 60 : st.then.delay_minutes;
      const num = h("input", { type: "number", min: "1", max: unidade === "h" ? "168" : "10080", value: String(valor), "aria-label": "Tempo de espera" });
      const uni = h("select", { "aria-label": "Unidade" }, h("option", { value: "min", text: "minutos", selected: unidade === "min" }), h("option", { value: "h", text: "horas", selected: unidade === "h" }));
      const atualiza = () => { const n = parseInt(num.value, 10) || 0; st.then.delay_minutes = uni.value === "h" ? n * 60 : n; };
      num.addEventListener("input", atualiza); uni.addEventListener("change", atualiza);
      const sel = h("select", { "aria-label": "Etapa", onchange: (e) => { st.then.step = e.target.value; } });
      for (const sid of ordem()) sel.append(h("option", { value: sid, text: rotuloEtapa(sid), selected: sid === st.then.step }));
      corpo.append(h("div", { class: "linha-campos" },
        h("label", {}, "Esperar", h("div", { class: "row gap" }, num, uni)),
        h("label", {}, "Enviar a etapa", sel),
        h("label", {}, "Repetir no máximo", h("input", { type: "number", min: "0", max: "10", value: String(st.then.max_loops ?? 0), oninput: (e) => { const n = parseInt(e.target.value, 10) || 0; st.then.max_loops = n || undefined; } }), h("span", { class: "ajuda", text: "0 = sem limite" })),
      ));
    }
    const aguarda = h("select", { onchange: (e) => { st.await = e.target.value ? { field: e.target.value, send_webhook: e.target.value === "telefone" } : undefined; if (e.target.value === "telefone") $("ed-integracao").open = true; renderFluxo(); } },
      h("option", { value: "", text: "Não esperar resposta", selected: !st.await }),
      h("option", { value: "telefone", text: "Pedir o telefone (vai para a Clint)", selected: st.await?.field === "telefone" }),
      h("option", { value: "feedback", text: "Pedir uma resposta livre", selected: st.await?.field === "feedback" }));
    corpo.append(h("label", {}, "Resposta da pessoa", aguarda));
    if (st.await) corpo.append(h("label", {}, "Mensagem depois que a pessoa responder (opcional)", h("input", { value: st.await.reply || "", maxlength: "640", oninput: (e) => { st.await.reply = e.target.value || undefined; } })));
    corpo.append(h("label", {}, "Etiqueta ao chegar nesta etapa (opcional)", h("input", { value: st.tag || "", maxlength: "40", placeholder: "Ex.: pediu_link", oninput: (e) => { st.tag = e.target.value.trim() || undefined; } })));
    det.append(corpo);
    return det;
  }

  function renomearEtapa(oldId) {
    const nv = slug(window.prompt("Nome da etapa:", nomeEtapa(oldId)) || "");
    if (!nv || nv === oldId) return;
    if (["__proto__", "constructor", "prototype"].includes(nv)) return alert("Escolha outro nome.");
    if (ed.flow.steps[nv]) return alert("Já existe uma etapa com esse nome.");
    const steps = {};
    for (const [k, v] of Object.entries(ed.flow.steps)) steps[k === oldId ? nv : k] = v;
    for (const st of Object.values(steps)) {
      st.messages.forEach((m) => (m.buttons || []).forEach((b) => { if (b.type === "postback" && b.next === oldId) b.next = nv; }));
      if (st.then?.step === oldId) st.then.step = nv;
    }
    ed.flow.steps = steps;
    if (ed.flow.start === oldId) ed.flow.start = nv;
    if (ed.foco === oldId) ed.foco = nv;
    renderFluxo(); renderPrevia();
  }

  // ---------- prévia do direct ----------
  function renderPrevia() {
    const box = $("ed-previa"); if (!box || !ed) return;
    clear(box);
    const id = ed.flow.steps[ed.foco] ? ed.foco : ed.flow.start;
    const st = ed.flow.steps[id];
    const conversa = h("div", { class: "conversa" });
    if (id === ed.flow.start) {
      conversa.append(h("div", { class: "evento" }, ic("comentario"), `Comentou "${ed.keywords[0] || "palavra-chave"}"${ed.destino === "live" ? " na live" : ""}`));
      if (ed.publicasOn && ed.destino !== "live") {
        const primeira = ed.publicas.split("\n").map((s) => s.trim()).find(Boolean);
        if (primeira) conversa.append(h("div", { class: "evento" }, "Resposta pública: ", h("i", { text: primeira })));
      }
    }
    for (const m of st.messages) {
      if (m.image && imagemValida(m.image)) conversa.append(h("img", { class: "bolha-midia", src: m.image, alt: "" }));
      if (m.video && videoValido(m.video)) conversa.append(h("video", { class: "bolha-midia", src: m.video, preload: "metadata", muted: true, playsinline: true }));
      const texto = (m.text || "").replace(/\{\s*(primeiro_nome|primeiro nome|nome)\s*\}/gi, "Maria");
      if (texto.trim() || m.buttons?.length) {
        const bolha = h("div", { class: "bolha" }, h("p", { text: texto.trim() || "…" }));
        for (const b of m.buttons || []) {
          bolha.append(h("button", {
            type: "button", class: "bolha-botao", text: b.title || "Sem texto",
            title: b.type === "url" ? "Abre um link" : "Ir para a etapa",
            onclick: () => {
              if (b.type !== "postback" || !ed.flow.steps[b.next]) return;
              ed.foco = b.next; marcarFoco(); renderPrevia();
              document.querySelector(`#ed-fluxo .etapa[data-etapa="${CSS.escape(b.next)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            },
          }));
        }
        conversa.append(bolha);
      }
    }
    if (st.await) conversa.append(h("div", { class: "evento" }, st.await.field === "telefone" ? "Aguardando o telefone da pessoa" : "Aguardando a resposta da pessoa"));
    if (st.then && ed.flow.steps[st.then.step]) conversa.append(h("div", { class: "evento" }, ic("relogio"), `Sem clique em ${duracao(st.then.delay_minutes)}: etapa ${rotuloEtapa(st.then.step)}`));
    box.append(
      h("div", { class: "previa-cab" }, h("span", { class: "previa-av", "aria-hidden": "true" }), h("div", {}, h("b", { text: "Prévia no direct" }), h("span", { class: "ajuda", text: `Etapa ${rotuloEtapa(id)}` }))),
      conversa,
      h("p", { class: "ajuda previa-dica", text: "Clique nos botões da prévia para ver a próxima etapa." }),
    );
  }

  // ---------- imagem e vídeo da mensagem ----------
  const MEDIA_PREFIX = SUPABASE_URL + "/storage/v1/object/public/ig-media/";
  const MEDIA_HOSTS = [/^yzpskszhuxeosfeaemrv\.supabase\.co$/];
  const imagemValida = (u) => typeof u === "string" && u.startsWith(MEDIA_PREFIX) && !!safeHttps(u, MEDIA_HOSTS);
  const videoValido = (u) => imagemValida(u) && /\.(mp4|mov)$/.test(u);

  async function enviarArquivo(file, action, tipos, maxMb, nomeTipo) {
    if (!file) throw new Error(`Escolha ${nomeTipo}.`);
    if (!tipos.includes(file.type)) throw new Error(nomeTipo === "uma imagem" ? "Use uma imagem JPG ou PNG." : "Use um vídeo MP4 ou MOV.");
    if (file.size > maxMb * 1024 * 1024) throw new Error(`O arquivo precisa ter até ${maxMb} MB.`);
    const r = await api({ action, mime: file.type, size: file.size });
    const url = safeHttps(r.upload_url, MEDIA_HOSTS);
    if (!url || !imagemValida(r.public_url)) throw new Error("Não foi possível enviar o arquivo.");
    const fd = new FormData();
    fd.append("cacheControl", "3600");
    fd.append("", file);
    let res;
    try {
      res = await fetch(url, { method: "PUT", body: fd, headers: { "x-upsert": "false" }, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
    } catch { throw new Error("Sem conexão. Tente de novo."); }
    if (!res.ok) throw new Error("Não foi possível enviar o arquivo. Confira o formato e o tamanho.");
    return r.public_url;
  }
  const subirImagem = (f) => enviarArquivo(f, "image_upload_url", ["image/jpeg", "image/png"], 8, "uma imagem");
  const subirVideo = (f) => enviarArquivo(f, "video_upload_url", ["video/mp4", "video/quicktime"], 25, "um vídeo");

  // ---------- salvar ----------
  $("ed-salvar").addEventListener("click", async () => {
    msg("ed-msg", ""); const errBox = $("ed-erros"); errBox.hidden = true; clear(errBox);
    document.querySelectorAll("#ed-fluxo .etapa.erro").forEach((el) => el.classList.remove("erro"));
    const pendente = $("ed-gatilho").querySelector(".chip-input");
    if (pendente?.value.trim()) { for (const p of pendente.value.split(",").map((s) => s.trim()).filter(Boolean)) if (!ed.keywords.includes(p)) ed.keywords.push(p.slice(0, 40)); pendente.value = ""; }
    if (!$("ed-nome").value.trim()) { $("ed-nome").focus(); return msg("ed-msg", "Dê um nome para a automação."); }
    if (!ed.keywords.length) return msg("ed-msg", "Adicione pelo menos uma palavra-chave.");
    if (ed.destino === "post" && !ed.media_id) return msg("ed-msg", "Escolha o post.");
    const destino = ed.destino === "post" ? { tipo: "post", media_id: ed.media_id } : { tipo: ed.destino };
    const hook = $("ed-webhook").value.trim();
    const flow = JSON.parse(JSON.stringify(ed.flow));
    flow.phone_webhook = hook ? { url: hook, method: "POST" } : null;
    const rule = {
      nome: $("ed-nome").value.trim(),
      keywords: ed.keywords,
      public_replies: ed.publicasOn && ed.destino !== "live" ? ed.publicas.split("\n").map((s) => s.trim()).filter(Boolean) : [],
      destino,
      flow,
    };
    const btn = $("ed-salvar"); btn.disabled = true; btn.textContent = "Salvando…";
    try {
      if (ed.id) await api({ action: "update_rule", id: ed.id, rule });
      else await api({ action: "create_rule", rule });
      ed = null; show("v-main"); await carregarRegras();
    } catch (e) {
      msg("ed-msg", e.message);
      if (e.issues?.length) {
        const ul = h("ul");
        for (const i of e.issues) {
          ul.append(h("li", { text: `${traduzCampo(i.campo)}: ${i.problema}` }));
          const m = /flow\.steps\.([a-z0-9_]+)/.exec(i.campo || "");
          if (m) document.querySelector(`#ed-fluxo .etapa[data-etapa="${CSS.escape(m[1])}"]`)?.classList.add("erro");
        }
        errBox.append(h("b", { text: "Corrija antes de salvar:" }), ul); errBox.hidden = false;
      }
      window.scrollTo(0, 0);
    } finally { btn.disabled = false; btn.textContent = "Salvar"; }
  });

  function traduzCampo(c) {
    const s = String(c || "").replace(/^rule\./, "");
    const m = /flow\.steps\.([a-z0-9_]+)(?:\.messages\.(\d+))?(?:\.buttons\.(\d+))?/.exec(s);
    if (m && ed?.flow.steps[m[1]]) {
      let t = `Etapa ${rotuloEtapa(m[1])}`;
      if (m[2] != null) t += `, mensagem ${+m[2] + 1}`;
      if (m[3] != null) t += `, botão ${+m[3] + 1}`;
      return t;
    }
    return s.replace(/^keywords.*/, "Palavras-chave").replace(/^nome$/, "Nome").replace(/^public_replies.*/, "Respostas no comentário")
      .replace(/flow\.phone_webhook\.url/, "Webhook da Clint").replace(/^destino.*/, "Onde vale");
  }

  // ---------- leads ----------
  let leadsPage = 0;
  async function preencherFiltro() {
    const s = $("leads-filtro"); const cur = s.value; clear(s);
    s.append(h("option", { value: "", text: "Todas as automações" }));
    for (const r of regrasCache) s.append(h("option", { value: String(r.id), text: r.nome, selected: String(r.id) === cur }));
  }
  $("leads-filtro").addEventListener("change", () => carregarLeads(0));
  $("leads-prev").addEventListener("click", () => carregarLeads(Math.max(0, leadsPage - 1)));
  $("leads-next").addEventListener("click", () => carregarLeads(leadsPage + 1));

  async function carregarLeads(page) {
    await preencherFiltro();
    const tb = $("tb-leads").tBodies[0]; clear(tb);
    const rid = parseInt($("leads-filtro").value, 10);
    try {
      const r = await api({ action: "list_leads", page, ...(rid ? { rule_id: rid } : {}) });
      leadsPage = r.page;
      for (const l of r.leads) {
        tb.append(h("tr", {},
          h("td", { text: fmt(l.data) }), h("td", { text: l.nome }), h("td", { text: l.username ? "@" + l.username : "" }),
          h("td", { text: l.whatsapp }), h("td", { text: l.automacao }), h("td", { text: l.etapa }),
          h("td", { text: (l.etiquetas || []).join(", ") }), h("td", { text: l.comentario }),
        ));
      }
      const ini = r.total ? page * r.page_size + 1 : 0, fim = Math.min(r.total, (page + 1) * r.page_size);
      $("leads-info").textContent = `${ini}–${fim} de ${r.total}`;
      $("leads-prev").disabled = page === 0;
      $("leads-next").disabled = fim >= r.total;
    } catch (e) { tb.append(h("tr", {}, h("td", { colspan: "8", class: "msg err", text: e.message }))); }
  }

  $("btn-export").addEventListener("click", async () => {
    const btn = $("btn-export"); btn.disabled = true;
    try {
      const rid = parseInt($("leads-filtro").value, 10);
      const { csv } = await api({ action: "export_leads", ...(rid ? { rule_id: rid } : {}) });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = h("a", { href: url, download: `leads-instagram-${new Date().toISOString().slice(0, 10)}.csv` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { alert(e.message); }
    finally { btn.disabled = false; }
  });

  // ---------- auditoria ----------
  async function carregarAudit() {
    const tb = $("tb-audit").tBodies[0]; clear(tb);
    try {
      const { eventos } = await api({ action: "audit" });
      const nomes = new Map(regrasCache.map((r) => [r.id, r.nome]));
      for (const ev of eventos) {
        tb.append(h("tr", {},
          h("td", { text: fmt(ev.at) }), h("td", { text: ev.user_email }), h("td", { text: (ev.ok ? "" : "⚠ ") + ev.action }),
          h("td", { text: ev.rule_id ? (nomes.get(ev.rule_id) || "#" + ev.rule_id) : "" }), h("td", { text: ev.detail || "" }),
        ));
      }
    } catch (e) { tb.append(h("tr", {}, h("td", { colspan: "5", class: "msg err", text: e.message }))); }
  }

  // ---------- Assistente de Direct ----------
  // Usa api, h, $, clear, fmt e msg do painel. Todo texto vai por textContent.
  let assistPage = 0;
  const brl = (v) => "R$ " + Number(v || 0).toFixed(2).replace(".", ",");
  const SITUACAO = { ia: "IA respondendo", humano: "Com o time", pausada: "IA pausada" };

  async function carregarAssistente() {
    msg("ai-msg", "");
    try {
      const r = await api({ action: "ai_get" });
      const c = r.config || {};
      $("ai-ativo").checked = !!c.ativo;
      $("ai-teto").value = String(c.teto_diario_brl ?? 5);
      $("ai-oferta").value = c.oferta_momento || "";
      $("ai-extras").value = c.instrucoes_extras || "";
      const box = $("ai-resumo"); clear(box);
      box.append(
        h("span", { class: "pill " + (c.ativo ? "on" : "off"), text: c.ativo ? "Ligado" : "Desligado" }),
        h("span", { text: `Gasto hoje: ${brl(r.gasto_hoje)} de ${brl(c.teto_diario_brl)} (${r.chamadas_hoje} chamadas)` }),
        h("span", { text: `Na fila: ${r.na_fila}` }),
        h("span", { class: r.precisa_humano ? "warn" : "", text: `Precisa de humano: ${r.precisa_humano}` }),
        r.chave_configurada ? null : h("span", { class: "warn", text: "Falta a chave da IA (ANTHROPIC_API_KEY) nos segredos do Supabase" }),
      );
      $("ai-regras").textContent = `Regras fixas: espera ${c.espera_segundos}s antes de responder, até ${c.max_respostas} respostas por conversa, ` +
        `sai da conversa por ${c.pausa_humano_horas}h quando alguém do time responde. IA econômica: ${c.modelo_economico}; IA forte (interesse de compra): ${c.modelo_forte}.`;
    } catch (e) { msg("ai-msg", e.message); }
    await carregarConversas(assistPage);
  }

  $("ai-salvar").addEventListener("click", async () => {
    const btn = $("ai-salvar"); btn.disabled = true;
    try {
      const teto = Number(String($("ai-teto").value).replace(",", "."));
      if (!Number.isFinite(teto) || teto < 0 || teto > 500) throw new Error("Teto diário inválido (de 0 a 500).");
      await api({
        action: "ai_save", ativo: $("ai-ativo").checked, teto_diario_brl: teto,
        oferta_momento: $("ai-oferta").value, instrucoes_extras: $("ai-extras").value,
      });
      await carregarAssistente();
      msg("ai-msg", "Salvo.", "ok");
    } catch (e) {
      msg("ai-msg", e.issues ? e.message + " " + e.issues.map((i) => `${i.campo}: ${i.problema}`).join("; ") : e.message);
    } finally { btn.disabled = false; }
  });

  $("ai-filtro").addEventListener("change", () => carregarConversas(0));
  $("ai-prev").addEventListener("click", () => carregarConversas(Math.max(0, assistPage - 1)));
  $("ai-next").addEventListener("click", () => carregarConversas(assistPage + 1));

  async function acaoConversa(igsid, op) {
    try { await api({ action: "ai_set", igsid, op }); await carregarAssistente(); }
    catch (e) { alert(e.message); }
  }

  async function verConversa(conv) {
    const box = $("ai-detalhe"); clear(box); box.hidden = false;
    const titulo = conv.username ? "@" + conv.username : (conv.nome || "Conversa");
    box.append(h("div", { class: "row between" },
      h("h3", { text: titulo }),
      h("button", { class: "btn small ghost", text: "Fechar", onclick: () => { box.hidden = true; } })));
    try {
      const r = await api({ action: "ai_get_conv", igsid: conv.igsid });
      const QUEM = { usuario: titulo, ia: "Assistente (IA)", humano: "Time" };
      for (const m of r.mensagens) {
        box.append(h("p", { class: "small" },
          h("b", { text: `${QUEM[m.papel] || m.papel} · ${fmt(m.at)}` }), h("br"),
          String(m.texto).split("\n").flatMap((l, i) => (i ? [h("br"), l] : [l]))));
      }
      if (!r.mensagens.length) box.append(h("p", { class: "muted", text: "Sem mensagens." }));
    } catch (e) { box.append(h("p", { class: "msg err", text: e.message })); }
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function carregarConversas(page) {
    const tb = $("tb-ai").tBodies[0]; clear(tb);
    try {
      const r = await api({ action: "ai_list", filtro: $("ai-filtro").value, page });
      assistPage = r.page;
      for (const c of r.conversas) {
        const quem = c.username ? "@" + c.username : (c.nome || c.igsid);
        const link = c.username && /^[A-Za-z0-9._]{1,30}$/.test(c.username) ? "https://ig.me/m/" + c.username : null;
        const ultima = c.ultima ? `${c.ultima.papel === "usuario" ? "Pessoa" : c.ultima.papel === "ia" ? "IA" : "Time"}: ${c.ultima.texto}` : "";
        tb.append(h("tr", {},
          h("td", { text: fmt(c.atualizado) }),
          h("td", {}, link ? h("a", { href: link, target: "_blank", rel: "noopener noreferrer", text: quem }) : quem),
          h("td", { text: (SITUACAO[c.status] || c.status) + (c.quente ? " · quente" : "") + ` · ${c.respostas_ia} resp.` }),
          h("td", { class: c.precisa_humano ? "warn" : "", text: c.motivo }),
          h("td", { text: ultima }),
          h("td", {},
            h("div", { class: "row gap wrap" },
              h("button", { class: "btn small", text: "Ver", onclick: () => verConversa(c) }),
              c.precisa_humano ? h("button", { class: "btn small", text: "Resolvido", onclick: () => acaoConversa(c.igsid, "resolver") }) : null,
              c.status !== "ia" ? h("button", { class: "btn small", text: "Devolver p/ IA", onclick: () => acaoConversa(c.igsid, "devolver_ia") }) : null,
              c.status !== "pausada" ? h("button", { class: "btn small ghost", text: "Pausar IA", onclick: () => acaoConversa(c.igsid, "pausar") }) : null)),
        ));
      }
      if (!r.conversas.length) tb.append(h("tr", {}, h("td", { colspan: "6", class: "muted", text: "Nenhuma conversa aqui." })));
      const ini = r.total ? page * r.page_size + 1 : 0, fim = Math.min(r.total, (page + 1) * r.page_size);
      $("ai-info").textContent = `${ini}–${fim} de ${r.total}`;
      $("ai-prev").disabled = page === 0;
      $("ai-next").disabled = fim >= r.total;
    } catch (e) { tb.append(h("tr", {}, h("td", { colspan: "6", class: "msg err", text: e.message }))); }
  }

  // ---------- início ----------
  (async () => {
    if (await getToken()) await etapaMfa(); else show("v-login");
  })();
})();
