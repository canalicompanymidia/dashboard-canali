-- E-mail Marketing — parte 2: filtro de contatos no banco, edição em massa
-- e exportação. Aplicado em 30/12/2026.
create extension if not exists pg_trgm;
create index if not exists em_contatos_email_trgm on public.em_contatos using gin (email gin_trgm_ops);
create index if not exists em_contatos_nome_trgm on public.em_contatos using gin ((nome || ' ' || sobrenome) gin_trgm_ops);

-- Os mesmos filtros da tela de Contatos, para agir sobre TODOS os
-- contatos filtrados (e não só a página visível).
create or replace function public.em_filtrar_contatos(p_q text, p_lista bigint, p_tag bigint, p_status smallint)
returns setof bigint language sql stable security invoker set search_path = public as $$
  select c.id from em_contatos c
  where (p_q is null or c.email ilike '%' || p_q || '%' or c.nome ilike '%' || p_q || '%'
         or c.sobrenome ilike '%' || p_q || '%' or c.telefone ilike '%' || p_q || '%')
    and ((p_lista is null and p_status is null) or exists (
          select 1 from em_contato_lista cl where cl.contato_id = c.id
            and (p_lista is null or cl.lista_id = p_lista) and (p_status is null or cl.status = p_status)))
    and (p_tag is null or exists (select 1 from em_contato_tag ct where ct.contato_id = c.id and ct.tag_id = p_tag));
$$;

-- tag_add · tag_rem · lista_add · lista_rem · campo
-- lista_add nunca reinscreve quem cancelou ou foi devolvido.
create or replace function public.em_edicao_em_massa(
  p_q text, p_lista bigint, p_tag bigint, p_status smallint, p_acao text, p_alvo bigint, p_valor text default null)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  if p_acao = 'tag_add' then
    insert into em_contato_tag (contato_id, tag_id)
    select id, p_alvo from em_filtrar_contatos(p_q, p_lista, p_tag, p_status) id on conflict do nothing;
  elsif p_acao = 'tag_rem' then
    delete from em_contato_tag where tag_id = p_alvo
      and contato_id in (select em_filtrar_contatos(p_q, p_lista, p_tag, p_status));
  elsif p_acao = 'lista_add' then
    insert into em_contato_lista (contato_id, lista_id, status, origem)
    select id, p_alvo, 1, 'edição em massa' from em_filtrar_contatos(p_q, p_lista, p_tag, p_status) id
    on conflict do nothing;
  elsif p_acao = 'lista_rem' then
    update em_contato_lista set status = 2, cancelado_em = now()
    where lista_id = p_alvo and status in (0, 1)
      and contato_id in (select em_filtrar_contatos(p_q, p_lista, p_tag, p_status));
  elsif p_acao = 'campo' then
    update em_contatos set campos = case when coalesce(p_valor, '') = '' then campos - p_alvo::text
                                         else campos || jsonb_build_object(p_alvo::text, p_valor) end,
                           atualizado_em = now()
    where id in (select em_filtrar_contatos(p_q, p_lista, p_tag, p_status));
  else
    raise exception 'ação desconhecida: %', p_acao;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- Exportação em páginas, por id crescente.
create or replace function public.em_exportar_contatos(
  p_q text, p_lista bigint, p_tag bigint, p_status smallint, p_apos bigint, p_limite int)
returns table (id bigint, email text, nome text, sobrenome text, telefone text, criado_em timestamptz, campos jsonb, tags text, listas text)
language sql stable security invoker set search_path = public as $$
  select c.id, c.email, c.nome, c.sobrenome, c.telefone, c.criado_em, c.campos,
    (select string_agg(t.nome, ', ' order by t.nome) from em_contato_tag ct join em_tags t on t.id = ct.tag_id where ct.contato_id = c.id),
    (select string_agg(l.nome, ', ' order by l.nome) from em_contato_lista cl join em_listas l on l.id = cl.lista_id where cl.contato_id = c.id and cl.status = 1)
  from em_contatos c
  where c.id > p_apos and c.id in (select em_filtrar_contatos(p_q, p_lista, p_tag, p_status))
  order by c.id limit least(p_limite, 1000);
$$;

revoke all on function public.em_filtrar_contatos(text, bigint, bigint, smallint),
  public.em_edicao_em_massa(text, bigint, bigint, smallint, text, bigint, text),
  public.em_exportar_contatos(text, bigint, bigint, smallint, bigint, int) from public, anon, authenticated;
grant execute on function public.em_filtrar_contatos(text, bigint, bigint, smallint),
  public.em_edicao_em_massa(text, bigint, bigint, smallint, text, bigint, text),
  public.em_exportar_contatos(text, bigint, bigint, smallint, bigint, int) to service_role;
