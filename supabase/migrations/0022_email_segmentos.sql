-- E-mail Marketing — parte 3: segmentos dinâmicos.
--
-- Um segmento guarda só as condições (jsonb). Quem está nele é calculado
-- na hora, então o contato entra e sai sozinho quando os dados mudam.
--
-- definicao = { "op": "e"|"ou", "grupos": [ { "op": "e"|"ou", "cond": [ {...} ] } ] }
-- Condições (campo "tipo"):
--   tag         modo: tem_alguma | tem_todas | nao_tem          ids: [..]
--   lista       modo: ativo | nao_ativo | cancelou | devolvido | nao_confirmado | cancelou_todas
--               lista: id (ausente = qualquer lista)
--   lista_data  lista: id, op + valor (data em que entrou naquela lista)
--   criado / atualizado   op + valor
--   campo       campo: email|nome|sobrenome|telefone|<id do campo>
--               op: igual | diferente | contem | nao_contem | vazio | preenchido
--   abriu / clicou   modo: nos_ultimos | nao_nos_ultimos | alguma_vez | nunca   dias
--   segmento    modo: esta | nao_esta   id
-- Datas (op): depois | antes | em | ultimos_dias | mais_de_dias

create table if not exists public.em_segmentos (
  id bigint generated always as identity primary key,
  nome text not null,
  definicao jsonb not null default '{"op":"e","grupos":[]}',
  contatos int,
  contado_em timestamptz,
  ac_id bigint unique,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.em_segmentos enable row level security;

create index if not exists em_contatos_atualizado_idx on public.em_contatos (atualizado_em);

-- Condição de data sobre uma coluna. Dias contam no horário de São Paulo.
create or replace function public.em_segmento_data(col text, op text, valor text)
returns text language plpgsql immutable set search_path = public as $$
declare tz constant text := 'America/Sao_Paulo';
begin
  if op in ('ultimos_dias', 'mais_de_dias') then
    if valor !~ '^\d{1,5}$' then raise exception 'quantidade de dias inválida'; end if;
    return format(case op when 'ultimos_dias' then '%s >= now() - make_interval(days => %s)'
                                              else '%s < now() - make_interval(days => %s)' end, col, valor);
  end if;
  if valor !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'data inválida'; end if;
  if op = 'depois' then return format('%s >= ((%L::date + 1)::timestamp at time zone %L)', col, valor, tz);
  elsif op = 'antes' then return format('%s < (%L::date::timestamp at time zone %L)', col, valor, tz);
  elsif op = 'em' then
    return format('(%s >= (%L::date::timestamp at time zone %L) and %s < ((%L::date + 1)::timestamp at time zone %L))',
                  col, valor, tz, col, valor, tz);
  end if;
  raise exception 'operador de data desconhecido: %', op;
end $$;

-- Uma condição vira um trecho de SQL sobre "em_contatos c".
-- Todo valor entra por format(%L) ou por conversão para número.
create or replace function public.em_segmento_cond(k jsonb, nivel int)
returns text language plpgsql stable set search_path = public as $$
declare
  t text := k->>'tipo';
  m text := coalesce(k->>'modo', '');
  op text := coalesce(k->>'op', '');
  v text := coalesce(k->>'valor', '');
  ids bigint[];
  n bigint;
  x text;
  def jsonb;
begin
  if t = 'tag' then
    select array_agg(distinct e::bigint) into ids from jsonb_array_elements_text(coalesce(k->'ids', '[]'::jsonb)) e;
    if ids is null then return 'true'; end if;
    x := format('from em_contato_tag x where x.contato_id = c.id and x.tag_id = any(%L::bigint[])', ids);
    if m = 'tem_alguma' then return 'exists (select 1 ' || x || ')';
    elsif m = 'tem_todas' then return format('(select count(*) %s) = %s', x, cardinality(ids));
    elsif m = 'nao_tem' then return 'not exists (select 1 ' || x || ')';
    end if;
    raise exception 'modo de tag desconhecido: %', m;

  elsif t = 'lista' then
    n := nullif(k->>'lista', '')::bigint;
    x := 'from em_contato_lista x where x.contato_id = c.id' || case when n is null then '' else format(' and x.lista_id = %s', n) end;
    if m = 'ativo' then return 'exists (select 1 ' || x || ' and x.status = 1)';
    elsif m = 'nao_ativo' then return 'not exists (select 1 ' || x || ' and x.status = 1)';
    elsif m = 'nao_confirmado' then return 'exists (select 1 ' || x || ' and x.status = 0)';
    elsif m = 'cancelou' then return 'exists (select 1 ' || x || ' and x.status = 2)';
    elsif m = 'devolvido' then return 'exists (select 1 ' || x || ' and x.status = 3)';
    elsif m = 'cancelou_todas' then
      return '(exists (select 1 ' || x || ' and x.status = 2) and not exists (select 1 ' || x || ' and x.status in (0, 1)))';
    end if;
    raise exception 'modo de lista desconhecido: %', m;

  elsif t = 'lista_data' then
    n := (k->>'lista')::bigint;
    return format('exists (select 1 from em_contato_lista x where x.contato_id = c.id and x.lista_id = %s and %s)',
                  n, em_segmento_data('x.inscrito_em', op, v));

  elsif t = 'criado' then return em_segmento_data('c.criado_em', op, v);
  elsif t = 'atualizado' then return em_segmento_data('c.atualizado_em', op, v);

  elsif t = 'campo' then
    x := k->>'campo';
    if x in ('email', 'nome', 'sobrenome', 'telefone') then x := 'coalesce(c.' || x || ', '''')';
    elsif x ~ '^\d+$' then x := format('coalesce(c.campos->>%L, '''')', x);
    else raise exception 'campo desconhecido';
    end if;
    if op = 'igual' then return format('lower(%s) = lower(%L)', x, v);
    elsif op = 'diferente' then return format('lower(%s) <> lower(%L)', x, v);
    elsif op = 'contem' then return format('position(lower(%L) in lower(%s)) > 0', v, x);
    elsif op = 'nao_contem' then return format('position(lower(%L) in lower(%s)) = 0', v, x);
    elsif op = 'vazio' then return x || ' = ''''';
    elsif op = 'preenchido' then return x || ' <> ''''';
    end if;
    raise exception 'operador de campo desconhecido: %', op;

  elsif t in ('abriu', 'clicou') then
    x := case t when 'abriu' then 'c.ultima_abertura_em' else 'c.ultimo_clique_em' end;
    if m = 'alguma_vez' then return x || ' is not null';
    elsif m = 'nunca' then return x || ' is null';
    end if;
    n := (k->>'dias')::bigint;
    if n is null or n < 0 or n > 99999 then raise exception 'quantidade de dias inválida'; end if;
    if m = 'nos_ultimos' then return format('%s >= now() - make_interval(days => %s)', x, n);
    elsif m = 'nao_nos_ultimos' then return format('(%s is null or %s < now() - make_interval(days => %s))', x, x, n);
    end if;
    raise exception 'modo desconhecido: %', m;

  elsif t = 'segmento' then
    if nivel >= 3 then raise exception 'segmentos encadeados demais'; end if;
    select definicao into def from em_segmentos where id = (k->>'id')::bigint;
    if def is null then raise exception 'segmento não encontrado'; end if;
    x := em_segmento_where(def, nivel + 1);
    if m = 'nao_esta' then return 'not (' || x || ')'; end if;
    return '(' || x || ')';
  end if;
  raise exception 'condição desconhecida: %', t;
end $$;

create or replace function public.em_segmento_where(def jsonb, nivel int default 0)
returns text language plpgsql stable set search_path = public as $$
declare g jsonb; k jsonb; partes text[]; grupos text[] := '{}';
begin
  for g in select * from jsonb_array_elements(coalesce(def->'grupos', '[]'::jsonb)) loop
    partes := '{}';
    for k in select * from jsonb_array_elements(coalesce(g->'cond', '[]'::jsonb)) loop
      partes := partes || em_segmento_cond(k, nivel);
    end loop;
    if cardinality(partes) > 0 then
      grupos := grupos || ('(' || array_to_string(partes, case when g->>'op' = 'ou' then ' or ' else ' and ' end) || ')');
    end if;
  end loop;
  if cardinality(grupos) = 0 then return 'true'; end if;
  return '(' || array_to_string(grupos, case when def->>'op' = 'ou' then ' or ' else ' and ' end) || ')';
end $$;

create or replace function public.em_segmento_contar(def jsonb)
returns bigint language plpgsql stable security invoker set search_path = public as $$
declare n bigint;
begin
  execute 'select count(*) from em_contatos c where ' || em_segmento_where(def) into n;
  return n;
end $$;

create or replace function public.em_segmento_contatos(def jsonb, p_limite int, p_pular int)
returns table (id bigint, email text, nome text, sobrenome text, telefone text, criado_em timestamptz)
language plpgsql stable security invoker set search_path = public as $$
begin
  return query execute
    'select c.id, c.email, c.nome, c.sobrenome, c.telefone, c.criado_em from em_contatos c where '
    || em_segmento_where(def) || ' order by c.criado_em desc, c.id desc limit $1 offset $2'
    using least(greatest(p_limite, 1), 1000), greatest(p_pular, 0);
end $$;

-- Para campanhas e automações: os ids de quem está no segmento agora.
create or replace function public.em_segmento_ids(p_id bigint)
returns setof bigint language plpgsql stable security invoker set search_path = public as $$
declare def jsonb;
begin
  select definicao into def from em_segmentos where id = p_id;
  if def is null then raise exception 'segmento não encontrado'; end if;
  return query execute 'select c.id from em_contatos c where ' || em_segmento_where(def);
end $$;

revoke all on function public.em_segmento_data(text, text, text), public.em_segmento_cond(jsonb, int),
  public.em_segmento_where(jsonb, int), public.em_segmento_contar(jsonb),
  public.em_segmento_contatos(jsonb, int, int), public.em_segmento_ids(bigint) from public, anon, authenticated;
grant execute on function public.em_segmento_data(text, text, text), public.em_segmento_cond(jsonb, int),
  public.em_segmento_where(jsonb, int), public.em_segmento_contar(jsonb),
  public.em_segmento_contatos(jsonb, int, int), public.em_segmento_ids(bigint) to service_role;
