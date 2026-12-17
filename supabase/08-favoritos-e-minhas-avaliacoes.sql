-- =====================================================================
-- AD IMPORTS · 08 · Favoritos + leitura das próprias avaliações
-- Rode no SQL Editor do Supabase. Pode ser rodado mais de uma vez.
-- Cria SOMENTE a tabela public.favorites (com RLS) e, se a tabela
-- public.reviews já existir (SQL 06), permite ao cliente LER as próprias
-- avaliações. Não altera orders, products, funções de checkout, pagamento
-- ou estoque, nem apaga qualquer dado.
-- =====================================================================

-- 1) Favoritos: um perfume por cliente (chave composta evita duplicar)
create table if not exists public.favorites (
  user_id    uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index if not exists favorites_user_idx on public.favorites (user_id, created_at desc);

alter table public.favorites enable row level security;

drop policy if exists favorites_own_select on public.favorites;
drop policy if exists favorites_own_insert on public.favorites;
drop policy if exists favorites_own_delete on public.favorites;

create policy favorites_own_select on public.favorites
  for select to authenticated using (user_id = auth.uid());
create policy favorites_own_insert on public.favorites
  for insert to authenticated with check (user_id = auth.uid());
create policy favorites_own_delete on public.favorites
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.favorites from anon, authenticated;
grant select, insert, delete on public.favorites to authenticated;

-- 2) Minhas Avaliações: o cliente lê só as próprias (a tabela reviews vem do SQL 06).
--    Só leitura: ele continua sem poder inserir, alterar ou apagar direto na tabela.
do $$
begin
  if to_regclass('public.reviews') is not null then
    drop policy if exists reviews_own_select on public.reviews;
    create policy reviews_own_select on public.reviews
      for select to authenticated using (user_id = auth.uid());
    grant select on public.reviews to authenticated;
  end if;
end $$;
