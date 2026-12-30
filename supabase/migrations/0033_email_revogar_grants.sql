-- Defesa em profundidade: as tabelas em_* criadas depois da 0019 ficaram
-- com a permissão padrão do Supabase para anon/authenticated. O RLS sem
-- políticas já bloqueia todas as linhas; aqui a permissão também sai.
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'em\_%' loop
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
