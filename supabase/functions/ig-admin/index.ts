// Painel de automações do Instagram — API administrativa.
// Segurança: sessão Supabase válida + MFA (aal2) + e-mail na lista ig_painel_acesso + colaborador ativo,
// validação estrita (zod), rate limit por usuário, CORS restrito, auditoria e erros genéricos.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { z } from "npm:zod@3.23.8";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ALLOWED_ORIGINS = new Set([
  "https://automacoes.hubcanalicompany.app",
  "https://canali-automacoes.vercel.app",
]);
const ALLOWED_WEBHOOK_HOSTS = new Set(["functions-api.clint.digital"]);
const MAX_BODY = 256 * 1024;
const RATE_LIMIT_PER_MIN = 90;
// Marcador gravado em ig_rules.media_id para regras que valem só em lives.
const LIVE = "LIVE";

// ---------- respostas ----------
function cors(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Headers"] = "authorization, content-type, apikey, x-client-info";
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Max-Age"] = "600";
  }
  return h;
}
const json = (origin: string | null, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

class HttpError extends Error {
  constructor(public status: number, public publicMsg: string, public issues?: unknown) { super(publicMsg); }
}

// ---------- validação ----------
const chars = (max: number) => (s: string) => Array.from(s).length <= max;
const Txt = (min: number, max: number) =>
  z.string().trim().min(min).refine(chars(max), { message: `máximo ${max} caracteres` })
    .refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), { message: "caracteres inválidos" });
const StepId = z.string().regex(/^[a-z0-9_]{1,32}$/, "use letras minúsculas, números e _")
  .refine((s) => !["__proto__", "constructor", "prototype"].includes(s), { message: "nome reservado" });
const HttpsUrl = z.string().trim().max(2000).url().refine((u) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && !x.username && !x.password;
  } catch { return false; }
}, { message: "precisa ser um link https válido" });
const Tag = z.string().trim().min(1).max(40).regex(/^[\p{L}\p{N} _\-]+$/u, "etiqueta inválida");

const Button = z.discriminatedUnion("type", [
  z.object({ type: z.literal("postback"), title: Txt(1, 20), next: StepId }).strict(),
  z.object({ type: z.literal("url"), title: Txt(1, 20), url: HttpsUrl, tag: Tag.optional() }).strict(),
]);
// Mídia: só links do bucket público ig-media (enviados pelo próprio painel).
const MEDIA_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/ig-media/`;
const MediaUrl = (ext: RegExp) => z.string().max(400).refine((u) => u.startsWith(MEDIA_PREFIX) && /^[a-f0-9-]{36}\.[a-z0-9]{3,4}$/.test(u.slice(MEDIA_PREFIX.length)) && ext.test(u), { message: "arquivo inválido" });
const Msg = z.object({
  text: z.string().trim().refine(chars(640), { message: "máximo 640 caracteres" })
    .refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), { message: "caracteres inválidos" }),
  buttons: z.array(Button).max(3).optional(),
  image: MediaUrl(/\.(jpg|png)$/).optional(),
  video: MediaUrl(/\.(mp4|mov)$/).optional(),
}).strict().superRefine((m, ctx) => {
  if (m.image && m.video) ctx.addIssue({ code: "custom", path: ["video"], message: "use imagem ou vídeo, não os dois" });
  if (!m.text && !m.image && !m.video) ctx.addIssue({ code: "custom", path: ["text"], message: "escreva o texto da mensagem" });
  if (!m.text && m.buttons?.length) ctx.addIssue({ code: "custom", path: ["text"], message: "mensagem com botão precisa de texto" });
});
const Step = z.object({
  messages: z.array(Msg).min(1).max(10),
  then: z.object({
    delay_minutes: z.number().int().min(1).max(10080),
    step: StepId,
    max_loops: z.number().int().min(0).max(10).optional(),
  }).strict().optional(),
  await: z.object({
    field: z.enum(["telefone", "feedback"]),
    send_webhook: z.boolean().optional(),
    reply: Txt(1, 640).optional(),
  }).strict().optional(),
  tag: Tag.optional(),
}).strict();
const Flow = z.object({
  start: StepId,
  steps: z.record(StepId, Step).refine((s) => Object.keys(s).length >= 1 && Object.keys(s).length <= 30, "entre 1 e 30 etapas"),
  story_reply: z.boolean().optional(),
  phone_webhook: z.object({
    url: HttpsUrl.refine((u) => ALLOWED_WEBHOOK_HOSTS.has(new URL(u).hostname), { message: "destino não permitido" }),
    method: z.literal("POST").optional(),
  }).strict().nullable().optional(),
}).strict().superRefine((f, ctx) => {
  const ids = new Set(Object.keys(f.steps));
  if (!ids.has(f.start)) ctx.addIssue({ code: "custom", path: ["start"], message: "etapa inicial não existe" });
  const first = f.steps[f.start];
  if (first) {
    if (first.messages.some((m) => m.image || m.video)) {
      ctx.addIssue({ code: "custom", path: ["steps", f.start, "messages"], message: "a primeira etapa não pode ter imagem nem vídeo (regra da Meta)" });
    }
    if (first.messages.length !== 1) {
      ctx.addIssue({ code: "custom", path: ["steps", f.start, "messages"], message: "a primeira etapa só pode ter 1 mensagem (regra da Meta)" });
    }
    if (first.then || first.await) {
      ctx.addIssue({ code: "custom", path: ["steps", f.start], message: "a primeira etapa não pode ter espera nem aguardar resposta" });
    }
  }
  for (const [id, st] of Object.entries(f.steps)) {
    st.messages.forEach((m, mi) => m.buttons?.forEach((b, bi) => {
      if (b.type === "postback" && !ids.has(b.next)) {
        ctx.addIssue({ code: "custom", path: ["steps", id, "messages", mi, "buttons", bi, "next"], message: "etapa de destino não existe" });
      }
    }));
    if (st.then && !ids.has(st.then.step)) {
      ctx.addIssue({ code: "custom", path: ["steps", id, "then", "step"], message: "etapa de destino não existe" });
    }
  }
});

const Destino = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("proximo_post") }).strict(),
  z.object({ tipo: z.literal("post"), media_id: z.string().regex(/^\d{5,30}$/) }).strict(),
  z.object({ tipo: z.literal("todos") }).strict(),
  z.object({ tipo: z.literal("live") }).strict(),
]);
const RuleInput = z.object({
  nome: Txt(1, 80),
  keywords: z.array(Txt(1, 40)).min(1).max(10),
  public_replies: z.array(Txt(1, 300)).max(5),
  destino: Destino,
  flow: Flow,
}).strict();

const RuleId = z.number().int().positive();
const Igsid = z.string().regex(/^\d{3,40}$/);
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("me") }).strict(),
  z.object({ action: z.literal("status") }).strict(),
  z.object({ action: z.literal("list_rules") }).strict(),
  z.object({ action: z.literal("get_rule"), id: RuleId }).strict(),
  z.object({ action: z.literal("create_rule"), rule: RuleInput }).strict(),
  z.object({ action: z.literal("update_rule"), id: RuleId, rule: RuleInput }).strict(),
  z.object({ action: z.literal("set_active"), id: RuleId, ativo: z.boolean() }).strict(),
  z.object({ action: z.literal("duplicate_rule"), id: RuleId }).strict(),
  z.object({ action: z.literal("delete_rule"), id: RuleId, confirm_nome: z.string().max(80) }).strict(),
  z.object({ action: z.literal("list_media") }).strict(),
  z.object({
    action: z.literal("list_leads"),
    rule_id: RuleId.optional(),
    page: z.number().int().min(0).max(10000).default(0),
  }).strict(),
  z.object({ action: z.literal("export_leads"), rule_id: RuleId.optional() }).strict(),
  z.object({ action: z.literal("audit") }).strict(),
  z.object({ action: z.literal("image_upload_url"), mime: z.enum(["image/jpeg", "image/png"]), size: z.number().int().min(1).max(8 * 1024 * 1024) }).strict(),
  z.object({ action: z.literal("video_upload_url"), mime: z.enum(["video/mp4", "video/quicktime"]), size: z.number().int().min(1).max(25 * 1024 * 1024) }).strict(),
  // Assistente de Direct
  z.object({ action: z.literal("ai_get") }).strict(),
  z.object({
    action: z.literal("ai_save"),
    ativo: z.boolean(),
    oferta_momento: z.string().max(8000).refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), "caracteres inválidos"),
    instrucoes_extras: z.string().max(4000).refine((s) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(s), "caracteres inválidos"),
    teto_diario_brl: z.number().min(0).max(500),
  }).strict(),
  z.object({
    action: z.literal("ai_list"),
    filtro: z.enum(["humano", "todas"]).default("humano"),
    page: z.number().int().min(0).max(10000).default(0),
  }).strict(),
  z.object({ action: z.literal("ai_get_conv"), igsid: Igsid }).strict(),
  z.object({ action: z.literal("ai_set"), igsid: Igsid, op: z.enum(["resolver", "devolver_ia", "pausar"]) }).strict(),
]);

// ---------- autenticação e autorização ----------
function decodeClaims(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1] ?? "";
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
}

type Ctx = { userId: string; email: string; requestId: string; nome?: string };

async function authorize(req: Request, requestId: string, precheck = false): Promise<Ctx & { autorizado?: boolean }> {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || token.length > 4096) throw new HttpError(401, "Sessão expirada. Entre novamente.");

  // Valida a sessão no servidor de autenticação (assinatura, expiração, revogação)
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user?.email) throw new HttpError(401, "Sessão expirada. Entre novamente.");
  const claims = decodeClaims(token);
  if (claims.sub !== data.user.id) throw new HttpError(401, "Sessão expirada. Entre novamente.");
  if (!precheck && claims.aal !== "aal2") throw new HttpError(403, "Confirme o código do autenticador para continuar.");

  const email = data.user.email.toLowerCase();
  const [{ data: painel }, { data: colab }] = await Promise.all([
    db.from("ig_painel_acesso").select("ativo").eq("email", email).maybeSingle(),
    db.from("colaboradores_autorizados").select("ativo, nome").ilike("email", email).maybeSingle(),
  ]);
  const autorizado = !!painel?.ativo && !!colab?.ativo;
  // Pré-checagem (antes das 2 etapas): só responde se ESTE usuário pode usar o painel. Nenhum dado é exposto.
  if (precheck) return { userId: data.user.id, email, requestId, autorizado };
  if (!autorizado) throw new HttpError(403, "Acesso não autorizado.");

  const { data: ok, error: rlErr } = await db.rpc("ig_admin_hit", { p_user: data.user.id, p_limit: RATE_LIMIT_PER_MIN });
  if (rlErr) throw rlErr;
  if (!ok) throw new HttpError(429, "Muitas ações em pouco tempo. Aguarde um minuto.");

  const nome = typeof colab?.nome === "string" ? colab.nome.trim().slice(0, 120) : "";
  return { userId: data.user.id, email, requestId, nome };
}

async function audit(ctx: Ctx, action: string, ok: boolean, rule_id?: number | null, detail?: string) {
  await db.from("ig_admin_audit").insert({
    user_email: ctx.email, action, rule_id: rule_id ?? null, request_id: ctx.requestId, ok,
    detail: detail ? detail.slice(0, 300) : null,
  });
}

// ---------- Instagram ----------
async function igConfig() {
  const { data, error } = await db.from("ig_config").select("ig_user_id, ig_username, access_token, token_expires_at, graph_version, last_poll_at").eq("id", 1).single();
  if (error) throw error;
  return data;
}
async function graph(path: string, params: Record<string, string>) {
  const cfg = await igConfig();
  if (!cfg.access_token) throw new HttpError(409, "Instagram não conectado.");
  const url = new URL(`https://graph.instagram.com/${cfg.graph_version}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", cfg.access_token);
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`graph ${res.status}`);
  return await res.json();
}

// ---------- regras ----------
const RULE_FIELDS = "id, nome, media_id, aguarda_proximo_post, keywords, public_replies, ativo, flow, created_at";

function destinoOf(r: any) {
  if (r.media_id === LIVE) return { tipo: "live" };
  if (r.aguarda_proximo_post && !r.media_id) return { tipo: "proximo_post" };
  if (r.media_id) return { tipo: "post", media_id: r.media_id };
  return { tipo: "todos" };
}
function publicRule(r: any) {
  return {
    id: r.id, nome: r.nome, ativo: r.ativo, keywords: r.keywords, public_replies: r.public_replies,
    destino: destinoOf(r), media_id: r.media_id === LIVE ? null : r.media_id, flow: r.flow, created_at: r.created_at,
  };
}

async function toRow(input: z.infer<typeof RuleInput>) {
  if (input.destino.tipo === "post") {
    // garante que o post é da conta conectada (o token só enxerga posts próprios)
    try { await graph(input.destino.media_id, { fields: "id" }); }
    catch { throw new HttpError(400, "Post não encontrado nesta conta."); }
  }
  if (input.flow.phone_webhook && !Object.values(input.flow.steps).some((s) => s.await?.send_webhook)) {
    input.flow.phone_webhook = null;
  }
  return {
    nome: input.nome,
    keywords: input.keywords,
    // Em live a API não aceita resposta pública: só a DM vale.
    public_replies: input.destino.tipo === "live" ? [] : input.public_replies,
    media_id: input.destino.tipo === "post" ? input.destino.media_id : input.destino.tipo === "live" ? LIVE : null,
    aguarda_proximo_post: input.destino.tipo === "proximo_post",
    flow: input.flow,
    modo: "botao", dm_text: "-", link_text: "-", link_url: "https://example.invalid",
  };
}

// ---------- leads / CSV ----------
function csvSafe(v: unknown) {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // evita injeção de fórmulas no Excel/Sheets
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function fmtDate(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Bahia", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(iso)).replace(",", "");
}
async function leadsWithContacts(rule_id: number | undefined, from: number, to: number) {
  let q = db.from("ig_leads").select("id, created_at, username, keyword, comment_text, status, ig_scoped_id, rule_id", { count: "exact" })
    .order("created_at", { ascending: false }).range(from, to);
  if (rule_id) q = q.eq("rule_id", rule_id);
  const { data, error, count } = await q;
  if (error) throw error;
  const ids = [...new Set((data ?? []).map((l) => l.ig_scoped_id))];
  const contacts = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data: cs } = await db.from("ig_contacts").select("igsid, first_name, username, phone, tags, feedback, current_step").in("igsid", ids.slice(i, i + 300));
    for (const c of cs ?? []) contacts.set(c.igsid, c);
  }
  const { data: rules } = await db.from("ig_rules").select("id, nome");
  const names = new Map((rules ?? []).map((r) => [r.id, r.nome]));
  const rows = (data ?? []).map((l) => {
    const c = contacts.get(l.ig_scoped_id);
    return {
      data: l.created_at, nome: c?.first_name ?? "", username: l.username ?? c?.username ?? "",
      whatsapp: c?.phone ?? "", palavra: l.keyword ?? "", automacao: names.get(l.rule_id) ?? "",
      comentario: l.comment_text ?? "", etapa: c?.current_step ?? l.status ?? "", etiquetas: c?.tags ?? [],
      feedback: c?.feedback ?? "",
    };
  });
  return { rows, count: count ?? 0 };
}

// ---------- ações ----------
async function handle(ctx: Ctx, a: z.infer<typeof Action>) {
  switch (a.action) {
    case "me":
      return { email: ctx.email, nome: ctx.nome ?? "" };

    case "status": {
      const cfg = await igConfig();
      const since = new Date(Date.now() - 86400_000).toISOString();
      const { count: hooks } = await db.from("ig_webhook_log").select("id", { count: "exact", head: true }).gte("received_at", since);
      return {
        conta: cfg.ig_username, conectado: !!cfg.access_token, token_expira_em: cfg.token_expires_at,
        ultima_leitura: cfg.last_poll_at, avisos_meta_24h: hooks ?? 0,
      };
    }

    case "list_rules": {
      const { data, error } = await db.from("ig_rules").select(RULE_FIELDS).order("id", { ascending: false });
      if (error) throw error;
      const { data: counts } = await db.rpc("ig_leads_por_regra");
      const m = new Map((counts ?? []).map((c: any) => [c.rule_id, c.total]));
      return { rules: (data ?? []).map((r) => ({ ...publicRule(r), leads: m.get(r.id) ?? 0, flow: undefined })) };
    }

    case "get_rule": {
      const { data } = await db.from("ig_rules").select(RULE_FIELDS).eq("id", a.id).maybeSingle();
      if (!data) throw new HttpError(404, "Automação não encontrada.");
      return { rule: publicRule(data) };
    }

    case "create_rule": {
      const row = await toRow(a.rule);
      const { data, error } = await db.from("ig_rules").insert({ ...row, ativo: false }).select("id").single();
      if (error) throw error;
      await audit(ctx, "create_rule", true, data.id, a.rule.nome);
      return { id: data.id };
    }

    case "update_rule": {
      const { data: cur } = await db.from("ig_rules").select("id, media_id, aguarda_proximo_post").eq("id", a.id).maybeSingle();
      if (!cur) throw new HttpError(404, "Automação não encontrada.");
      const row = await toRow(a.rule);
      // "próximo post" já preso a um post: mantém o post escolhido
      if (a.rule.destino.tipo === "proximo_post" && cur.media_id && cur.media_id !== LIVE && !cur.aguarda_proximo_post) {
        row.media_id = cur.media_id;
        row.aguarda_proximo_post = false;
      }
      const { error } = await db.from("ig_rules").update(row).eq("id", a.id);
      if (error) throw error;
      await audit(ctx, "update_rule", true, a.id, a.rule.nome);
      return { ok: true };
    }

    case "set_active": {
      const { data, error } = await db.from("ig_rules").update({ ativo: a.ativo }).eq("id", a.id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new HttpError(404, "Automação não encontrada.");
      await audit(ctx, a.ativo ? "ativar" : "desativar", true, a.id);
      return { ok: true };
    }

    case "duplicate_rule": {
      const { data: r } = await db.from("ig_rules").select("*").eq("id", a.id).maybeSingle();
      if (!r) throw new HttpError(404, "Automação não encontrada.");
      // Cópia de uma regra de live continua sendo de live; as outras aguardam o próximo post.
      const live = r.media_id === LIVE;
      const copy = {
        nome: Array.from(`${r.nome} (cópia)`).slice(0, 80).join(""), keywords: r.keywords, public_replies: r.public_replies,
        media_id: live ? LIVE : null, aguarda_proximo_post: !live, flow: r.flow, modo: r.modo, dm_text: r.dm_text,
        link_text: r.link_text, link_url: r.link_url, ativo: false,
      };
      const { data, error } = await db.from("ig_rules").insert(copy).select("id").single();
      if (error) throw error;
      await audit(ctx, "duplicate_rule", true, data.id, `origem ${a.id}`);
      return { id: data.id };
    }

    case "delete_rule": {
      const { data: r } = await db.from("ig_rules").select("id, nome, ativo").eq("id", a.id).maybeSingle();
      if (!r) throw new HttpError(404, "Automação não encontrada.");
      if (r.ativo) throw new HttpError(409, "Pause a automação antes de excluir.");
      if (a.confirm_nome.trim() !== r.nome) throw new HttpError(400, "Digite o nome exato da automação para confirmar.");
      await db.from("ig_scheduled").delete().eq("rule_id", a.id);
      const { error } = await db.from("ig_rules").delete().eq("id", a.id);
      if (error) throw error;
      await audit(ctx, "delete_rule", true, a.id, r.nome);
      return { ok: true };
    }

    case "list_media": {
      const cfg = await igConfig();
      const res = await graph(`${cfg.ig_user_id}/media`, {
        fields: "id,caption,media_type,permalink,thumbnail_url,media_url,timestamp", limit: "12",
      });
      const safeImg = (u?: string) => {
        try {
          const h = new URL(u ?? "").hostname;
          return /(^|\.)cdninstagram\.com$|(^|\.)fbcdn\.net$/.test(h) ? u : null;
        } catch { return null; }
      };
      return {
        media: (res?.data ?? []).map((m: any) => ({
          id: String(m.id), tipo: m.media_type, legenda: Array.from(String(m.caption ?? "")).slice(0, 140).join(""),
          link: typeof m.permalink === "string" && m.permalink.startsWith("https://www.instagram.com/") ? m.permalink : null,
          imagem: safeImg(m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url), data: m.timestamp,
        })),
      };
    }

    case "list_leads": {
      const size = 50;
      const { rows, count } = await leadsWithContacts(a.rule_id, a.page * size, a.page * size + size - 1);
      return { leads: rows, total: count, page: a.page, page_size: size };
    }

    case "export_leads": {
      const { rows } = await leadsWithContacts(a.rule_id, 0, 49999);
      const header = ["Data", "Nome", "Username", "WhatsApp", "Palavra-chave", "Automação", "Comentário", "Etapa", "Etiquetas", "Feedback"];
      const lines = [header.join(";")];
      for (const r of rows) {
        lines.push([
          fmtDate(r.data), r.nome, r.username ? `@${r.username}` : "", r.whatsapp, r.palavra, r.automacao,
          r.comentario, r.etapa, r.etiquetas.join(", "), r.feedback,
        ].map(csvSafe).join(";"));
      }
      await audit(ctx, "export_leads", true, a.rule_id ?? null, `${rows.length} linhas`);
      return { csv: "﻿" + lines.join("\r\n"), linhas: rows.length };
    }

    case "image_upload_url":
    case "video_upload_url": {
      const ext = ({ "image/jpeg": "jpg", "image/png": "png", "video/mp4": "mp4", "video/quicktime": "mov" } as Record<string, string>)[a.mime];
      const path = `${crypto.randomUUID()}.${ext}`;
      const { data, error } = await db.storage.from("ig-media").createSignedUploadUrl(path);
      if (error || !data?.signedUrl) throw new HttpError(502, "Não foi possível preparar o envio. Tente de novo.");
      await audit(ctx, a.action, true, null, `${path} (${Math.round(a.size / 1024)} KB)`);
      return { upload_url: data.signedUrl, public_url: MEDIA_PREFIX + path };
    }

    case "ai_get": {
      const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const [{ data: cfg }, { data: uso }, humano, pend] = await Promise.all([
        db.from("ig_ai_config").select("ativo, oferta_momento, instrucoes_extras, teto_diario_brl, max_respostas, espera_segundos, pausa_humano_horas, modelo_economico, modelo_forte, updated_at").eq("id", 1).single(),
        db.from("ig_ai_usage").select("custo_brl, chamadas").eq("dia", hoje).maybeSingle(),
        db.from("ig_ai_conversations").select("igsid", { count: "exact", head: true }).eq("precisa_humano", true),
        db.from("ig_ai_conversations").select("igsid", { count: "exact", head: true }).not("pendente_desde", "is", null).eq("status", "ia"),
      ]);
      return {
        config: cfg, gasto_hoje: Number(uso?.custo_brl ?? 0), chamadas_hoje: uso?.chamadas ?? 0,
        precisa_humano: humano.count ?? 0, na_fila: pend.count ?? 0, chave_configurada: !!Deno.env.get("ANTHROPIC_API_KEY"),
      };
    }

    case "ai_save": {
      const { error } = await db.from("ig_ai_config").update({
        ativo: a.ativo, oferta_momento: a.oferta_momento.trim(), instrucoes_extras: a.instrucoes_extras.trim(),
        teto_diario_brl: Math.round(a.teto_diario_brl * 100) / 100, updated_at: new Date().toISOString(),
      }).eq("id", 1);
      if (error) throw error;
      await audit(ctx, a.ativo ? "assistente_ligado" : "assistente_desligado", true, null, `teto R$${a.teto_diario_brl}`);
      return { ok: true };
    }

    case "ai_list": {
      const size = 50;
      let q = db.from("ig_ai_conversations")
        .select("igsid, status, precisa_humano, motivo, quente, respostas_ia, ultima_msg_usuario_at, updated_at", { count: "exact" })
        .order("updated_at", { ascending: false }).range(a.page * size, a.page * size + size - 1);
      if (a.filtro === "humano") q = q.eq("precisa_humano", true);
      const { data, count, error } = await q;
      if (error) throw error;
      const ids = (data ?? []).map((c) => c.igsid);
      const [{ data: contatos }, { data: ultimas }] = await Promise.all([
        ids.length ? db.from("ig_contacts").select("igsid, first_name, username").in("igsid", ids) : Promise.resolve({ data: [] as any[] }),
        ids.length ? db.from("ig_ai_messages").select("igsid, papel, texto, at").in("igsid", ids).order("at", { ascending: false }).limit(500) : Promise.resolve({ data: [] as any[] }),
      ]);
      const cm = new Map((contatos ?? []).map((c: any) => [c.igsid, c]));
      const um = new Map<string, any>();
      for (const m of ultimas ?? []) if (!um.has(m.igsid)) um.set(m.igsid, m);
      return {
        conversas: (data ?? []).map((c) => {
          const ct: any = cm.get(c.igsid) ?? {};
          const u = um.get(c.igsid);
          return {
            igsid: c.igsid, nome: ct.first_name ?? "", username: ct.username ?? "", status: c.status,
            precisa_humano: c.precisa_humano, motivo: c.motivo ?? "", quente: c.quente, respostas_ia: c.respostas_ia,
            ultima: u ? { papel: u.papel, texto: Array.from(String(u.texto)).slice(0, 160).join(""), at: u.at } : null,
            atualizado: c.updated_at,
          };
        }),
        total: count ?? 0, page: a.page, page_size: size,
      };
    }

    case "ai_get_conv": {
      const { data, error } = await db.from("ig_ai_messages").select("papel, texto, at, modelo, custo_brl")
        .eq("igsid", a.igsid).order("at", { ascending: false }).limit(100);
      if (error) throw error;
      return { mensagens: (data ?? []).reverse() };
    }

    case "ai_set": {
      const agora = new Date().toISOString();
      const patch = a.op === "resolver" ? { precisa_humano: false, motivo: null, updated_at: agora }
        : a.op === "devolver_ia" ? { status: "ia", precisa_humano: false, motivo: null, respostas_ia: 0, humano_ultimo_at: null, updated_at: agora }
        : { status: "pausada", precisa_humano: false, pendente_desde: null, updated_at: agora };
      const { data, error } = await db.from("ig_ai_conversations").update(patch).eq("igsid", a.igsid).select("igsid").maybeSingle();
      if (error) throw error;
      if (!data) throw new HttpError(404, "Conversa não encontrada.");
      await audit(ctx, `assistente_${a.op}`, true, null, a.igsid);
      return { ok: true };
    }

    case "audit": {
      const { data } = await db.from("ig_admin_audit").select("at, user_email, action, rule_id, ok, detail")
        .order("at", { ascending: false }).limit(100);
      return { eventos: data ?? [] };
    }
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  const requestId = crypto.randomUUID();
  if (req.method !== "POST") return json(origin, 405, { error: "Método não permitido." });
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return json(origin, 403, { error: "Origem não permitida." });
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return json(origin, 415, { error: "Formato inválido." });

  let ctx: Ctx | null = null;
  try {
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > MAX_BODY) throw new HttpError(413, "Conteúdo grande demais.");
    const raw = await req.text();
    if (raw.length > MAX_BODY) throw new HttpError(413, "Conteúdo grande demais.");

    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new HttpError(400, "Formato inválido."); }

    if (raw.length < 100 && (body as any)?.action === "precheck" && Object.keys(body as object).length === 1) {
      const pc = await authorize(req, requestId, true);
      return json(origin, 200, { autorizado: pc.autorizado });
    }

    ctx = await authorize(req, requestId);
    const parsed = Action.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 20).map((i) => ({ campo: i.path.join("."), problema: i.message }));
      throw new HttpError(400, "Dados inválidos.", issues);
    }
    const result = await handle(ctx, parsed.data);
    return json(origin, 200, result);
  } catch (e) {
    if (e instanceof HttpError) {
      if (ctx && e.status >= 400 && e.status !== 429) {
        try { await audit(ctx, "erro", false, null, `${e.status} ${e.publicMsg}`); } catch { /* ignore */ }
      }
      return json(origin, e.status, { error: e.publicMsg, issues: e.issues, requestId });
    }
    console.error(JSON.stringify({ requestId, event: "unexpected_error", msg: String((e as Error)?.message ?? e).slice(0, 300) }));
    return json(origin, 500, { error: "Não foi possível concluir. Tente de novo.", requestId });
  }
});
