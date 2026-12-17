-- =====================================================================
-- AD IMPORTS · 07a · SOMENTE a tabela de perfil (Minha Conta)
-- Cria apenas public.profiles + RLS. Não toca em orders, order_items,
-- products, funções de checkout/pagamento/estoque nem em dados existentes.
-- Pode ser rodado mais de uma vez.
-- =====================================================================

create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text check (full_name is null or char_length(full_name) between 2 and 120),
  phone      text check (phone is null or phone ~ '^[0-9]{10,11}$'),
  address    jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists profiles_own_select on public.profiles;
drop policy if exists profiles_own_insert on public.profiles;
drop policy if exists profiles_own_update on public.profiles;

create policy profiles_own_select on public.profiles
  for select to authenticated using (id = auth.uid());
create policy profiles_own_insert on public.profiles
  for insert to authenticated with check (id = auth.uid());
create policy profiles_own_update on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- visitantes sem login não têm acesso algum; clientes só leem/gravam (nunca apagam)
revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
