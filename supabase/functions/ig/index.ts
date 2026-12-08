// Automação de comentários do Instagram (Instagram API with Instagram Login — sem fanpage)
// Rotas: /ig/webhook (Meta) | /ig/poll (cron: comentários + passos agendados) | /ig/refresh (cron)
//        /ig/r (redirecionamento rastreado de links). Exportação/status: só pelo painel autenticado (ig-admin).
import { createClient } from "npm:@supabase/supabase-js@2";
import { enfileirar, getAiCfg, registrarEco, rodarAssistente, textoDaMensagem } from "./assistente.ts";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);
const ALLOWED_WEBHOOK_HOSTS = new Set(["functions-api.clint.digital"]);
const FUNC_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/ig`;
// Regra com media_id = "LIVE" vale só para comentários feitos durante uma live.
// A Meta só aceita DM para comentário de live enquanto a transmissão está no ar.
const LIVE = "LIVE";

type Cfg = {
  ig_user_id: string | null;
  ig_username: string | null;
  access_token: string | null;
  token_expires_at: string | null;
  app_secret: string | null;
  verify_token: string;
  cron_secret: string;
  polling_enabled: boolean;
  polling_recent_media: number;
  graph_version: string;
  last_poll_at: string | null;
};

type Button =
  | { type: "postback"; title: string; next: string }
  | { type: "url"; title: string; url: string; tag?: string };
type Msg = { text: string; buttons?: Button[]; image?: string; video?: string };
// Imagens e vídeos das mensagens ficam no bucket público ig-media; só esses links são enviados.
const MEDIA_PREFIX = `${Deno.env.get("SUPABASE_URL")}/storage/v1/object/public/ig-media/`;
const midiaOk = (u: unknown): u is string => typeof u === "string" && u.startsWith(MEDIA_PREFIX) && !u.includes("..");
type Step = {
  messages: Msg[];
  then?: { delay_minutes: number; step: string; max_loops?: number };
  await?: { field: "telefone" | "feedback"; send_webhook?: boolean; reply?: string };
  tag?: string;
};
type Flow = {
  start: string;
  steps: Record<string, Step>;
  story_reply?: boolean;
  phone_webhook?: { url: string; method?: string } | null;
};

type Rule = {
  id: number;
  nome: string;
  media_id: string | null;
  keywords: string[];
  public_replies: string[];
  dm_text: string;
  button_title: string;
  link_text: string;
  link_url: string;
  link_button_title: string;
  ativo: boolean;
  modo: string;
  flow: Flow | null;
  aguarda_proximo_post: boolean;
  created_at: string;
};

type Contact = {
  igsid: string;
  username: string | null;
  first_name: string | null;
  rule_id: number | null;
  current_step: string | null;
  awaiting: string | null;
  awaiting_step: string | null;
  phone: string | null;
  feedback: string | null;
  tags: string[];
  loops: number;
  last_interaction_at: string | null;
};

type IncomingComment = {
  comment_id: string;
  text: string;
  from_id: string | null;
  from_username: string | null;
  media_id: string | null;
  timestamp?: string | null;
  /** Comentário feito durante uma live (campo live_comments do webhook). */
  live?: boolean;
};

async function getConfig(): Promise<Cfg> {
  const { data, error } = await db.from("ig_config").select("*").eq("id", 1).single();
  if (error) throw error;
  return data as Cfg;
}

function norm(s: string): string {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9#@]+/g, " ").trim();
}

function matchKeyword(text: string, keywords: string[]): string | null {
  const t = ` ${norm(text)} `;
  for (const k of keywords) {
    const nk = norm(k);
    if (nk && t.includes(` ${nk} `)) return k;
  }
  return null;
}

const clip = (s: string, n: number) => Array.from(s).slice(0, n).join("");

async function graph(
  cfg: Cfg,
  path: string,
  opts: { method?: string; body?: unknown; params?: Record<string, string> } = {},
) {
  const url = new URL(`https://graph.instagram.com/${cfg.graph_version}/${path}`);
  for (const [k, v] of Object.entries(opts.params ?? {})) url.searchParams.set(k, v);
  url.searchParams.set("access_token", cfg.access_token ?? "");
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${res.status} ${JSON.stringify(json?.error ?? json)}`);
  // Guarda o id de toda DM enviada pela API: o eco que não estiver na lista foi escrito pelo time no app.
  if (opts.method === "POST" && path.endsWith("/messages") && typeof json?.message_id === "string") {
    const { error } = await db.from("ig_sent_mids").insert({ mid: json.message_id });
    if (error && error.code !== "23505") console.warn("registro de envio falhou", error.message);
  }
  return json;
}

function safeEqual(a: string, b: string) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmacHex(secret: string, data: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function validSignature(raw: string, header: string | null, secret: string) {
  if (!header?.startsWith("sha256=")) return false;
  return safeEqual(await hmacHex(secret, raw), header.slice(7));
}

const pick = <T>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

async function activeRules(): Promise<Rule[]> {
  const { data, error } = await db.from("ig_rules").select("*").eq("ativo", true).order("id");
  if (error) throw error;
  return (data ?? []) as Rule[];
}

async function ruleById(id: number): Promise<Rule | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const { data } = await db.from("ig_rules").select("*").eq("id", id).maybeSingle();
  return (data as Rule) ?? null;
}

function findRule(rules: Rule[], c: IncomingComment): { rule: Rule; keyword: string } | null {
  // Comentário de live só aciona regras de live; as de post nunca disparam numa live.
  const ordered = c.live
    ? rules.filter((r) => r.media_id === LIVE)
    : [
      ...rules.filter((r) => r.media_id && r.media_id === c.media_id),
      ...rules.filter((r) => !r.media_id && !r.aguarda_proximo_post),
    ];
  for (const rule of ordered) {
    const kw = matchKeyword(c.text, rule.keywords);
    if (kw) return { rule, keyword: kw };
  }
  return null;
}

async function getContact(igsid: string): Promise<Contact | null> {
  const { data } = await db.from("ig_contacts").select("*").eq("igsid", igsid).maybeSingle();
  return (data as Contact) ?? null;
}

async function upsertContact(igsid: string, patch: Partial<Contact>) {
  const { data, error } = await db.from("ig_contacts")
    .upsert({ igsid, ...patch, updated_at: new Date().toISOString() }, { onConflict: "igsid" })
    .select("*").single();
  if (error) throw error;
  return data as Contact;
}

async function ensureName(cfg: Cfg, c: Contact): Promise<Contact> {
  if (c.first_name) return c;
  try {
    const p = await graph(cfg, c.igsid, { params: { fields: "name,username" } });
    const first = (p?.name ?? "").trim().split(/\s+/)[0] || null;
    return await upsertContact(c.igsid, { first_name: first ? clip(first, 60) : null, username: c.username ?? p?.username ?? null });
  } catch (e) {
    console.warn("perfil indisponível", String(e).slice(0, 200));
    return c;
  }
}

async function addTag(igsid: string, tag: string) {
  const c = await getContact(igsid);
  if (!c) return;
  const tags = new Set(c.tags ?? []);
  tags.add(tag);
  await upsertContact(igsid, { tags: [...tags] });
}

function fill(text: string, c: Contact | null) {
  const nome = c?.first_name || "Desbravador";
  return text.replace(/\{\s*(primeiro_nome|primeiro nome|nome)\s*\}/gi, nome);
}

async function linkFor(cfg: Cfg, igsid: string, ruleId: number, step: string, mi: number, bi: number) {
  const base = `${igsid}|${ruleId}|${step}|${mi}|${bi}`;
  const k = (await hmacHex(cfg.cron_secret, base)).slice(0, 20);
  const q = new URLSearchParams({ c: igsid, r: String(ruleId), s: step, m: String(mi), b: String(bi), k });
  return `${FUNC_URL}/r?${q}`;
}

async function buildMessage(cfg: Cfg, rule: Rule, stepId: string, mi: number, msg: Msg, c: Contact | null, igsid: string | null) {
  const text = fill(msg.text, c);
  if (!msg.buttons?.length) return { text: clip(text, 1000) };
  const buttons = [];
  for (let bi = 0; bi < msg.buttons.length && bi < 3; bi++) {
    const b = msg.buttons[bi];
    if (b.type === "postback") {
      buttons.push({ type: "postback", title: clip(b.title, 20), payload: `F:${rule.id}:${b.next}` });
    } else {
      const url = igsid ? await linkFor(cfg, igsid, rule.id, stepId, mi, bi) : b.url;
      buttons.push({ type: "web_url", url, title: clip(b.title, 20) });
    }
  }
  return {
    attachment: { type: "template", payload: { template_type: "button", text: clip(text, 640), buttons } },
  };
}

function plainFallback(msg: Msg, c: Contact | null) {
  const links = (msg.buttons ?? []).filter((b) => b.type === "url").map((b: any) => `${b.title}: ${b.url}`);
  return { text: clip([fill(msg.text, c), ...links].join("\n\n"), 1000) };
}

async function sendMsg(cfg: Cfg, recipient: Record<string, string>, message: unknown, fallback: unknown) {
  try {
    await graph(cfg, `${cfg.ig_user_id}/messages`, { method: "POST", body: { recipient, message } });
  } catch (e) {
    console.warn("mensagem recusada, tentando texto simples:", String(e).slice(0, 300));
    await graph(cfg, `${cfg.ig_user_id}/messages`, { method: "POST", body: { recipient, message: fallback } });
  }
}

async function runStep(cfg: Cfg, rule: Rule, stepId: string, igsid: string, trigger: "usuario" | "agendado") {
  const flow = rule.flow!;
  if (!Object.prototype.hasOwnProperty.call(flow.steps, stepId)) throw new Error("passo inexistente");
  const step = flow.steps[stepId];
  let c = await getContact(igsid) ?? await upsertContact(igsid, { rule_id: rule.id });
  c = await ensureName(cfg, c);

  if (trigger === "usuario") {
    await db.from("ig_scheduled").update({ done_at: new Date().toISOString(), result: "cancelado" })
      .eq("igsid", igsid).is("done_at", null);
  }

  for (let mi = 0; mi < step.messages.length; mi++) {
    const m = step.messages[mi];
    // A mídia chega antes do texto (o Instagram não junta anexo e botões na mesma mensagem).
    const midia = midiaOk(m.video) ? { type: "video", url: m.video } : midiaOk(m.image) ? { type: "image", url: m.image } : null;
    if (midia) {
      try {
        await graph(cfg, `${cfg.ig_user_id}/messages`, {
          method: "POST", body: { recipient: { id: igsid }, message: { attachment: { type: midia.type, payload: { url: midia.url } } } },
        });
      } catch (e) { console.error("mídia recusada", String(e).slice(0, 300)); }
    }
    if (!(m.text ?? "").trim() && !m.buttons?.length) continue;
    await sendMsg(cfg, { id: igsid }, await buildMessage(cfg, rule, stepId, mi, m, c, igsid), plainFallback(m, c));
  }
  if (step.tag) await addTag(igsid, step.tag);

  const patch: Partial<Contact> = { rule_id: rule.id, current_step: stepId };
  if (step.await) {
    patch.awaiting = step.await.field;
    patch.awaiting_step = stepId;
  } else {
    patch.awaiting = null;
    patch.awaiting_step = null;
  }
  if (step.then) {
    const loops = (c.loops ?? 0) + (step.then.max_loops ? 1 : 0);
    if (!step.then.max_loops || loops <= step.then.max_loops) {
      await db.from("ig_scheduled").insert({
        igsid, rule_id: rule.id, step: step.then.step,
        run_at: new Date(Date.now() + step.then.delay_minutes * 60_000).toISOString(),
      });
      if (step.then.max_loops) patch.loops = loops;
    }
  }
  await upsertContact(igsid, patch);
  await db.from("ig_leads").update({ status: `passo:${stepId}` }).eq("ig_scoped_id", igsid).eq("rule_id", rule.id);
}

async function processComment(cfg: Cfg, rules: Rule[], c: IncomingComment, source: string) {
  if (!c.comment_id || !c.text) return "ignorado";
  const own =
    (c.from_id && cfg.ig_user_id && c.from_id === cfg.ig_user_id) ||
    (c.from_username && cfg.ig_username && c.from_username.toLowerCase() === cfg.ig_username.toLowerCase());
  if (own) return "proprio_perfil";

  const hit = findRule(rules, c);
  if (!hit) return "sem_palavra";
  if (c.timestamp && new Date(c.timestamp) < new Date(hit.rule.created_at)) return "anterior_a_regra";
  if (c.timestamp && Date.now() - new Date(c.timestamp).getTime() > 7 * 86400_000) return "fora_da_janela";

  const claim = await db.from("ig_events").insert({ comment_id: String(c.comment_id).slice(0, 64), source });
  if (claim.error) {
    if (claim.error.code === "23505") return "duplicado";
    throw claim.error;
  }

  const rule = hit.rule;
  let status = "dm_enviada";
  let erro: string | null = null;
  try {
    if (rule.flow) {
      const start = rule.flow.steps[rule.flow.start];
      const m = start.messages[0];
      await sendMsg(cfg, { comment_id: c.comment_id },
        await buildMessage(cfg, rule, rule.flow.start, 0, m, null, null), plainFallback(m, null));
      if (c.from_id) {
        const existing = await getContact(c.from_id);
        await upsertContact(c.from_id, {
          username: c.from_username ?? existing?.username ?? null, rule_id: rule.id,
          current_step: rule.flow.start, awaiting: null, awaiting_step: null, loops: 0,
        });
      }
    } else {
      await graph(cfg, `${cfg.ig_user_id}/messages`, {
        method: "POST",
        body: {
          recipient: { comment_id: c.comment_id },
          message: { text: clip(`${rule.dm_text}\n\n${rule.link_text}\n${rule.link_url}`, 1000) },
        },
      });
      status = "link_enviado";
    }
  } catch (e) {
    status = "erro";
    erro = String(e).slice(0, 500);
  }

  // Comentário de live não aceita resposta pública pela API: só a DM.
  if (rule.public_replies?.length && !c.live) {
    try {
      await graph(cfg, `${c.comment_id}/replies`, { method: "POST", params: { message: pick(rule.public_replies) } });
    } catch (e) {
      console.warn("resposta pública falhou:", String(e).slice(0, 300));
    }
  }

  await db.from("ig_leads").insert({
    ig_scoped_id: c.from_id ?? "desconhecido", username: c.from_username, rule_id: rule.id,
    keyword: hit.keyword, media_id: c.media_id, comment_id: c.comment_id,
    comment_text: (c.live ? `[live] ${c.text}` : c.text).slice(0, 1000), status, erro,
    link_sent_at: status === "link_enviado" ? new Date().toISOString() : null,
  });
  await db.from("ig_events").update({ result: status }).eq("comment_id", c.comment_id);
  return status;
}

async function processMessaging(cfg: Cfg, rules: Rule[], ev: any) {
  const sender = ev?.sender?.id;
  if (ev?.message?.is_echo) {
    const ai = await getAiCfg(db);
    if (ai?.ativo) await registrarEco(db, ev);
    return;
  }
  if (typeof sender !== "string" || !/^\d{3,40}$/.test(sender) || sender === cfg.ig_user_id) return;
  if (!ev?.postback && !ev?.message) return;

  await upsertContact(sender, { last_interaction_at: new Date().toISOString() });

  const payload: string | undefined = ev?.postback?.payload ?? ev?.message?.quick_reply?.payload;
  if (typeof payload === "string" && payload.startsWith("F:")) {
    const [, rid, stepId] = payload.split(":");
    const rule = await ruleById(Number(rid));
    if (rule?.flow && rule.ativo && Object.prototype.hasOwnProperty.call(rule.flow.steps, stepId ?? "")) {
      await runStep(cfg, rule, stepId, sender, "usuario");
    }
    return;
  }
  if (typeof payload === "string" && payload.startsWith("IGR:")) return;

  const text: string = typeof ev?.message?.text === "string" ? ev.message.text : "";
  const contact = await getContact(sender);

  if (contact?.awaiting && text) {
    const rule = contact.rule_id ? await ruleById(contact.rule_id) : null;
    const step = rule?.flow?.steps[contact.awaiting_step ?? ""];
    if (contact.awaiting === "telefone") {
      await upsertContact(sender, { phone: text.slice(0, 60), awaiting: null, awaiting_step: null });
      await addTag(sender, "PEDIU CONTATO");
      const hookUrl = rule?.flow?.phone_webhook?.url;
      let hookOk = false;
      try { const u = new URL(hookUrl ?? ""); hookOk = u.protocol === "https:" && ALLOWED_WEBHOOK_HOSTS.has(u.hostname); } catch { hookOk = false; }
      if (step?.await?.send_webhook && hookOk && rule?.flow?.phone_webhook?.url) {
        const c2 = await getContact(sender);
        try {
          const res = await fetch(rule.flow.phone_webhook.url, {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(8000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              nome: c2?.first_name ?? "", name: c2?.first_name ?? "",
              instagram: c2?.username ? `@${c2.username}` : "", username: c2?.username ?? "",
              telefone: text.replace(/[^\d+]/g, "").slice(0, 20), phone: text.replace(/[^\d+]/g, "").slice(0, 20),
              telefone_digitado: text.slice(0, 60),
              origem: `Instagram - ${rule.nome}`, source: "instagram", tags: c2?.tags ?? [],
            }),
          });
          console.log("webhook telefone", res.status);
        } catch (e) { console.error("webhook telefone falhou", String(e).slice(0, 200)); }
      }
    } else {
      await upsertContact(sender, { feedback: text.slice(0, 2000), awaiting: null, awaiting_step: null });
    }
    if (step?.await?.reply) {
      await sendMsg(cfg, { id: sender }, { text: fill(step.await.reply, contact) }, { text: fill(step.await.reply, contact) });
    }
    return;
  }

  // Texto digitado logo depois da primeira DM de uma automação vale como clique no botão dela,
  // mas só se a pessoa entrou nessa automação nas últimas 24h. Depois disso, a conversa é nova (vai para o Assistente).
  let fluxoRecente = false;
  if (contact?.rule_id && text) {
    const { data: lead } = await db.from("ig_leads").select("created_at").eq("ig_scoped_id", sender).eq("rule_id", contact.rule_id)
      .gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString()).limit(1).maybeSingle();
    fluxoRecente = !!lead;
  }
  if (contact?.rule_id && text && fluxoRecente) {
    const rule = await ruleById(contact.rule_id);
    const flow = rule?.flow;
    if (rule && rule.ativo && flow && contact.current_step === flow.start) {
      const first = flow.steps[flow.start].messages[0].buttons?.find((b) => b.type === "postback") as any;
      if (first?.next) { await runStep(cfg, rule, first.next, sender, "usuario"); return; }
    }
  }

  if (ev?.message?.reply_to?.story && text) {
    for (const rule of rules) {
      if (!rule.flow?.story_reply) continue;
      const kw = matchKeyword(text, rule.keywords);
      if (!kw) continue;
      await upsertContact(sender, { rule_id: rule.id, loops: 0 });
      await runStep(cfg, rule, rule.flow.start, sender, "usuario");
      await db.from("ig_leads").insert({
        ig_scoped_id: sender, rule_id: rule.id, keyword: kw, comment_text: `[story] ${text.slice(0, 900)}`,
        status: `passo:${rule.flow.start}`,
      });
      return;
    }
  }

  // Nenhuma automação tratou esta DM: vai para o Assistente de Direct (se estiver ligado).
  const ai = await getAiCfg(db);
  const conteudo = ai?.ativo ? textoDaMensagem(ev) : "";
  if (ai && conteudo) await enfileirar(db, ai, sender, conteudo, typeof ev?.message?.mid === "string" ? ev.message.mid : null);
}

async function runScheduled(cfg: Cfg) {
  const { data } = await db.from("ig_scheduled").select("*").is("done_at", null)
    .lte("run_at", new Date().toISOString()).order("run_at").limit(50);
  let n = 0;
  for (const job of data ?? []) {
    const { data: claimed } = await db.from("ig_scheduled").update({ done_at: new Date().toISOString(), result: "executando" })
      .eq("id", job.id).is("done_at", null).select("id");
    if (!claimed?.length) continue;
    let result = "ok";
    try {
      const c = await getContact(job.igsid);
      const last = c?.last_interaction_at ? new Date(c.last_interaction_at).getTime() : 0;
      if (Date.now() - last > 23.5 * 3600_000) {
        result = "fora_da_janela_24h";
      } else {
        const rule = await ruleById(job.rule_id);
        if (!rule?.flow || !rule.ativo) result = "regra_inativa";
        else await runStep(cfg, rule, job.step, job.igsid, "agendado");
      }
    } catch (e) {
      result = `erro: ${String(e).slice(0, 300)}`;
    }
    await db.from("ig_scheduled").update({ result }).eq("id", job.id);
    n++;
  }
  return n;
}

async function handleWebhook(req: Request, url: URL) {
  const cfg = await getConfig();

  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" &&
      safeEqual(url.searchParams.get("hub.verify_token") ?? "", cfg.verify_token);
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    return ok && /^[A-Za-z0-9_\-]{1,200}$/.test(challenge)
      ? new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } })
      : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  if (Number(req.headers.get("content-length") ?? "0") > 512 * 1024) return new Response("too large", { status: 413 });
  const raw = await req.text();
  if (raw.length > 512 * 1024) return new Response("too large", { status: 413 });
  if (!cfg.app_secret || !(await validSignature(raw, req.headers.get("x-hub-signature-256"), cfg.app_secret))) {
    return new Response("invalid signature", { status: 401 });
  }

  let body: any;
  try { body = JSON.parse(raw); } catch { return new Response("bad request", { status: 400 }); }
  const work = (async () => {
    await db.from("ig_webhook_log").insert({ body });
    if (!cfg.access_token) return;
    const rules = await activeRules();
    for (const entry of (Array.isArray(body?.entry) ? body.entry : []).slice(0, 50)) {
      for (const ch of (Array.isArray(entry?.changes) ? entry.changes : []).slice(0, 100)) {
        if (ch?.field !== "comments" && ch?.field !== "live_comments") continue;
        const v = ch.value ?? {};
        try {
          const r = await processComment(cfg, rules, {
            comment_id: v.id, text: typeof v.text === "string" ? v.text : "", from_id: v.from?.id ?? null,
            from_username: v.from?.username ?? null, media_id: v.media?.id ?? null,
            timestamp: entry?.time ? new Date(entry.time * (entry.time > 1e12 ? 1 : 1000)).toISOString() : null,
            live: ch.field === "live_comments",
          }, ch.field === "live_comments" ? "webhook_live" : "webhook");
          console.log("comentário", r);
        } catch (e) { console.error("erro no comentário", String(e).slice(0, 300)); }
      }
      for (const ev of (Array.isArray(entry?.messaging) ? entry.messaging : []).slice(0, 100)) {
        try { await processMessaging(cfg, rules, ev); } catch (e) { console.error("erro na mensagem", String(e).slice(0, 300)); }
      }
    }
  })();
  // @ts-ignore EdgeRuntime existe no runtime do Supabase
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work); else await work;
  return new Response("EVENT_RECEIVED", { status: 200 });
}

async function handlePoll(req: Request) {
  const cfg = await getConfig();
  if (!safeEqual(req.headers.get("x-cron-secret") ?? "", cfg.cron_secret)) return new Response("forbidden", { status: 403 });
  if (!cfg.access_token || !cfg.ig_user_id) return Response.json({ skipped: true });

  const agendados = await runScheduled(cfg);
  let assistente: Record<string, number> = {};
  try {
    assistente = await rodarAssistente(db, async (igsid, texto) => {
      const r = await graph(cfg, `${cfg.ig_user_id}/messages`, { method: "POST", body: { recipient: { id: igsid }, message: { text: texto } } });
      return typeof r?.message_id === "string" ? r.message_id : null;
    }, async (igsid) => {
      let c = await getContact(igsid) ?? await upsertContact(igsid, {});
      c = await ensureName(cfg, c);
      return { nome: c.first_name, username: c.username, tags: c.tags ?? [] };
    });
  } catch (e) { console.error("assistente", String(e).slice(0, 300)); }
  if (!cfg.polling_enabled) return Response.json({ agendados, assistente });

  // Regras de live só funcionam pelo webhook (a live não fica na lista de posts).
  const rules = (await activeRules()).filter((r) => r.media_id !== LIVE);
  if (!rules.length) return Response.json({ agendados, skipped: "sem regras ativas" });

  const waiting = rules.filter((r) => r.aguarda_proximo_post && !r.media_id);
  if (waiting.length) {
    const recent = await graph(cfg, `${cfg.ig_user_id}/media`, { params: { fields: "id,timestamp,permalink", limit: "5" } });
    for (const r of waiting) {
      const posts = (recent?.data ?? []).filter((m: any) => new Date(m.timestamp) > new Date(r.created_at))
        .sort((a: any, b: any) => +new Date(a.timestamp) - +new Date(b.timestamp));
      if (posts[0]) {
        await db.from("ig_rules").update({ media_id: posts[0].id, aguarda_proximo_post: false }).eq("id", r.id);
        r.media_id = posts[0].id;
        r.aguarda_proximo_post = false;
      }
    }
  }

  const mediaIds = new Set<string>(rules.filter((r) => r.media_id).map((r) => r.media_id!));
  if (rules.some((r) => !r.media_id && !r.aguarda_proximo_post)) {
    const recent = await graph(cfg, `${cfg.ig_user_id}/media`, {
      params: { fields: "id,timestamp", limit: String(cfg.polling_recent_media) },
    });
    for (const m of recent?.data ?? []) mediaIds.add(m.id);
  }

  const results: Record<string, number> = {};
  for (const mediaId of mediaIds) {
    let comments: any;
    try {
      comments = await graph(cfg, `${mediaId}/comments`, {
        params: { fields: "id,text,timestamp,username,from", limit: "50" },
      });
    } catch (e) { console.error("comentários do post", String(e).slice(0, 200)); continue; }
    for (const c of comments?.data ?? []) {
      try {
        const r = await processComment(cfg, rules, {
          comment_id: c.id, text: c.text ?? "", from_id: c.from?.id ?? null,
          from_username: c.from?.username ?? c.username ?? null, media_id: mediaId, timestamp: c.timestamp,
        }, "consulta");
        results[r] = (results[r] ?? 0) + 1;
      } catch (e) { console.error("erro no comentário", String(e).slice(0, 200)); }
    }
  }
  await db.from("ig_config").update({ last_poll_at: new Date().toISOString() }).eq("id", 1);
  return Response.json({ agendados, assistente, posts: mediaIds.size, results });
}

async function handleRedirect(url: URL) {
  const cfg = await getConfig();
  const c = url.searchParams.get("c") ?? "", r = url.searchParams.get("r") ?? "", s = url.searchParams.get("s") ?? "";
  const m = url.searchParams.get("m") ?? "", b = url.searchParams.get("b") ?? "", k = url.searchParams.get("k") ?? "";
  if ([c, r, s, m, b, k].some((x) => x.length > 64)) return new Response("link inválido", { status: 400 });
  const expected = (await hmacHex(cfg.cron_secret, `${c}|${r}|${s}|${m}|${b}`)).slice(0, 20);
  if (!safeEqual(k, expected)) return new Response("link inválido", { status: 400 });
  const rule = await ruleById(Number(r));
  const step = rule?.flow && Object.prototype.hasOwnProperty.call(rule.flow.steps, s) ? rule.flow.steps[s] : undefined;
  const btn = step?.messages[Number(m)]?.buttons?.[Number(b)];
  if (!btn || btn.type !== "url" || !/^https:\/\//.test(btn.url)) return new Response("link inválido", { status: 404 });
  if (btn.tag) {
    try { await addTag(c, btn.tag); } catch (e) { console.warn("tag falhou", String(e).slice(0, 200)); }
  }
  return new Response(null, { status: 302, headers: { Location: btn.url, "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" } });
}

async function handleRefresh(req: Request) {
  const cfg = await getConfig();
  if (!safeEqual(req.headers.get("x-cron-secret") ?? "", cfg.cron_secret)) return new Response("forbidden", { status: 403 });
  if (!cfg.access_token) return Response.json({ skipped: "sem token" });

  const out: Record<string, unknown> = {};
  if (!cfg.ig_user_id || !cfg.ig_username) {
    const me = await graph(cfg, "me", { params: { fields: "user_id,username" } });
    await db.from("ig_config").update({ ig_user_id: me.user_id, ig_username: me.username }).eq("id", 1);
    out.conta = me.username;
  }
  try {
    const u = new URL("https://graph.instagram.com/refresh_access_token");
    u.searchParams.set("grant_type", "ig_refresh_token");
    u.searchParams.set("access_token", cfg.access_token);
    const res = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(10000) });
    const j = await res.json();
    if (!res.ok) throw new Error(`refresh ${res.status}`);
    await db.from("ig_config").update({
      access_token: j.access_token,
      token_expires_at: new Date(Date.now() + (j.expires_in ?? 5184000) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", 1);
    out.token = "renovado";
  } catch (e) {
    out.token = "não renovado";
    console.error("refresh", String(e).slice(0, 200));
  }
  await db.from("ig_webhook_log").delete().lt("received_at", new Date(Date.now() - 7 * 86400_000).toISOString());
  await db.from("ig_sent_mids").delete().lt("at", new Date(Date.now() - 7 * 86400_000).toISOString());
  await db.from("ig_admin_audit").delete().lt("at", new Date(Date.now() - 365 * 86400_000).toISOString());
  return Response.json(out);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.split("/").filter(Boolean).pop();
  try {
    switch (route) {
      case "webhook": return await handleWebhook(req, url);
      case "poll": return await handlePoll(req);
      case "refresh": return await handleRefresh(req);
      case "r": return await handleRedirect(url);
      default: return new Response("not found", { status: 404 });
    }
  } catch (e) {
    console.error("erro inesperado", String(e).slice(0, 300));
    return new Response("erro interno", { status: 500 });
  }
});
