-- E-mail Marketing — parte 9: cópia bruta das automações da ActiveCampaign.
-- O conversor lê daqui (e não direto da API), então dá para conferir e
-- reconverter sem chamar a ActiveCampaign de novo.
--   tipo: automacao | blocos | gatilhos | mensagem
create table if not exists public.em_ac_bruto (
  tipo text not null,
  ac_id text not null,
  dados jsonb not null,
  capturado_em timestamptz not null default now(),
  primary key (tipo, ac_id)
);
alter table public.em_ac_bruto enable row level security;
