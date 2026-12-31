-- E-mail Marketing — parte 15: última abertura de cada contato, trazida da
-- ActiveCampaign (só leitura lá). Serve para o aquecimento do domínio:
-- começar por quem abriu há pouco.
create or replace function public.em_ac_aberturas(p jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  update em_contatos c set ultima_abertura_em = x.quando
  from (select (e->>'ac')::bigint ac, max((e->>'quando')::timestamptz) quando from jsonb_array_elements(p) e where e->>'ac' ~ '^\d+$' group by 1) x
  where c.ac_id = x.ac and (c.ultima_abertura_em is null or c.ultima_abertura_em < x.quando);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.em_ac_aberturas(jsonb) from public, anon, authenticated;
grant execute on function public.em_ac_aberturas(jsonb) to service_role;
