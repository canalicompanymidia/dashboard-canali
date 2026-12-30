-- E-mail Marketing — parte 8: automações.
--
-- em_automacoes          o fluxo: gatilhos + passos (árvore em jsonb)
-- em_automacao_gatilhos  índice dos gatilhos das automações ligadas (ensaio ou ativa)
-- em_eventos             fila do que aconteceu com um contato e interessa a alguma automação
-- em_execucoes           um contato dentro de uma automação: em que passo está e quando anda
-- em_execucao_log        cada passo executado (base das métricas e do modo ensaio)
--
-- Status da automação:
--   inativa  não reage a nada
--   ensaio   reage e percorre o fluxo, mas só REGISTRA o que faria
--            (não envia e-mail, não chama webhook, não altera o contato)
--   ativa    executa de verdade

create table if not exists public.em_automacoes (
  id bigint generated always as identity primary key,
  nome text not null,
  status text not null default 'inativa' check (status in ('inativa', 'ensaio', 'ativa')),
  gatilhos jsonb not null default '[]',
  passos jsonb not null default '[]',
  observacao text not null default '',
  ac_id bigint unique,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.em_automacoes enable row level security;

create table if not exists public.em_automacao_gatilhos (
  automacao_id bigint not null references public.em_automacoes (id) on delete cascade,
  tipo text not null check (tipo in ('tag', 'lista', 'campo')),
  alvo bigint not null,
  primary key (automacao_id, tipo, alvo)
);
alter table public.em_automacao_gatilhos enable row level security;
create index if not exists em_automacao_gatilhos_alvo_idx on public.em_automacao_gatilhos (tipo, alvo);

create table if not exists public.em_eventos (
  id bigint generated always as identity primary key,
  tipo text not null,
  contato_id bigint not null references public.em_contatos (id) on delete cascade,
  alvo bigint not null,
  em timestamptz not null default now()
);
alter table public.em_eventos enable row level security;

create table if not exists public.em_execucoes (
  id bigint generated always as identity primary key,
  automacao_id bigint not null references public.em_automacoes (id) on delete cascade,
  contato_id bigint not null references public.em_contatos (id) on delete cascade,
  passo text,
  status text not null default 'ativa' check (status in ('ativa', 'concluida', 'encerrada', 'erro')),
  ensaio boolean not null default false,
  proxima_em timestamptz not null default now(),
  espera_desde timestamptz,
  passos_feitos int not null default 0,
  erro text,
  entrou_em timestamptz not null default now(),
  terminou_em timestamptz
);
alter table public.em_execucoes enable row level security;
create index if not exists em_execucoes_fila_idx on public.em_execucoes (proxima_em) where status = 'ativa';
create index if not exists em_execucoes_contato_idx on public.em_execucoes (automacao_id, contato_id);

create table if not exists public.em_execucao_log (
  id bigint generated always as identity primary key,
  execucao_id bigint not null references public.em_execucoes (id) on delete cascade,
  automacao_id bigint not null,
  passo text not null,
  acao text not null,
  detalhe text not null default '',
  em timestamptz not null default now()
);
alter table public.em_execucao_log enable row level security;
create index if not exists em_execucao_log_passo_idx on public.em_execucao_log (automacao_id, passo);
create index if not exists em_execucao_log_execucao_idx on public.em_execucao_log (execucao_id);

alter table public.em_envios add column if not exists automacao_id bigint references public.em_automacoes (id) on delete set null;
alter table public.em_envios add column if not exists passo text;
create index if not exists em_envios_automacao_idx on public.em_envios (automacao_id, passo);

-- Eventos: só nascem quando alguma automação ligada escuta aquele alvo.
create or replace function public.em_evento_tag() returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from em_automacao_gatilhos g where g.tipo = 'tag' and g.alvo = new.tag_id) then
    insert into em_eventos (tipo, contato_id, alvo) values ('tag', new.contato_id, new.tag_id);
  end if;
  return null;
end $$;
drop trigger if exists em_evento_tag on public.em_contato_tag;
create trigger em_evento_tag after insert on public.em_contato_tag for each row execute function public.em_evento_tag();

create or replace function public.em_evento_lista() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 1 and (tg_op = 'INSERT' or old.status <> 1)
     and exists (select 1 from em_automacao_gatilhos g where g.tipo = 'lista' and g.alvo = new.lista_id) then
    insert into em_eventos (tipo, contato_id, alvo) values ('lista', new.contato_id, new.lista_id);
  end if;
  return null;
end $$;
drop trigger if exists em_evento_lista on public.em_contato_lista;
create trigger em_evento_lista after insert or update of status on public.em_contato_lista for each row execute function public.em_evento_lista();

create or replace function public.em_evento_campo() returns trigger language plpgsql set search_path = public as $$
begin
  insert into em_eventos (tipo, contato_id, alvo)
  select distinct 'campo', new.id, g.alvo from em_automacao_gatilhos g
  where g.tipo = 'campo' and (old.campos->>(g.alvo::text)) is distinct from (new.campos->>(g.alvo::text));
  return null;
end $$;
drop trigger if exists em_evento_campo on public.em_contatos;
create trigger em_evento_campo after update of campos on public.em_contatos for each row
  when (old.campos is distinct from new.campos) execute function public.em_evento_campo();

-- O contato satisfaz as condições (mesmo formato dos segmentos)?
create or replace function public.em_contato_corresponde(p_contato bigint, def jsonb)
returns boolean language plpgsql stable security invoker set search_path = public as $$
declare r boolean;
begin
  execute 'select exists (select 1 from em_contatos c where c.id = $1 and ' || em_segmento_where(def) || ')' into r using p_contato;
  return r;
end $$;

-- Métricas: contatos por situação e quantos passaram por cada passo.
create or replace function public.em_automacao_resumo(p_id bigint)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'ativas', (select count(*) from em_execucoes where automacao_id = p_id and status = 'ativa'),
    'concluidas', (select count(*) from em_execucoes where automacao_id = p_id and status = 'concluida'),
    'encerradas', (select count(*) from em_execucoes where automacao_id = p_id and status in ('encerrada', 'erro')),
    'total', (select count(*) from em_execucoes where automacao_id = p_id),
    'passos', coalesce((select jsonb_object_agg(passo, n) from (
        select passo, count(distinct execucao_id) n from em_execucao_log where automacao_id = p_id group by passo) s), '{}'::jsonb),
    'parados', coalesce((select jsonb_object_agg(passo, n) from (
        select passo, count(*) n from em_execucoes where automacao_id = p_id and status = 'ativa' and passo is not null group by passo) s), '{}'::jsonb),
    'emails', coalesce((select jsonb_object_agg(passo, jsonb_build_object('enviados', enviados, 'abertos', abertos, 'clicados', clicados)) from (
        select passo, count(*) filter (where status = 'enviado') enviados, count(*) filter (where aberto_em is not null) abertos,
               count(*) filter (where clicado_em is not null) clicados
        from em_envios where automacao_id = p_id and passo is not null group by passo) s), '{}'::jsonb));
$$;

create or replace function public.em_automacoes_resumo()
returns table (automacao_id bigint, ativas bigint, total bigint)
language sql stable security invoker set search_path = public as $$
  select automacao_id, count(*) filter (where status = 'ativa'), count(*) from em_execucoes group by 1;
$$;

revoke all on function public.em_contato_corresponde(bigint, jsonb), public.em_automacao_resumo(bigint), public.em_automacoes_resumo() from public, anon, authenticated;
grant execute on function public.em_contato_corresponde(bigint, jsonb), public.em_automacao_resumo(bigint), public.em_automacoes_resumo() to service_role;
revoke all on function public.em_evento_tag(), public.em_evento_lista(), public.em_evento_campo() from public, anon, authenticated;
