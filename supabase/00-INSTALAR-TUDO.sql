-- AD IMPORTS: instala tudo de uma vez (banco + segurança + produtos iniciais). Cole no SQL Editor e clique Run.
-- =====================================================================
-- AD IMPORTS — banco de dados, permissões e funções (Supabase / Postgres)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em RUN.
-- Pode ser executado de novo sem apagar dados.
-- =====================================================================

-- ---------- Administradores ----------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;   -- sem policies: ninguém lê pela API

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------- Produtos ----------
create table if not exists public.products (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(btrim(name)) > 0),
  brand             text,
  category          text not null default 'arabe'
                    check (category in ('arabe','feminino','masculino','importado','kit')),
  kind_label        text,                       -- texto pequeno do card (opcional)
  volume_ml         integer check (volume_ml is null or volume_ml > 0),
  concentration     text,
  description       text,
  notes             text,                       -- notas olfativas
  reference         text,                       -- inspiração / referência olfativa
  price_cents       integer not null check (price_cents > 0),
  promo_price_cents integer check (promo_price_cents is null or (promo_price_cents > 0 and promo_price_cents < price_cents)),
  images            text[] not null default '{}',
  stock             integer check (stock is null or stock >= 0),   -- NULL = sem controle de estoque
  sold_out          boolean not null default false,                -- "marcar como esgotado"
  visible           boolean not null default true,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.products enable row level security;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

drop policy if exists products_admin_all on public.products;
create policy products_admin_all on public.products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Vitrine pública: só produtos visíveis e SEM expor o número exato do estoque.
create or replace view public.catalog as
select
  p.id, p.name, p.brand, p.category, p.kind_label, p.volume_ml, p.concentration,
  p.description, p.notes, p.reference, p.price_cents, p.promo_price_cents,
  coalesce(p.promo_price_cents, p.price_cents) as final_price_cents,
  p.images, p.sort_order, p.created_at,
  case when p.sold_out or p.stock = 0 then 'sold_out'
       when p.stock = 1 then 'last_unit'
       when p.stock = 2 then 'last_units'
       else 'available' end as availability,
  (p.stock is not null) as tracked,
  case when p.stock is null then null else least(p.stock, 10) end as max_qty
from public.products p
where p.visible;

-- ---------- Pedidos ----------
create table if not exists public.orders (
  id            uuid primary key default gen_random_uuid(),
  number        bigint generated always as identity,
  status        text not null default 'awaiting_confirmation'
                check (status in ('awaiting_confirmation','awaiting_payment','paid','preparing','shipped','completed','cancelled')),
  customer_name text not null,
  phone         text not null,
  address       jsonb not null,
  total_cents   integer not null check (total_cents >= 0),
  paid_at       timestamptz,
  created_at    timestamptz not null default now()
);
create table if not exists public.order_items (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders(id) on delete cascade,
  product_id     uuid references public.products(id) on delete set null,
  name           text not null,
  unit_cents     integer not null check (unit_cents >= 0),
  qty            integer not null check (qty between 1 and 20),
  stock_deducted boolean not null default false
);
create index if not exists order_items_order on public.order_items(order_id);
create index if not exists orders_created on public.orders(created_at desc);
create index if not exists orders_phone on public.orders(phone, created_at desc);

create table if not exists public.stock_movements (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  delta      integer not null,
  reason     text not null,
  order_id   uuid,
  created_by uuid,
  created_at timestamptz not null default now()
);

alter table public.orders          enable row level security;
alter table public.order_items     enable row level security;
alter table public.stock_movements enable row level security;
drop policy if exists orders_admin_all on public.orders;
drop policy if exists order_items_admin_all on public.order_items;
drop policy if exists stock_movements_admin_read on public.stock_movements;
create policy orders_admin_all      on public.orders          for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy order_items_admin_all on public.order_items     for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy stock_movements_admin_read on public.stock_movements for select to authenticated using (public.is_admin());

-- ---------- Função pública: registrar pedido vindo do site ----------
-- Os preços são SEMPRE lidos do banco (o navegador não manda preço). Não mexe no estoque.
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

  update public.orders set total_cents = v_total where id = v_id;
  return jsonb_build_object('number', v_num, 'total_cents', v_total);
end $$;

-- ---------- Funções do administrador ----------
-- Confirmar pagamento: baixa o estoque (só dos produtos com controle) e marca o pedido como Pago.
create or replace function public.confirm_payment(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype; it record; cur integer;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.status = 'cancelled' then raise exception 'Pedido cancelado não pode ser confirmado'; end if;
  if o.paid_at is not null then raise exception 'Pagamento já confirmado'; end if;

  for it in select * from public.order_items where order_id = p_order and product_id is not null loop
    select stock into cur from public.products where id = it.product_id for update;
    if cur is not null then
      if cur < it.qty then
        raise exception 'Estoque insuficiente de "%": tem %, o pedido pede %', it.name, cur, it.qty;
      end if;
      update public.products set stock = stock - it.qty where id = it.product_id;
      update public.order_items set stock_deducted = true where id = it.id;
      insert into public.stock_movements (product_id, delta, reason, order_id, created_by)
      values (it.product_id, -it.qty, 'venda_confirmada', p_order, auth.uid());
    end if;
  end loop;
  update public.orders set status = 'paid', paid_at = now() where id = p_order;
end $$;

-- Mudar o status (regras: pagamento só pelo botão "confirmar"; cancelar devolve o estoque baixado).
create or replace function public.set_order_status(p_order uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare o public.orders%rowtype; it record;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  if p_status not in ('awaiting_confirmation','awaiting_payment','preparing','shipped','completed','cancelled') then
    raise exception 'Status inválido (para Pago use "Confirmar pagamento")';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.status = 'cancelled' then raise exception 'Pedido cancelado não pode ser alterado'; end if;
  if p_status in ('preparing','shipped','completed') and o.paid_at is null then
    raise exception 'Confirme o pagamento antes de avançar o pedido';
  end if;
  if p_status in ('awaiting_confirmation','awaiting_payment') and o.paid_at is not null then
    raise exception 'Pedido já pago não pode voltar para aguardando';
  end if;
  if p_status = 'cancelled' then
    for it in select * from public.order_items where order_id = p_order and stock_deducted loop
      if it.product_id is not null then
        update public.products set stock = coalesce(stock, 0) + it.qty where id = it.product_id;
        insert into public.stock_movements (product_id, delta, reason, order_id, created_by)
        values (it.product_id, it.qty, 'pedido_cancelado', p_order, auth.uid());
      end if;
      update public.order_items set stock_deducted = false where id = it.id;
    end loop;
  end if;
  update public.orders set status = p_status where id = p_order;
end $$;

-- Entrada/saída manual de estoque (ex.: chegaram 10 perfumes novos => +10).
create or replace function public.adjust_stock(p_product uuid, p_delta integer, p_reason text default 'ajuste_manual')
returns integer language plpgsql security definer set search_path = public as $$
declare cur integer; novo integer;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  select stock into cur from public.products where id = p_product for update;
  if not found then raise exception 'Produto não encontrado'; end if;
  novo := coalesce(cur, 0) + p_delta;
  if novo < 0 then raise exception 'O estoque não pode ficar negativo'; end if;
  update public.products set stock = novo where id = p_product;
  insert into public.stock_movements (product_id, delta, reason, created_by)
  values (p_product, p_delta, coalesce(nullif(btrim(p_reason), ''), 'ajuste_manual'), auth.uid());
  return novo;
end $$;

-- ---------- Quem pode o quê ----------
revoke all on public.admins, public.products, public.orders, public.order_items, public.stock_movements from anon;
revoke all on public.admins from authenticated;
grant select on public.catalog to anon, authenticated;
grant select, insert, update, delete on public.products, public.orders, public.order_items to authenticated;
grant select on public.stock_movements to authenticated;

revoke all on function public.create_order(text, text, jsonb, jsonb) from public;
revoke all on function public.confirm_payment(uuid) from public;
revoke all on function public.set_order_status(uuid, text) from public;
revoke all on function public.adjust_stock(uuid, integer, text) from public;
revoke all on function public.is_admin() from public;
grant execute on function public.create_order(text, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.confirm_payment(uuid) to authenticated;
grant execute on function public.set_order_status(uuid, text) to authenticated;
grant execute on function public.adjust_stock(uuid, integer, text) to authenticated;
grant execute on function public.is_admin() to authenticated;

-- ---------- Armazenamento das fotos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists produtos_admin_select on storage.objects;
drop policy if exists produtos_admin_insert on storage.objects;
drop policy if exists produtos_admin_update on storage.objects;
drop policy if exists produtos_admin_delete on storage.objects;
create policy produtos_admin_select on storage.objects for select to authenticated using (bucket_id = 'produtos' and public.is_admin());
create policy produtos_admin_insert on storage.objects for insert to authenticated with check (bucket_id = 'produtos' and public.is_admin());
create policy produtos_admin_update on storage.objects for update to authenticated using (bucket_id = 'produtos' and public.is_admin());
create policy produtos_admin_delete on storage.objects for delete to authenticated using (bucket_id = 'produtos' and public.is_admin());

-- =====================================================================
-- AD IMPORTS — produtos iniciais (os mesmos que já estão no site)
-- Rode UMA vez, depois do arquivo 01. Só insere se a tabela estiver vazia.
-- Estoque começa SEM controle (em branco): defina as quantidades reais no painel.
-- =====================================================================
insert into public.products
  (name, brand, category, kind_label, volume_ml, concentration, description, notes, reference, price_cents, sort_order, images)
select * from (values
  ($q$Liberal L'Eau Nue$q$, $q$Yves Saint Laurent$q$, $q$arabe$q$, $q$Perfume importado$q$, 100, $q$Eau de Parfum$q$, $q$Perfume importado Eau de Parfum, na apresentação comercial de 100 ml, inspirado em Libre L'Absolu Platine.$q$, null, $q$Inspiração: Libre L'Absolu Platine, Yves Saint Laurent$q$, 29990, 1, array['/img/produtos/liberal-l-eau-nue.webp']::text[]),
  ($q$Scuderia Ferrari Black$q$, null, $q$arabe$q$, $q$Perfume importado masculino$q$, 125, $q$Eau de Toilette$q$, $q$Perfume importado masculino Eau de Toilette.$q$, $q$Bergamota, limão, hortelã, lavanda, rosa, especiarias, âmbar, cedro, baunilha e musk.$q$, null, 27500, 2, array['/img/produtos/scuderia-ferrari-black.webp']::text[]),
  ($q$Arabia The Beauty$q$, $q$Le Chameau$q$, $q$arabe$q$, $q$Perfume árabe$q$, 25, $q$Eau de Parfum$q$, $q$Uma fragrância sofisticada e envolvente, com personalidade marcante e apresentação luxuosa. Uma excelente opção para quem aprecia perfumes orientais.$q$, null, null, 32499, 3, array['/img/produtos/arabia-the-beauty.webp']::text[]),
  ($q$Smoky Coffee$q$, $q$Almas$q$, $q$arabe$q$, $q$Perfume árabe$q$, 100, $q$Eau de Parfum$q$, $q$Perfume árabe Eau de Parfum inspirado em Tom Ford Café Rose.$q$, $q$Ameixa, davana, rum, jasmim, flores brancas, âmbar, musk, baunilha e patchouli.$q$, $q$Inspiração: Tom Ford Café Rose$q$, 27500, 4, array['/img/produtos/smoky-coffee.webp']::text[]),
  ($q$Smoky Mango$q$, $q$Almas$q$, $q$arabe$q$, $q$Perfume árabe$q$, 100, $q$Eau de Parfum$q$, $q$Fragrância oriental frutada.$q$, $q$Manga, gengibre, limão, frutas vermelhas, cumarina, jasmim, cedro, musk, âmbar e cypriol.$q$, null, 27500, 5, array['/img/produtos/smoky-mango.webp']::text[]),
  ($q$Delilah Viola$q$, $q$Maison Alhambra$q$, $q$feminino$q$, $q$Perfume árabe feminino$q$, 100, $q$Eau de Parfum$q$, $q$Perfume árabe feminino Eau de Parfum, com referência olfativa em Palatine, da Parfums de Marly.$q$, null, $q$Referência olfativa: Palatine, Parfums de Marly$q$, 29990, 6, array['/img/produtos/delilah-viola.webp']::text[]),
  ($q$Reyna Pour Femme$q$, null, $q$feminino$q$, $q$Perfume árabe feminino$q$, 100, $q$Eau de Parfum$q$, $q$Perfume árabe feminino Eau de Parfum, com referência olfativa em Oriana, da Parfums de Marly.$q$, null, $q$Referência olfativa: Oriana, Parfums de Marly$q$, 29990, 7, array['/img/produtos/reyna-pour-femme.webp']::text[]),
  ($q$Vanilla Voyage$q$, $q$Maison Asrar$q$, $q$feminino$q$, $q$Perfume feminino$q$, 100, $q$Eau de Parfum$q$, $q$Fragrância envolvente e sofisticada, combinando baunilha, notas cremosas e amadeiradas.$q$, $q$Baunilha, caramelo e notas amadeiradas.$q$, null, 43000, 8, array['/img/produtos/vanilla-voyage.webp']::text[]),
  ($q$Dream Jasmine$q$, $q$Brand Collection Nº 362$q$, $q$feminino$q$, $q$Perfume feminino$q$, 25, $q$Eau de Parfum$q$, $q$Perfume feminino Eau de Parfum inspirado em J'adore, da Dior.$q$, null, $q$Inspiração: J'adore, Dior$q$, 9000, 9, array['/img/produtos/dream-jasmine.webp']::text[])
) as v(name, brand, category, kind_label, volume_ml, concentration, description, notes, reference, price_cents, sort_order, images)
where not exists (select 1 from public.products);
