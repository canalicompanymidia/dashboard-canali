-- E-mail Marketing — parte 10: integrações.
--
-- em_api_chaves        chaves da API de entrada (só o hash fica guardado)
-- em_webhooks          webhooks de saída (ex.: retorno para a Hotmart)
-- em_webhook_entregas  histórico das chamadas
-- em_planilhas         planilhas do Google sincronizadas de hora em hora
--
-- Webhook tem os mesmos três estados das automações: inativo, ensaio
-- (só registra o que enviaria) e ativo.

create table if not exists public.em_api_chaves (
  id bigint generated always as identity primary key,
  nome text not null,
  prefixo text not null,
  hash text not null unique,
  ativo boolean not null default true,
  criado_por text not null default '',
  criado_em timestamptz not null default now(),
  ultimo_uso timestamptz
);
alter table public.em_api_chaves enable row level security;

create table if not exists public.em_webhooks (
  id bigint generated always as identity primary key,
  nome text not null,
  url text not null,
  eventos text[] not null default '{subscribe}',
  lista_id bigint references public.em_listas (id) on delete cascade,
  status text not null default 'inativo' check (status in ('inativo', 'ensaio', 'ativo')),
  ac_id bigint unique,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.em_webhooks enable row level security;

create table if not exists public.em_webhook_entregas (
  id bigint generated always as identity primary key,
  webhook_id bigint not null references public.em_webhooks (id) on delete cascade,
  contato_id bigint,
  evento text not null,
  ensaio boolean not null default false,
  ok boolean not null default false,
  resposta text not null default '',
  em timestamptz not null default now()
);
alter table public.em_webhook_entregas enable row level security;
create index if not exists em_webhook_entregas_idx on public.em_webhook_entregas (webhook_id, id desc);

create table if not exists public.em_planilhas (
  id bigint generated always as identity primary key,
  nome text not null,
  planilha_id text not null,
  aba text not null default '',
  listas bigint[] not null default '{}',
  tags bigint[] not null default '{}',
  atualizar boolean not null default true,
  ativo boolean not null default true,
  linhas_lidas int not null default 0,
  sincronizado_em timestamptz,
  resultado jsonb,
  erro text,
  criado_em timestamptz not null default now()
);
alter table public.em_planilhas enable row level security;

-- Inscrição e cancelamento também avisam os webhooks ligados.
create or replace function public.em_evento_lista() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 1 and (tg_op = 'INSERT' or old.status <> 1) then
    if exists (select 1 from em_automacao_gatilhos g where g.tipo = 'lista' and g.alvo in (new.lista_id, 0)) then
      insert into em_eventos (tipo, contato_id, alvo) values ('lista', new.contato_id, new.lista_id);
    end if;
    if exists (select 1 from em_webhooks w where w.status <> 'inativo' and 'subscribe' = any(w.eventos) and (w.lista_id is null or w.lista_id = new.lista_id)) then
      insert into em_eventos (tipo, contato_id, alvo) values ('wh_subscribe', new.contato_id, new.lista_id);
    end if;
  elsif tg_op = 'UPDATE' and new.status = 2 and old.status <> 2
     and exists (select 1 from em_webhooks w where w.status <> 'inativo' and 'unsubscribe' = any(w.eventos) and (w.lista_id is null or w.lista_id = new.lista_id)) then
    insert into em_eventos (tipo, contato_id, alvo) values ('wh_unsubscribe', new.contato_id, new.lista_id);
  end if;
  return null;
end $$;
