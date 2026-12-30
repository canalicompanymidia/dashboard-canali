-- E-mail Marketing (substitui a ActiveCampaign) — parte 1: a base.
-- Contatos, listas, tags, campos e bloqueios. Tudo com RLS ligado e SEM
-- políticas: só o service_role lê e grava, depois de conferir o colaborador.

-- Contato: e-mail único, sempre em minúsculas. Campos personalizados em
-- `campos` (jsonb: {"<id do campo>": "valor"}). `ac_id` liga ao contato na
-- ActiveCampaign enquanto as duas ferramentas convivem.
create table if not exists public.em_contatos (
  id bigint generated always as identity primary key,
  email text not null check (email = lower(email)),
  nome text not null default '',
  sobrenome text not null default '',
  telefone text not null default '',
  campos jsonb not null default '{}'::jsonb,
  ac_id bigint unique,
  ultima_abertura_em timestamptz,
  ultimo_clique_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists em_contatos_email_idx on public.em_contatos (email);
create index if not exists em_contatos_criado_idx on public.em_contatos (criado_em desc);

create table if not exists public.em_listas (
  id bigint generated always as identity primary key,
  nome text not null,
  descricao text not null default '',
  url text not null default '',
  lembrete text not null default '',
  ac_id bigint unique,
  criado_em timestamptz not null default now()
);

-- Status é POR LISTA, como na ActiveCampaign:
-- 0 não confirmado · 1 ativo · 2 inscrição cancelada · 3 devolvido.
create table if not exists public.em_contato_lista (
  contato_id bigint not null references public.em_contatos (id) on delete cascade,
  lista_id bigint not null references public.em_listas (id) on delete cascade,
  status smallint not null default 1 check (status between 0 and 3),
  inscrito_em timestamptz not null default now(),
  cancelado_em timestamptz,
  origem text not null default '',
  primary key (contato_id, lista_id)
);
create index if not exists em_contato_lista_lista_idx on public.em_contato_lista (lista_id, status);

create table if not exists public.em_tags (
  id bigint generated always as identity primary key,
  nome text not null,
  descricao text not null default '',
  ac_id bigint unique,
  criado_em timestamptz not null default now()
);
create unique index if not exists em_tags_nome_idx on public.em_tags (lower(nome));

create table if not exists public.em_contato_tag (
  contato_id bigint not null references public.em_contatos (id) on delete cascade,
  tag_id bigint not null references public.em_tags (id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (contato_id, tag_id)
);
create index if not exists em_contato_tag_tag_idx on public.em_contato_tag (tag_id);

-- tipo: texto · texto_longo · data · data_hora · lista · multipla · unica · caixa · oculto
create table if not exists public.em_campos (
  id bigint generated always as identity primary key,
  nome text not null,
  tipo text not null default 'texto',
  variavel text not null,
  opcoes jsonb not null default '[]'::jsonb,
  ordem int not null default 0,
  ac_id bigint unique,
  criado_em timestamptz not null default now()
);
create unique index if not exists em_campos_variavel_idx on public.em_campos (variavel);

-- Bloqueio global: quem está aqui nunca recebe e-mail, em nenhuma lista.
-- motivo: descadastro · bounce · reclamacao · manual
create table if not exists public.em_bloqueios (
  email text primary key check (email = lower(email)),
  motivo text not null default 'descadastro',
  origem text not null default '',
  criado_em timestamptz not null default now()
);

-- Estado das cargas e sincronizações (cursor, contadores, último erro).
create table if not exists public.em_sync (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

alter table public.em_contatos enable row level security;
alter table public.em_listas enable row level security;
alter table public.em_contato_lista enable row level security;
alter table public.em_tags enable row level security;
alter table public.em_contato_tag enable row level security;
alter table public.em_campos enable row level security;
alter table public.em_bloqueios enable row level security;
alter table public.em_sync enable row level security;
revoke all on public.em_contatos, public.em_listas, public.em_contato_lista, public.em_tags,
  public.em_contato_tag, public.em_campos, public.em_bloqueios, public.em_sync from anon, authenticated;

-- Contagens para as telas de Listas e Tags (uma consulta, sem trazer linhas).
create or replace function public.em_listas_resumo()
returns table (id bigint, nome text, descricao text, criado_em timestamptz, ativos bigint, total bigint)
language sql stable security invoker set search_path = public as $$
  select l.id, l.nome, l.descricao, l.criado_em,
         count(cl.contato_id) filter (where cl.status = 1),
         count(cl.contato_id)
  from em_listas l left join em_contato_lista cl on cl.lista_id = l.id
  group by l.id order by 5 desc, l.nome;
$$;

create or replace function public.em_tags_resumo()
returns table (id bigint, nome text, descricao text, contatos bigint)
language sql stable security invoker set search_path = public as $$
  select t.id, t.nome, t.descricao, count(ct.contato_id)
  from em_tags t left join em_contato_tag ct on ct.tag_id = t.id
  group by t.id order by t.nome;
$$;
revoke all on function public.em_listas_resumo(), public.em_tags_resumo() from public, anon, authenticated;

-- Grava um lote de contatos vindos da ActiveCampaign, com tags e listas,
-- numa transação só. Entrada: [{ac_id,email,nome,sobrenome,telefone,campos,
-- criado_em,atualizado_em,tags:[ac_tag_id],listas:[{ac_id,status,inscrito_em,cancelado_em,origem}]}]
create or replace function public.em_importar_contatos(p_lote jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  create temp table _l on commit drop as
    select (r->>'ac_id')::bigint ac_id, lower(trim(r->>'email')) email,
           coalesce(r->>'nome','') nome, coalesce(r->>'sobrenome','') sobrenome,
           coalesce(r->>'telefone','') telefone, coalesce(r->'campos','{}'::jsonb) campos,
           coalesce((r->>'criado_em')::timestamptz, now()) criado_em,
           coalesce((r->>'atualizado_em')::timestamptz, now()) atualizado_em,
           coalesce(r->'tags','[]'::jsonb) tags, coalesce(r->'listas','[]'::jsonb) listas
    from jsonb_array_elements(p_lote) r
    where coalesce(trim(r->>'email'),'') <> '';

  -- Mesmo e-mail duas vezes no lote: fica o de maior ac_id.
  delete from _l a using _l b where a.email = b.email and a.ac_id < b.ac_id;

  insert into em_contatos (email, nome, sobrenome, telefone, campos, ac_id, criado_em, atualizado_em)
  select email, nome, sobrenome, telefone, campos, ac_id, criado_em, atualizado_em from _l
  on conflict (email) do update set
    nome = excluded.nome, sobrenome = excluded.sobrenome, telefone = excluded.telefone,
    campos = excluded.campos, ac_id = excluded.ac_id, atualizado_em = excluded.atualizado_em;
  get diagnostics n = row_count;

  insert into em_contato_tag (contato_id, tag_id)
  select c.id, t.id from _l l
    join em_contatos c on c.email = l.email
    cross join lateral jsonb_array_elements_text(l.tags) x(ac_tag)
    join em_tags t on t.ac_id = x.ac_tag::bigint
  on conflict do nothing;

  insert into em_contato_lista (contato_id, lista_id, status, inscrito_em, cancelado_em, origem)
  select c.id, li.id, (x->>'status')::smallint,
         coalesce((x->>'inscrito_em')::timestamptz, now()), (x->>'cancelado_em')::timestamptz,
         coalesce(x->>'origem','')
  from _l l
    join em_contatos c on c.email = l.email
    cross join lateral jsonb_array_elements(l.listas) x
    join em_listas li on li.ac_id = (x->>'ac_id')::bigint
  where (x->>'status') in ('0','1','2','3')
  on conflict (contato_id, lista_id) do update set
    status = excluded.status, inscrito_em = excluded.inscrito_em,
    cancelado_em = excluded.cancelado_em, origem = excluded.origem;

  return n;
end $$;
revoke all on function public.em_importar_contatos(jsonb) from public, anon, authenticated;
grant execute on function public.em_listas_resumo(), public.em_tags_resumo(), public.em_importar_contatos(jsonb) to service_role;
