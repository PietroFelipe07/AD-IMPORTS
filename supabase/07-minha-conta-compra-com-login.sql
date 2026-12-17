-- =====================================================================
-- AD IMPORTS · 07 · Minha Conta (perfil) e compra somente com login
-- Rode no SQL Editor do Supabase DEPOIS do 06. Pode rodar mais de uma vez.
-- Não apaga nem altera dados existentes.
-- =====================================================================

-- 1) Perfil do cliente: cada um lê e altera SÓ o próprio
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
create policy profiles_own_select on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_own_insert on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_own_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

-- 2) Pedidos: o cliente só LÊ os próprios (políticas do 06). Nenhuma permissão de escrita para
--    cliente comum: status, pagamento e itens só mudam pelas funções do administrador.
--    (A política orders_admin_all continua valendo somente para quem está na tabela admins.)

-- 3) Comprar exige login: o banco recusa pedido sem conta (não depende do navegador)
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
  if auth.uid() is null then raise exception 'Faça login para finalizar a compra'; end if;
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
revoke all on function public.create_order(text, text, jsonb, jsonb) from public, anon;
grant execute on function public.create_order(text, text, jsonb, jsonb) to authenticated;

-- 4) Conferência (só consulta): pedidos antigos sem dono. Não são ligados automaticamente
--    a nenhuma conta, pois não há como saber com certeza de quem são.
-- select number, customer_name, phone, status, created_at from public.orders where user_id is null order by number;
