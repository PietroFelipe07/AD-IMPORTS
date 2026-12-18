-- =====================================================================
-- AD IMPORTS · 09 · Embalagem dos produtos (peso e medidas) para o frete
-- PARA REVISÃO. Rode no SQL Editor do Supabase somente depois de aprovar.
-- Pode ser rodado mais de uma vez.
--
-- O que faz:
--   1) Acrescenta 4 colunas OPCIONAIS em public.products (peso e medidas do
--      pacote). Todas ficam VAZIAS: nenhum produto recebe valor.
--   2) Cria a função de leitura public.shipping_packages, usada só pelo
--      servidor do site para montar a cotação de frete.
--
-- O que NÃO faz:
--   - Não cria tabelas, não altera políticas RLS, não altera a view catalog.
--   - Não mexe em pedidos, estoque, pagamento, avaliações, favoritos ou perfis.
--   - Não apaga nem altera nenhum dado existente.
-- =====================================================================

-- 1) Colunas de embalagem (NULL = ainda não medido; o frete fica indisponível)
alter table public.products add column if not exists weight_g  integer      check (weight_g  is null or (weight_g  > 0 and weight_g  <= 30000));  -- gramas
alter table public.products add column if not exists height_cm numeric(6,1) check (height_cm is null or (height_cm > 0 and height_cm <= 200));    -- centímetros
alter table public.products add column if not exists width_cm  numeric(6,1) check (width_cm  is null or (width_cm  > 0 and width_cm  <= 200));    -- centímetros
alter table public.products add column if not exists length_cm numeric(6,1) check (length_cm is null or (length_cm > 0 and length_cm <= 200));    -- centímetros

-- 2) Leitura para a cotação: devolve só o necessário (sem estoque, sem custos, sem dados de clientes)
create or replace function public.shipping_packages(p_items jsonb)
returns table (id uuid, qty integer, unit_cents integer, weight_g integer, height_cm numeric, width_cm numeric, length_cm numeric)
language sql stable security definer set search_path = public as $$
  select p.id,
         greatest(1, least(20, (i.value->>'qty')::int)),
         coalesce(p.promo_price_cents, p.price_cents),
         p.weight_g, p.height_cm, p.width_cm, p.length_cm
  from (select value from jsonb_array_elements(p_items) limit 30) i
  join public.products p on p.id = (i.value->>'id')::uuid and p.visible;
$$;
revoke all on function public.shipping_packages(jsonb) from public;
grant execute on function public.shipping_packages(jsonb) to anon, authenticated;
