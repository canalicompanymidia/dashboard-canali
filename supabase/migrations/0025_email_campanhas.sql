-- E-mail Marketing — parte 6: campanhas, fila de envio e rastreamento.
--
-- em_campanhas  a campanha (e-mail, destinatários, cronograma)
-- em_envios     um registro por destinatário: fila → enviado | falha
-- em_cliques    cada clique em link
--
-- Quem recebe: ativo (status 1) em pelo menos uma das listas da campanha,
-- dentro do segmento (se houver) e fora dos bloqueios.

create table if not exists public.em_campanhas (
  id bigint generated always as identity primary key,
  nome text not null,
  assunto text not null default '',
  pre_cabecalho text not null default '',
  remetente_nome text not null default 'Cassio Canali',
  remetente_email text not null default 'contato@cassiocanali.com.br',
  responder_para text not null default '',
  html text not null default '',
  listas bigint[] not null default '{}',
  segmento_id bigint references public.em_segmentos (id) on delete set null,
  status text not null default 'rascunho' check (status in ('rascunho', 'agendada', 'enviando', 'pausada', 'enviada', 'cancelada')),
  agendada_para timestamptz,
  iniciada_em timestamptz,
  concluida_em timestamptz,
  destinatarios int not null default 0,
  erro text,
  criado_por text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.em_campanhas enable row level security;

create table if not exists public.em_envios (
  id bigint generated always as identity primary key,
  campanha_id bigint references public.em_campanhas (id) on delete cascade,
  contato_id bigint references public.em_contatos (id) on delete set null,
  email text not null,
  status text not null default 'fila' check (status in ('fila', 'enviado', 'falha')),
  provedor_id text,
  erro text,
  enviado_em timestamptz,
  aberto_em timestamptz,
  aberturas int not null default 0,
  clicado_em timestamptz,
  cliques int not null default 0,
  devolvido_em timestamptz,
  reclamou_em timestamptz,
  descadastrou_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (campanha_id, email)
);
alter table public.em_envios enable row level security;
create index if not exists em_envios_fila_idx on public.em_envios (campanha_id, status);
create index if not exists em_envios_provedor_idx on public.em_envios (provedor_id);
create index if not exists em_envios_contato_idx on public.em_envios (contato_id);
create index if not exists em_envios_enviado_idx on public.em_envios (enviado_em);

create table if not exists public.em_cliques (
  id bigint generated always as identity primary key,
  envio_id bigint not null references public.em_envios (id) on delete cascade,
  url text not null,
  em timestamptz not null default now()
);
alter table public.em_cliques enable row level security;
create index if not exists em_cliques_envio_idx on public.em_cliques (envio_id);

-- Ids de quem recebe, para as listas e o segmento dados.
create or replace function public.em_destinatarios(p_listas bigint[], p_segmento bigint)
returns table (contato_id bigint, email text)
language plpgsql stable security invoker set search_path = public as $$
declare filtro text := 'true'; def jsonb;
begin
  if p_segmento is not null then
    select definicao into def from em_segmentos where id = p_segmento;
    if def is null then raise exception 'segmento não encontrado'; end if;
    filtro := em_segmento_where(def);
  end if;
  return query execute
    'select c.id, c.email from em_contatos c
     where exists (select 1 from em_contato_lista cl where cl.contato_id = c.id and cl.status = 1 and cl.lista_id = any($1))
       and not exists (select 1 from em_bloqueios b where b.email = c.email)
       and ' || filtro
    using coalesce(p_listas, '{}');
end $$;

create or replace function public.em_destinatarios_contar(p_listas bigint[], p_segmento bigint)
returns bigint language sql stable security invoker set search_path = public as $$
  select count(*) from em_destinatarios(p_listas, p_segmento);
$$;

-- Monta a fila da campanha e muda o status para "enviando".
create or replace function public.em_campanha_enfileirar(p_id bigint)
returns int language plpgsql security invoker set search_path = public as $$
declare k em_campanhas; n int;
begin
  select * into k from em_campanhas where id = p_id for update;
  if k.id is null then raise exception 'campanha não encontrada'; end if;
  if k.status not in ('rascunho', 'agendada') then return k.destinatarios; end if;
  insert into em_envios (campanha_id, contato_id, email)
  select p_id, d.contato_id, d.email from em_destinatarios(k.listas, k.segmento_id) d
  on conflict (campanha_id, email) do nothing;
  select count(*) into n from em_envios where campanha_id = p_id;
  update em_campanhas set status = 'enviando', destinatarios = n, iniciada_em = now(), erro = null, atualizado_em = now() where id = p_id;
  return n;
end $$;

-- Abertura e clique: guardam o primeiro momento e somam; atualizam o contato.
create or replace function public.em_registrar_abertura(p_envio bigint)
returns void language sql security invoker set search_path = public as $$
  with e as (
    update em_envios set aberturas = aberturas + 1, aberto_em = coalesce(aberto_em, now()) where id = p_envio returning contato_id
  )
  update em_contatos c set ultima_abertura_em = now() from e where c.id = e.contato_id;
$$;

create or replace function public.em_registrar_clique(p_envio bigint, p_url text)
returns void language sql security invoker set search_path = public as $$
  with e as (
    update em_envios set cliques = cliques + 1, clicado_em = coalesce(clicado_em, now()),
                         aberturas = greatest(aberturas, 1), aberto_em = coalesce(aberto_em, now())
    where id = p_envio returning id, contato_id
  ), k as (
    insert into em_cliques (envio_id, url) select id, left(p_url, 2000) from e
  )
  update em_contatos c set ultimo_clique_em = now(), ultima_abertura_em = coalesce(c.ultima_abertura_em, now())
  from e where c.id = e.contato_id;
$$;

-- Descadastro pelo link do e-mail: sai das listas daquela campanha.
create or replace function public.em_descadastrar(p_envio bigint)
returns void language plpgsql security invoker set search_path = public as $$
declare v em_envios; listas bigint[];
begin
  update em_envios set descadastrou_em = coalesce(descadastrou_em, now()) where id = p_envio returning * into v;
  if v.id is null or v.contato_id is null then return; end if;
  select k.listas into listas from em_campanhas k where k.id = v.campanha_id;
  update em_contato_lista set status = 2, cancelado_em = now()
  where contato_id = v.contato_id and status in (0, 1) and (listas is null or lista_id = any(listas));
end $$;

-- Devolução definitiva (bounce) ou reclamação de spam: nunca mais recebe.
create or replace function public.em_registrar_rejeicao(p_provedor_id text, p_tipo text)
returns boolean language plpgsql security invoker set search_path = public as $$
declare v em_envios;
begin
  select * into v from em_envios where provedor_id = p_provedor_id limit 1;
  if v.id is null then return false; end if;
  if p_tipo = 'reclamacao' then
    update em_envios set reclamou_em = coalesce(reclamou_em, now()) where id = v.id;
  else
    update em_envios set devolvido_em = coalesce(devolvido_em, now()) where id = v.id;
  end if;
  insert into em_bloqueios (email, motivo, origem)
  values (v.email, case p_tipo when 'reclamacao' then 'reclamação' else 'bounce' end, 'hub') on conflict (email) do nothing;
  update em_contato_lista set status = case p_tipo when 'reclamacao' then 2 else 3 end, cancelado_em = now()
  where contato_id = v.contato_id and status in (0, 1);
  return true;
end $$;

create or replace function public.em_campanha_resumo(p_id bigint)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'fila', count(*) filter (where status = 'fila'),
    'enviados', count(*) filter (where status = 'enviado'),
    'falhas', count(*) filter (where status = 'falha'),
    'abertos', count(*) filter (where aberto_em is not null),
    'clicados', count(*) filter (where clicado_em is not null),
    'devolvidos', count(*) filter (where devolvido_em is not null),
    'reclamacoes', count(*) filter (where reclamou_em is not null),
    'descadastros', count(*) filter (where descadastrou_em is not null))
  from em_envios where campanha_id = p_id;
$$;

create or replace function public.em_campanha_links(p_id bigint)
returns table (url text, cliques bigint, pessoas bigint)
language sql stable security invoker set search_path = public as $$
  select k.url, count(*), count(distinct k.envio_id)
  from em_cliques k join em_envios e on e.id = k.envio_id
  where e.campanha_id = p_id group by k.url order by 2 desc limit 50;
$$;

revoke all on function public.em_destinatarios(bigint[], bigint), public.em_destinatarios_contar(bigint[], bigint),
  public.em_campanha_enfileirar(bigint), public.em_registrar_abertura(bigint), public.em_registrar_clique(bigint, text),
  public.em_descadastrar(bigint), public.em_registrar_rejeicao(text, text), public.em_campanha_resumo(bigint),
  public.em_campanha_links(bigint) from public, anon, authenticated;
grant execute on function public.em_destinatarios(bigint[], bigint), public.em_destinatarios_contar(bigint[], bigint),
  public.em_campanha_enfileirar(bigint), public.em_registrar_abertura(bigint), public.em_registrar_clique(bigint, text),
  public.em_descadastrar(bigint), public.em_registrar_rejeicao(text, text), public.em_campanha_resumo(bigint),
  public.em_campanha_links(bigint) to service_role;
