-- Assistente de Direct do Instagram: IA que responde as DMs que não fazem parte de nenhuma automação.
-- Só a função ig (service role) lê e escreve estas tabelas; o painel acessa pela função ig-admin.

create table if not exists public.ig_ai_config (
  id int primary key default 1 check (id = 1),
  ativo boolean not null default false,
  oferta_momento text not null default '',
  instrucoes_extras text not null default '',
  teto_diario_brl numeric(8,2) not null default 5 check (teto_diario_brl >= 0 and teto_diario_brl <= 500),
  cambio_usd_brl numeric(6,2) not null default 5.60 check (cambio_usd_brl > 0),
  modelo_economico text not null default 'claude-haiku-5-5',
  modelo_forte text not null default 'claude-sonnet-5-5',
  max_respostas int not null default 10 check (max_respostas between 1 and 100),
  espera_segundos int not null default 60 check (espera_segundos between 0 and 600),
  pausa_humano_horas int not null default 24 check (pausa_humano_horas between 0 and 168),
  updated_at timestamptz not null default now()
);

insert into public.ig_ai_config (id, oferta_momento) values (1, $oferta$
1) Do Zero à Sua Primeira Venda Sem Estoque (produto de entrada): por apenas R$47.
Link de compra: https://pay.hotmart.com/S108559257U?off=40iu8aj1

2) SellerUp (app de IA que encontra produtos que estão vendendo e publica em massa): de R$997 por apenas R$697.
Link de compra: https://pay.hotmart.com/W79197554R?off=d4t0f2aw

3) Sistema DEP: tecnologia de IA para vender na Shopee e no Mercado Livre sem investir em estoque próprio, com indicação de fornecedores nacionais selecionados pelo Cassio Canali, agentes de inteligência artificial que trabalham por você e te ajudam a aplicar a metodologia, e conexão com a sua loja do Mercado Livre. Preço: R$297.
Link de compra: AINDA NÃO DISPONÍVEL. Se a pessoa quiser comprar o Sistema DEP, diga que vai chamar alguém do time para enviar o link e marque a conversa para humano.

4) Programa Acelerador de Resultados Desbrava (mentoria): NÃO mande link de compra. Qualifique (momento, experiência, objetivo) e envie para o Time de Especialistas:
"Os nossos especialistas farão uma sessão estratégica com você para identificar o seu perfil, desenhar o seu plano de ação e te apresentar uma condição exclusiva para se tornar um mentorado da Desbrava."
Link do Time de Especialistas (WhatsApp, já com mensagem pronta): https://wa.me/5511945477945?text=Oi%2C%20vim%20do%20direct%20do%20Cassio%20Canali%20e%20quero%20agendar%20uma%20sess%C3%A3o%20estrat%C3%A9gica

5) Solução gratuita (para quem ainda não quer comprar): canal do YouTube do Cassio Canali: https://www.youtube.com/@CassioCanali
$oferta$) on conflict (id) do nothing;

create table if not exists public.ig_ai_conversations (
  igsid text primary key,
  status text not null default 'ia' check (status in ('ia', 'humano', 'pausada')),
  precisa_humano boolean not null default false,
  motivo text,
  quente boolean not null default false,
  respostas_ia int not null default 0,
  pendente_desde timestamptz,
  processando_em timestamptz,
  ultima_msg_usuario_at timestamptz,
  humano_ultimo_at timestamptz,
  ultima_resposta_ia_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ig_ai_conv_pendente on public.ig_ai_conversations (pendente_desde) where pendente_desde is not null;
create index if not exists ig_ai_conv_humano on public.ig_ai_conversations (precisa_humano, updated_at desc);

create table if not exists public.ig_ai_messages (
  id bigint generated always as identity primary key,
  igsid text not null,
  papel text not null check (papel in ('usuario', 'ia', 'humano')),
  texto text not null,
  mid text,
  modelo text,
  custo_brl numeric(10,5),
  at timestamptz not null default now()
);
create index if not exists ig_ai_msg_conv on public.ig_ai_messages (igsid, at desc);
create unique index if not exists ig_ai_msg_mid on public.ig_ai_messages (mid) where mid is not null;

-- Gasto de IA por dia (fuso de São Paulo).
create table if not exists public.ig_ai_usage (
  dia date primary key,
  custo_brl numeric(10,4) not null default 0,
  chamadas int not null default 0
);

-- Toda mensagem enviada pela API fica registrada: o eco que não estiver aqui foi escrito por alguém do time.
create table if not exists public.ig_sent_mids (
  mid text primary key,
  at timestamptz not null default now()
);

create or replace function public.ig_ai_add_usage(p_dia date, p_custo numeric)
returns void language sql security definer set search_path = public as $$
  insert into public.ig_ai_usage (dia, custo_brl, chamadas) values (p_dia, p_custo, 1)
  on conflict (dia) do update set custo_brl = ig_ai_usage.custo_brl + excluded.custo_brl, chamadas = ig_ai_usage.chamadas + 1;
$$;
revoke all on function public.ig_ai_add_usage(date, numeric) from public, anon, authenticated;

alter table public.ig_ai_config enable row level security;
alter table public.ig_ai_conversations enable row level security;
alter table public.ig_ai_messages enable row level security;
alter table public.ig_ai_usage enable row level security;
alter table public.ig_sent_mids enable row level security;
