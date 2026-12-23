-- Painel de Webinários: uma linha por live (<funil>_<AAAA-MM-DD>).
-- Os campos ficam em `dados` (jsonb), no mesmo formato do painel antigo,
-- para as rotinas poderem gravar só o que mudou (dados = dados || {...}).
-- RLS ligado e sem políticas: só o service_role lê e grava.
create table if not exists public.webinarios (
  id text primary key check (id ~ '^(sellerup|high-ticket|loja-pronta)_\d{4}-\d{2}-\d{2}$'),
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.webinarios enable row level security;
revoke all on public.webinarios from anon, authenticated;
