-- =====================================================================
--  MIGRATION 0017 — Arquivos no Acesso rápido (imagem, PDF, vídeo...)
-- ---------------------------------------------------------------------
--  • Bucket PRIVADO "documentos" (até 50 MB por arquivo), sem policy:
--    o envio usa endereço assinado gerado pelo servidor (só admin) e a
--    leitura passa por /api/documentos/<id>/arquivo, que confere o login
--    de colaborador antes de gerar o link temporário.
--  • documents ganha as colunas do arquivo; o link (url) passa a ser
--    opcional, mas cada item precisa ter link OU arquivo.
--  Idempotente.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values ('documentos', 'documentos', false, 52428800)
on conflict (id) do nothing;

alter table public.documents
  add column if not exists arquivo_caminho text,
  add column if not exists arquivo_nome text,
  add column if not exists arquivo_mime text,
  add column if not exists arquivo_tamanho bigint;

alter table public.documents alter column url drop not null;

do $$
begin
  alter table public.documents
    add constraint documents_link_ou_arquivo check (url is not null or arquivo_caminho is not null);
exception when duplicate_object then null;
end $$;
