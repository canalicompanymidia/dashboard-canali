-- E-mail Marketing — parte 12: o que faltava das automações.
--   - gatilhos por abertura e por clique (alvo 0 = qualquer e-mail);
--   - condição "abriu/clicou em um e-mail específico" (o e-mail de um passo
--     de automação ou de uma campanha);
--   - objetivos: quem atinge as condições pula para o objetivo.

alter table public.em_automacao_gatilhos drop constraint if exists em_automacao_gatilhos_tipo_check;
alter table public.em_automacao_gatilhos add constraint em_automacao_gatilhos_tipo_check check (tipo in ('tag', 'lista', 'campo', 'abriu', 'clicou'));

-- Primeira abertura e primeiro clique de cada envio viram evento, se alguma automação escuta.
create or replace function public.em_registrar_abertura(p_envio bigint)
returns void language plpgsql security invoker set search_path = public as $$
declare v_contato bigint; v_primeira boolean;
begin
  update em_envios e set aberturas = aberturas + 1, aberto_em = coalesce(aberto_em, now())
  from (select id, aberto_em is null as primeira from em_envios where id = p_envio) a
  where e.id = a.id returning e.contato_id, a.primeira into v_contato, v_primeira;
  if v_contato is null then return; end if;
  update em_contatos set ultima_abertura_em = now() where id = v_contato;
  if v_primeira and exists (select 1 from em_automacao_gatilhos where tipo = 'abriu') then
    insert into em_eventos (tipo, contato_id, alvo) values ('abriu', v_contato, 0);
  end if;
end $$;

create or replace function public.em_registrar_clique(p_envio bigint, p_url text)
returns void language plpgsql security invoker set search_path = public as $$
declare v_contato bigint; v_primeiro boolean;
begin
  update em_envios e set cliques = cliques + 1, clicado_em = coalesce(clicado_em, now()),
                         aberturas = greatest(aberturas, 1), aberto_em = coalesce(e.aberto_em, now())
  from (select id, clicado_em is null as primeiro from em_envios where id = p_envio) a
  where e.id = a.id returning e.contato_id, a.primeiro into v_contato, v_primeiro;
  if not found then return; end if;
  insert into em_cliques (envio_id, url) values (p_envio, left(p_url, 2000));
  if v_contato is null then return; end if;
  update em_contatos set ultimo_clique_em = now(), ultima_abertura_em = coalesce(ultima_abertura_em, now()) where id = v_contato;
  if v_primeiro and exists (select 1 from em_automacao_gatilhos where tipo = 'clicou') then
    insert into em_eventos (tipo, contato_id, alvo) values ('clicou', v_contato, 0);
  end if;
end $$;

-- Condições novas ficam nesta camada; as antigas seguem em em_segmento_cond_base.
create or replace function public.em_segmento_cond(k jsonb, nivel int)
returns text language plpgsql stable set search_path = public as $$
declare dias int[]; x text;
begin
  if k->>'tipo' = 'dia_semana' then
    select array_agg(distinct e::int) into dias from jsonb_array_elements_text(coalesce(k->'semana', '[]'::jsonb)) e where e ~ '^[0-6]$';
    if dias is null then return 'true'; end if;
    return format('(extract(dow from (now() at time zone %L))::int ' ||
                  case when k->>'modo' = 'nao_e' then '<> all' else '= any' end || '(%L::int[]))', 'America/Sao_Paulo', dias);
  elsif k->>'tipo' = 'email' then
    -- origem: "p:<id do passo>" (e-mail de automação) ou "c:<id da campanha>".
    x := coalesce(k->>'origem', '');
    if x ~ '^c:\d+$' then x := format('e.campanha_id = %s', substr(x, 3));
    elsif x ~ '^p:[A-Za-z0-9_-]+$' then x := format('e.passo = %L', substr(x, 3));
    else raise exception 'e-mail da condição não informado';
    end if;
    x := format('exists (select 1 from em_envios e where e.contato_id = c.id and %s and e.%s is not null)', x,
                case when k->>'modo' in ('clicou', 'nao_clicou') then 'clicado_em' when k->>'modo' in ('recebeu', 'nao_recebeu') then 'enviado_em' else 'aberto_em' end);
    return case when k->>'modo' like 'nao_%' then 'not ' || x else x end;
  end if;
  return em_segmento_cond_base(k, nivel);
end $$;

-- Objetivo: quem está em um dos passos anteriores e atinge as condições pula para depois do objetivo.
create or replace function public.em_objetivo_aplicar(p_automacao bigint, p_objetivo text, p_antes text[], p_destino text, def jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  execute
    'with m as (
       update em_execucoes x set passo = $1, proxima_em = now(), espera_desde = null
       where x.automacao_id = $2 and x.status = ''ativa'' and x.passo = any($3)
         and exists (select 1 from em_contatos c where c.id = x.contato_id and ' || em_segmento_where(def) || ')
       returning x.id)
     insert into em_execucao_log (execucao_id, automacao_id, passo, acao, detalhe)
     select id, $2, $4, ''objetivo'', ''atingiu o objetivo e pulou para ele'' from m'
    using p_destino, p_automacao, p_antes, p_objetivo;
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.em_objetivo_aplicar(bigint, text, text[], text, jsonb) from public, anon, authenticated;
grant execute on function public.em_objetivo_aplicar(bigint, text, text[], text, jsonb) to service_role;
