-- E-mail Marketing — parte 4: importação de contatos por arquivo.
--
-- Recebe um lote de linhas já mapeadas ({email, nome, sobrenome, telefone,
-- campos}) e devolve o relatório do lote. Regras:
--   - e-mail inválido não entra;
--   - e-mail na lista de bloqueios (descadastrado ou devolvido) não entra;
--   - contato que já existe só é alterado com p_atualizar = true, e mesmo
--     assim valor em branco no arquivo não apaga o que já está salvo;
--   - quem cancelou a inscrição em uma lista não é reinscrito.
create or replace function public.em_importar_arquivo(p_linhas jsonb, p_listas bigint[], p_tags bigint[], p_atualizar boolean)
returns jsonb language sql volatile security invoker set search_path = public as $$
  with bruto as (
    select lower(btrim(coalesce(x->>'email', ''))) email, btrim(coalesce(x->>'nome', '')) nome,
           btrim(coalesce(x->>'sobrenome', '')) sobrenome, btrim(coalesce(x->>'telefone', '')) telefone,
           coalesce(x->'campos', '{}'::jsonb) campos, ord
    from jsonb_array_elements(p_linhas) with ordinality t(x, ord)
  ),
  ent as (select distinct on (email) * from bruto order by email, ord desc),
  val as (select * from ent where email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(email) <= 254),
  ok as (select v.* from val v where not exists (select 1 from em_bloqueios b where b.email = v.email)),
  novos as (
    insert into em_contatos (email, nome, sobrenome, telefone, campos)
    select o.email, left(o.nome, 120), left(o.sobrenome, 120), left(o.telefone, 40), o.campos
    from ok o where not exists (select 1 from em_contatos c where c.email = o.email)
    returning id
  ),
  atual as (
    update em_contatos c set
      nome = case when o.nome <> '' then left(o.nome, 120) else c.nome end,
      sobrenome = case when o.sobrenome <> '' then left(o.sobrenome, 120) else c.sobrenome end,
      telefone = case when o.telefone <> '' then left(o.telefone, 40) else c.telefone end,
      campos = c.campos || o.campos,
      atualizado_em = now()
    from ok o where p_atualizar and c.email = o.email
    returning c.id
  ),
  alvo as (select id from novos union all select id from atual),
  l as (
    insert into em_contato_lista (contato_id, lista_id, status, origem)
    select a.id, u, 1, 'importação' from alvo a cross join unnest(coalesce(p_listas, '{}')) u
    on conflict do nothing returning 1
  ),
  t as (
    insert into em_contato_tag (contato_id, tag_id)
    select a.id, u from alvo a cross join unnest(coalesce(p_tags, '{}')) u
    on conflict do nothing returning 1
  )
  select jsonb_build_object(
    'linhas', (select count(*) from bruto),
    'repetidos', (select count(*) from bruto) - (select count(*) from ent),
    'invalidos', (select count(*) from ent) - (select count(*) from val),
    'bloqueados', (select count(*) from val) - (select count(*) from ok),
    'novos', (select count(*) from novos),
    'atualizados', (select count(*) from atual),
    'ignorados', (select count(*) from ok) - (select count(*) from novos) - (select count(*) from atual),
    'inscricoes', (select count(*) from l),
    'tags', (select count(*) from t));
$$;
revoke all on function public.em_importar_arquivo(jsonb, bigint[], bigint[], boolean) from public, anon, authenticated;
grant execute on function public.em_importar_arquivo(jsonb, bigint[], bigint[], boolean) to service_role;
