-- Condição "Dia da semana (hoje)": usada pelo Se/Senão das automações
-- (ex.: "se hoje é segunda"). Dias no horário de São Paulo; 0 = domingo.
-- A função original vira _base e a nova trata só o tipo novo.
alter function public.em_segmento_cond(jsonb, int) rename to em_segmento_cond_base;

create or replace function public.em_segmento_cond(k jsonb, nivel int)
returns text language plpgsql stable set search_path = public as $$
declare dias int[];
begin
  if k->>'tipo' = 'dia_semana' then
    select array_agg(distinct e::int) into dias from jsonb_array_elements_text(coalesce(k->'semana', '[]'::jsonb)) e where e ~ '^[0-6]$';
    if dias is null then return 'true'; end if;
    return format('(extract(dow from (now() at time zone %L))::int ' ||
                  case when k->>'modo' = 'nao_e' then '<> all' else '= any' end || '(%L::int[]))', 'America/Sao_Paulo', dias);
  end if;
  return em_segmento_cond_base(k, nivel);
end $$;
revoke all on function public.em_segmento_cond(jsonb, int) from public, anon, authenticated;
grant execute on function public.em_segmento_cond(jsonb, int) to service_role;
