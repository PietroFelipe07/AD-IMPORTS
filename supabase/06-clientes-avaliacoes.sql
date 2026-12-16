-- =====================================================================
-- AD IMPORTS — 06: clientes, pedidos do cliente e avaliações
-- Rode UMA vez no SQL Editor do Supabase (pode repetir sem problema).
-- Só ACRESCENTA coisas: não apaga nem altera produtos, preços, estoque ou pedidos.
-- =====================================================================

-- 1) Pedido ligado à conta do cliente (quando ele estiver logado)
alter table public.orders add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists orders_user on public.orders(user_id, created_at desc);

drop policy if exists orders_own_select on public.orders;
create policy orders_own_select on public.orders for select to authenticated using (user_id = auth.uid());
drop policy if exists order_items_own_select on public.order_items;
create policy order_items_own_select on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

-- create_order: igual ao anterior, mas grava o dono do pedido quando há login (visitante continua podendo pedir)
create or replace function public.create_order(p_name text, p_phone text, p_address jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone,''), '\D', '', 'g');
  v_name  text := btrim(coalesce(p_name,''));
  v_total integer := 0;
  v_id    uuid;
  v_num   bigint;
  it      jsonb;
  pr      public.products%rowtype;
  v_qty   integer;
begin
  if length(v_name) < 5 or length(v_name) > 120 then raise exception 'Nome inválido'; end if;
  if length(v_phone) not between 10 and 11 then raise exception 'Telefone inválido'; end if;
  if jsonb_typeof(p_address) <> 'object' or coalesce(p_address->>'street','') = '' or coalesce(p_address->>'city','') = '' then
    raise exception 'Endereço inválido';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Itens inválidos'; end if;
  if (select count(*) from public.orders where phone = v_phone and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'Muitos pedidos em pouco tempo';
  end if;

  insert into public.orders (customer_name, phone, address, total_cents)
  values (v_name, v_phone, jsonb_build_object(
      'cep', left(regexp_replace(coalesce(p_address->>'cep',''), '\D', '', 'g'), 8),
      'street', left(p_address->>'street', 120), 'number', left(coalesce(p_address->>'number',''), 15),
      'district', left(coalesce(p_address->>'district',''), 80), 'city', left(p_address->>'city', 80),
      'state', left(coalesce(p_address->>'state',''), 2), 'complement', left(coalesce(p_address->>'complement',''), 60)), 0)
  returning id, number into v_id, v_num;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'qty')::int;
    if v_qty is null or v_qty not between 1 and 20 then raise exception 'Quantidade inválida'; end if;
    select * into pr from public.products where id = (it->>'id')::uuid and visible;
    if not found then raise exception 'Produto indisponível'; end if;
    if pr.sold_out or pr.stock = 0 or (pr.stock is not null and v_qty > pr.stock) then
      raise exception 'Produto sem estoque suficiente: %', pr.name;
    end if;
    insert into public.order_items (order_id, product_id, name, unit_cents, qty)
    values (v_id, pr.id, pr.name, coalesce(pr.promo_price_cents, pr.price_cents), v_qty);
    v_total := v_total + coalesce(pr.promo_price_cents, pr.price_cents) * v_qty;
  end loop;

  update public.orders set total_cents = v_total, user_id = auth.uid() where id = v_id;
  return jsonb_build_object('number', v_num, 'total_cents', v_total);
end $$;
revoke all on function public.create_order(text, text, jsonb, jsonb) from public;
grant execute on function public.create_order(text, text, jsonb, jsonb) to anon, authenticated;

-- 2) Avaliações
create table if not exists public.reviews (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.products(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  author_name   text not null,
  rating        smallint not null check (rating between 1 and 5),
  comment       text check (comment is null or char_length(comment) <= 1000),
  visible       boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (order_item_id)                       -- uma avaliação por item comprado
);
create index if not exists reviews_product on public.reviews(product_id, created_at desc);
alter table public.reviews enable row level security;
drop policy if exists reviews_admin_all on public.reviews;
create policy reviews_admin_all on public.reviews for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.reviews from anon, authenticated;
grant select, update, delete on public.reviews to authenticated;   -- só o admin passa pela política

-- Leitura pública SEM dados pessoais (só "Maria S.", nota, texto e data)
create or replace view public.product_reviews as
select r.id, r.product_id, r.author_name as author, r.rating, r.comment, r.created_at
from public.reviews r where r.visible;
create or replace view public.product_rating as
select r.product_id,
       round(avg(r.rating)::numeric, 1) as average,
       count(*)::int as total,
       count(*) filter (where r.rating = 5)::int as n5,
       count(*) filter (where r.rating = 4)::int as n4,
       count(*) filter (where r.rating = 3)::int as n3,
       count(*) filter (where r.rating = 2)::int as n2,
       count(*) filter (where r.rating = 1)::int as n1
from public.reviews r where r.visible group by r.product_id;
grant select on public.product_reviews, public.product_rating to anon, authenticated;

-- Quantas compras pagas deste perfume ainda não foram avaliadas pelo cliente logado
create or replace function public.can_review(p_product uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then 0 else (
    select count(*)::int from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where oi.product_id = p_product and o.user_id = auth.uid()
      and o.paid_at is not null and o.status <> 'cancelled'
      and not exists (select 1 from public.reviews r where r.order_item_id = oi.id)) end;
$$;

-- Criar avaliação: só com compra PAGA (confirmada pelo administrador) e sem duplicar a mesma compra
create or replace function public.create_review(p_product uuid, p_rating integer, p_comment text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_item uuid; v_name text; v_first text; v_last text; v_id uuid;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  if v_uid is null then raise exception 'Faça login para avaliar.'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Escolha uma nota de 1 a 5.'; end if;
  if v_comment is not null and char_length(v_comment) > 1000 then raise exception 'O comentário pode ter no máximo 1000 caracteres.'; end if;
  select oi.id, o.customer_name into v_item, v_name
  from public.order_items oi join public.orders o on o.id = oi.order_id
  where oi.product_id = p_product and o.user_id = v_uid and o.paid_at is not null and o.status <> 'cancelled'
    and not exists (select 1 from public.reviews r where r.order_item_id = oi.id)
  order by o.paid_at limit 1;
  if v_item is null then
    raise exception 'Só é possível avaliar um perfume depois de uma compra confirmada, e uma vez por compra.';
  end if;
  v_first := initcap(split_part(btrim(v_name), ' ', 1));
  v_last  := nullif(regexp_replace(btrim(v_name), '^.*\s', ''), btrim(v_name));
  insert into public.reviews (product_id, user_id, order_item_id, author_name, rating, comment)
  values (p_product, v_uid, v_item, case when v_last is null then v_first else v_first || ' ' || upper(left(v_last, 1)) || '.' end, p_rating, v_comment)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.can_review(uuid), public.create_review(uuid, integer, text) from public, anon;
grant execute on function public.can_review(uuid), public.create_review(uuid, integer, text) to authenticated;
