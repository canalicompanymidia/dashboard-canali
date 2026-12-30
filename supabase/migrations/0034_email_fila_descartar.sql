-- Com o limite diário, uma campanha pode levar dias para sair. Antes de
-- cada lote, quem foi bloqueado ou saiu das listas da campanha nesse meio
-- tempo é tirado da fila (não recebe).
create or replace function public.em_fila_descartar(p_campanha bigint, p_ids bigint[])
returns setof bigint language sql security invoker set search_path = public as $$
  update em_envios e set status = 'falha', erro = 'Saiu da lista ou foi bloqueado antes do envio.'
  from em_campanhas k
  where k.id = p_campanha and e.campanha_id = k.id and e.id = any(p_ids) and e.status = 'fila'
    and (exists (select 1 from em_bloqueios b where b.email = e.email)
      or not exists (select 1 from em_contato_lista cl where cl.contato_id = e.contato_id and cl.status = 1 and cl.lista_id = any(k.listas)))
  returning e.id;
$$;
revoke all on function public.em_fila_descartar(bigint, bigint[]) from public, anon, authenticated;
grant execute on function public.em_fila_descartar(bigint, bigint[]) to service_role;
