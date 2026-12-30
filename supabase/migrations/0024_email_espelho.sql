-- E-mail Marketing — parte 5: espelho ActiveCampaign → Hub.
--
-- Enquanto a ActiveCampaign for a dona dos dados, o Hub busca a cada minuto
-- os contatos alterados lá e aplica aqui. Regras:
--   - só entra contato ativo em alguma lista, ou que já está no Hub;
--   - tag removida lá sai aqui (só tags que vieram da ActiveCampaign);
--   - quem ficou sem lista ativa e cancelou ou foi devolvido vai para os bloqueios.
create or replace function public.em_espelhar_contatos(p_lote jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare n int := 0; filtrado jsonb;
begin
  select jsonb_agg(r) into filtrado from jsonb_array_elements(p_lote) r
  where coalesce(trim(r->>'email'), '') <> ''
    and (exists (select 1 from jsonb_array_elements(coalesce(r->'listas', '[]'::jsonb)) x where x->>'status' = '1')
         or exists (select 1 from em_contatos c where c.email = lower(trim(r->>'email'))));

  if filtrado is not null then
    n := em_importar_contatos(filtrado);
    delete from em_contato_tag ct
    using em_contatos c, jsonb_array_elements(filtrado) r, em_tags t
    where c.email = lower(trim(r->>'email')) and ct.contato_id = c.id
      and t.id = ct.tag_id and t.ac_id is not null
      and not (coalesce(r->'tags', '[]'::jsonb) @> to_jsonb(t.ac_id::text));
  end if;

  insert into em_bloqueios (email, motivo, origem)
  select distinct on (email) email, motivo, 'activecampaign' from (
    select lower(trim(r->>'email')) email,
      case when exists (select 1 from jsonb_array_elements(r->'listas') x where x->>'status' = '3') then 'bounce' else 'descadastro' end motivo
    from jsonb_array_elements(p_lote) r
    where coalesce(trim(r->>'email'), '') <> ''
      and not exists (select 1 from jsonb_array_elements(coalesce(r->'listas', '[]'::jsonb)) x where x->>'status' in ('0', '1'))
      and exists (select 1 from jsonb_array_elements(coalesce(r->'listas', '[]'::jsonb)) x where x->>'status' in ('2', '3'))
  ) s
  on conflict (email) do nothing;
  return n;
end $$;
revoke all on function public.em_espelhar_contatos(jsonb) from public, anon, authenticated;
grant execute on function public.em_espelhar_contatos(jsonb) to service_role;
