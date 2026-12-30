-- E-mail Marketing — parte 7: editor de blocos.
--
-- blocos: o e-mail montado no editor (null = HTML colado direto).
-- Bucket "email-imagens": PÚBLICO de propósito. Imagem de e-mail é aberta
-- por quem recebe, sem login; não guardar nada confidencial aqui.
-- Só o servidor (service_role) grava; não há política de escrita.
alter table public.em_campanhas add column if not exists blocos jsonb;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('email-imagens', 'email-imagens', true, 5242880, array['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
on conflict (id) do nothing;
