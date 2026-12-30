-- E-mail Marketing — parte 14: formulários de captura.
-- Cada formulário tem um endereço público (/e/f/<chave>) que recebe o envio,
-- cria ou atualiza o contato, inscreve na lista e aplica as tags.
create table if not exists public.em_formularios (
  id bigint generated always as identity primary key,
  nome text not null,
  chave text not null unique default encode(gen_random_bytes(9), 'hex'),
  campos text not null default 'nome_email' check (campos in ('email', 'nome_email', 'nome_email_telefone')),
  lista_id bigint references public.em_listas (id) on delete set null,
  tags bigint[] not null default '{}',
  depois text not null default '',
  botao text not null default 'Enviar',
  ativo boolean not null default true,
  entradas int not null default 0,
  ultima_em timestamptz,
  ac_id bigint unique,
  criado_em timestamptz not null default now()
);
alter table public.em_formularios enable row level security;
revoke all on table public.em_formularios from anon, authenticated;

alter table public.em_automacao_gatilhos drop constraint if exists em_automacao_gatilhos_tipo_check;
alter table public.em_automacao_gatilhos add constraint em_automacao_gatilhos_tipo_check check (tipo in ('tag', 'lista', 'campo', 'abriu', 'clicou', 'form'));

-- Um envio: usa a mesma entrada da importação (respeita bloqueios e não
-- reinscreve quem cancelou) e avisa as automações que escutam o formulário.
create or replace function public.em_formulario_enviar(p_chave text, p_linha jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare f em_formularios; r jsonb; v_contato bigint;
begin
  select * into f from em_formularios where chave = p_chave and ativo;
  if f.id is null then return null; end if;
  r := em_importar_arquivo(jsonb_build_array(p_linha), case when f.lista_id is null then '{}' else array[f.lista_id] end, f.tags, true);
  update em_formularios set entradas = entradas + 1, ultima_em = now() where id = f.id;
  select id into v_contato from em_contatos where email = lower(btrim(p_linha->>'email'));
  if v_contato is not null and exists (select 1 from em_automacao_gatilhos where tipo = 'form' and alvo = f.id) then
    insert into em_eventos (tipo, contato_id, alvo) values ('form', v_contato, f.id);
  end if;
  return r || jsonb_build_object('depois', f.depois);
end $$;
revoke all on function public.em_formulario_enviar(text, jsonb) from public, anon, authenticated;
grant execute on function public.em_formulario_enviar(text, jsonb) to service_role;

-- O formulário "Blog" da ActiveCampaign, já apontando para a mesma lista.
insert into public.em_formularios (nome, campos, lista_id, depois, botao, ac_id)
select 'Blog', 'nome_email', (select id from public.em_listas where ac_id = 9), 'https://negociode4rendas.com.br/ebook-enviado', 'Enviar', 1
where not exists (select 1 from public.em_formularios where ac_id = 1);
