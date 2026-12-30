-- E-mail Marketing — parte 13: modelos de e-mail salvos pela equipe.
create table if not exists public.em_modelos (
  id bigint generated always as identity primary key,
  nome text not null,
  html text not null default '',
  blocos jsonb,
  criado_por text not null default '',
  criado_em timestamptz not null default now()
);
alter table public.em_modelos enable row level security;
revoke all on table public.em_modelos from anon, authenticated;
