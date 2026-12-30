-- E-mail Marketing — parte 11: regras "evento da Hotmart → lista e tags".
-- Substitui o que a Hotmart (ListBoss) grava hoje direto na ActiveCampaign.
-- Mesmos três estados: inativo, ensaio (só conta) e ativo.
create table if not exists public.em_regras_hotmart (
  id bigint generated always as identity primary key,
  nome text not null,
  evento text not null,
  produto_id text not null default '',
  lista_id bigint references public.em_listas (id) on delete set null,
  tags bigint[] not null default '{}',
  status text not null default 'inativo' check (status in ('inativo', 'ensaio', 'ativo')),
  aplicacoes int not null default 0,
  ultima_em timestamptz,
  criado_em timestamptz not null default now()
);
alter table public.em_regras_hotmart enable row level security;

-- Produtos que já apareceram nos eventos recebidos, para o formulário.
create or replace function public.em_hotmart_produtos()
returns table (id text, nome text) language sql stable security invoker set search_path = public as $$
  select payload->'data'->'product'->>'id', max(payload->'data'->'product'->>'name')
  from webhook_events where platform = 'hotmart' and payload->'data'->'product'->>'id' is not null group by 1 order by 2;
$$;
create or replace function public.em_regra_hotmart_contar(p_ids bigint[])
returns void language sql security invoker set search_path = public as $$
  update em_regras_hotmart set aplicacoes = aplicacoes + 1, ultima_em = now() where id = any(p_ids);
$$;
revoke all on function public.em_hotmart_produtos(), public.em_regra_hotmart_contar(bigint[]) from public, anon, authenticated;
grant execute on function public.em_hotmart_produtos(), public.em_regra_hotmart_contar(bigint[]) to service_role;

-- Quatro regras de partida, em ENSAIO (só contam; não alteram contatos).
insert into public.em_regras_hotmart (nome, evento, lista_id, status)
select v.nome, v.evento, l.id, 'ensaio' from (values
  ('Compra aprovada → IE Compra Aprovada', 'PURCHASE_APPROVED', 'IE Compra Aprovada'),
  ('Boleto ou Pix gerado → IE Boleto', 'PURCHASE_BILLET_PRINTED', 'IE Boleto'),
  ('Abandono de carrinho → IE Abandono de Carrinho', 'PURCHASE_OUT_OF_SHOPPING_CART', 'IE Abandono de Carrinho'),
  ('Reembolso → IE Recuperação de Reembolsos', 'PURCHASE_REFUNDED', 'IE Recuperação de Reembolsos')
) v(nome, evento, lista) join public.em_listas l on l.nome = v.lista
where not exists (select 1 from public.em_regras_hotmart);
