-- em_importar_contatos: a ActiveCampaign às vezes traz o mesmo contato duas
-- vezes na mesma lista, o que quebrava o ON CONFLICT. Agora fica um vínculo
-- por contato e lista: o ativo; entre iguais, o mais recente.
-- (Corpo completo da função aplicado no banco em 30/12/2026; ver 0019.)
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

  delete from _l a using _l b where a.email = b.email and a.ac_id < b.ac_id;

  insert into em_contatos (email, nome, sobrenome, telefone, campos, ac_id, criado_em, atualizado_em)
  select email, nome, sobrenome, telefone, campos, ac_id, criado_em, atualizado_em from _l
  on conflict (email) do update set
    nome = excluded.nome, sobrenome = excluded.sobrenome, telefone = excluded.telefone,
    campos = excluded.campos, ac_id = excluded.ac_id, atualizado_em = excluded.atualizado_em;
  get diagnostics n = row_count;

  insert into em_contato_tag (contato_id, tag_id)
  select distinct c.id, t.id from _l l
    join em_contatos c on c.email = l.email
    cross join lateral jsonb_array_elements_text(l.tags) x(ac_tag)
    join em_tags t on t.ac_id = x.ac_tag::bigint
  on conflict do nothing;

  insert into em_contato_lista (contato_id, lista_id, status, inscrito_em, cancelado_em, origem)
  select distinct on (c.id, li.id) c.id, li.id, (x->>'status')::smallint,
         coalesce((x->>'inscrito_em')::timestamptz, now()), (x->>'cancelado_em')::timestamptz,
         coalesce(x->>'origem','')
  from _l l
    join em_contatos c on c.email = l.email
    cross join lateral jsonb_array_elements(l.listas) x
    join em_listas li on li.ac_id = (x->>'ac_id')::bigint
  where (x->>'status') in ('0','1','2','3')
  order by c.id, li.id, ((x->>'status') = '1') desc, (x->>'inscrito_em')::timestamptz desc nulls last
  on conflict (contato_id, lista_id) do update set
    status = excluded.status, inscrito_em = excluded.inscrito_em,
    cancelado_em = excluded.cancelado_em, origem = excluded.origem;

  return n;
end $$;
revoke all on function public.em_importar_contatos(jsonb) from public, anon, authenticated;
grant execute on function public.em_importar_contatos(jsonb) to service_role;
