-- Gatilho "Inscreve-se em uma lista" com alvo 0 = qualquer lista
-- (a ActiveCampaign tem automações assim).
create or replace function public.em_evento_lista() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status = 1 and (tg_op = 'INSERT' or old.status <> 1)
     and exists (select 1 from em_automacao_gatilhos g where g.tipo = 'lista' and g.alvo in (new.lista_id, 0)) then
    insert into em_eventos (tipo, contato_id, alvo) values ('lista', new.contato_id, new.lista_id);
  end if;
  return null;
end $$;
