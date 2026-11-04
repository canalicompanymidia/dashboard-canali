-- =====================================================================
--  MIGRATION 0016 — Avisos fora do Hub (push e e-mail)
-- ---------------------------------------------------------------------
--  • tarefas_push_assinaturas: cada navegador/celular que ativou as
--    notificações push. O endpoint é único por aparelho; o servidor
--    apaga os que o serviço de push disser que expiraram.
--  • tarefas_chat_membros.email_avisado_ate: até que mensagem a pessoa
--    já recebeu e-mail de "mensagem não lida" (conversa individual).
--  • chat_pendentes_email(): conversas individuais com mensagem não lida
--    há mais de 10 minutos e ainda sem e-mail. Lida pelo agendamento.
--
--  Mesma regra do resto do Tasks: RLS ligada e nenhuma policy.
--  Idempotente.
-- =====================================================================

create table if not exists public.tarefas_push_assinaturas (
  endpoint   text primary key,
  email      text not null,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists tarefas_push_assinaturas_email_idx on public.tarefas_push_assinaturas (email);
alter table public.tarefas_push_assinaturas enable row level security;
revoke all on public.tarefas_push_assinaturas from anon, authenticated;

alter table public.tarefas_chat_membros
  add column if not exists email_avisado_ate timestamptz;

create or replace function public.chat_pendentes_email(p_minutos int default 10)
returns table (conversa_id uuid, email text, nao_lidas bigint, ultima_em timestamptz, ultimo_autor text, ultimo_texto text)
language sql
stable
set search_path = public
as $$
  select m.conversa_id, m.email, count(g.id),
         max(g.created_at),
         (array_agg(g.autor order by g.created_at desc))[1],
         (array_agg(g.texto order by g.created_at desc))[1]
  from public.tarefas_chat_membros m
  join public.tarefas_chat_conversas c on c.id = m.conversa_id and c.tipo = 'dm'
  join public.tarefas_chat_mensagens g
    on g.conversa_id = m.conversa_id
   and g.autor <> m.email
   and g.created_at > m.lida_ate
   and g.created_at > coalesce(m.email_avisado_ate, '-infinity'::timestamptz)
  group by m.conversa_id, m.email
  having min(g.created_at) < now() - make_interval(mins => p_minutos);
$$;
revoke all on function public.chat_pendentes_email(int) from public, anon, authenticated;
grant execute on function public.chat_pendentes_email(int) to service_role;
