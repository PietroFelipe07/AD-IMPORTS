-- =====================================================================
-- AD IMPORTS · PAGAMENTOS · Parte 1 de 3 · Tabelas
-- PARA REVISÃO. Não foi executado em nenhum Supabase.
-- Pode ser rodado mais de uma vez. NÃO altera nenhuma tabela, função ou política existente.
--
-- Cria 3 tabelas NOVAS:
--   payments               uma linha por tentativa de cobrança (Pix ou cartão), ligada a um pedido
--   payment_events         notificações do Mercado Pago já processadas (evita processar duas vezes)
--   payment_server_secret  guarda SOMENTE o hash (SHA-256) do segredo do servidor; nunca o segredo
--
-- Não guarda CPF, número de cartão, CVV nem token de cartão. Do cartão guarda só bandeira e 4 últimos dígitos.
-- =====================================================================

create table if not exists public.payments (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references public.orders(id) on delete restrict,
  method             text not null check (method in ('pix','card')),
  status             text not null default 'creating'
                     check (status in ('creating','pending','processing','paid','failed','expired','canceled','refunded','charged_back')),
  status_detail      text,
  amount_cents       integer not null check (amount_cents > 0),   -- valor do PEDIDO, lido do banco (nunca do navegador)
  paid_amount_cents  integer,                                     -- quanto o cliente pagou de fato (pode incluir juros do parcelamento)
  installments       integer check (installments is null or installments between 1 and 36),
  card_brand         text,
  card_last4         text check (card_last4 is null or card_last4 ~ '^[0-9]{4}$'),
  mp_order_id        text unique,                                 -- id da order no Mercado Pago
  mp_payment_id      text,
  pix_qr_code        text,                                        -- "Copia e Cola"
  pix_qr_base64      text,                                        -- imagem do QR Code
  pix_expires_at     timestamptz,
  needs_attention    boolean not null default false,              -- algo que o administrador precisa conferir
  attention_reason   text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  paid_at            timestamptz
);
create index if not exists payments_order on public.payments(order_id, created_at desc);
-- Proteção contra cobrança duplicada: só pode existir UMA cobrança em andamento por pedido.
create unique index if not exists payments_one_active_per_order
  on public.payments(order_id) where status in ('creating','pending','processing');

create table if not exists public.payment_events (
  event_key    text primary key,                 -- id da notificação do Mercado Pago
  mp_order_id  text,
  action       text,
  outcome      text,
  received_at  timestamptz not null default now()
);

create table if not exists public.payment_server_secret (
  id             boolean primary key default true check (id),   -- só pode existir 1 linha
  secret_sha256  text not null check (secret_sha256 ~ '^[0-9a-f]{64}$'),
  updated_at     timestamptz not null default now()
);

-- ---------- Segurança (RLS) ----------
alter table public.payments              enable row level security;
alter table public.payment_events        enable row level security;
alter table public.payment_server_secret enable row level security;

drop policy if exists payments_own_select   on public.payments;
drop policy if exists payments_admin_select on public.payments;
create policy payments_own_select on public.payments for select to authenticated
  using (exists (select 1 from public.orders o where o.id = payments.order_id and o.user_id = auth.uid()));
create policy payments_admin_select on public.payments for select to authenticated using (public.is_admin());

drop policy if exists payment_events_admin_select on public.payment_events;
create policy payment_events_admin_select on public.payment_events for select to authenticated using (public.is_admin());
-- payment_server_secret: nenhuma política = ninguém lê pela API (só as funções do servidor, parte 2).

-- Ninguém grava nessas tabelas direto pela API; só as funções da parte 2 gravam.
revoke all on public.payments, public.payment_events, public.payment_server_secret from anon, authenticated;
grant select on public.payments       to authenticated;   -- limitado pelas políticas acima
grant select on public.payment_events to authenticated;   -- só administrador (política)
