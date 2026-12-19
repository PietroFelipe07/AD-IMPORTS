-- =====================================================================
-- AD IMPORTS · PAGAMENTOS · Parte 2 de 3 · Funções usadas SÓ pelo servidor do Netlify
-- PARA REVISÃO. Não foi executado em nenhum Supabase. Rode DEPOIS da parte 1.
-- Pode ser rodado mais de uma vez. NÃO altera create_order, confirm_payment, set_order_status,
-- adjust_stock, políticas ou tabelas existentes (só LÊ orders/order_items e, na confirmação, atualiza
-- orders/order_items/products/stock_movements exatamente como o botão "Confirmar pagamento" já faz).
--
-- Como o servidor se identifica (sem chave service_role): toda função abaixo exige o SEGREDO do servidor
-- como primeiro argumento e o confere com o hash guardado (parte 3). Sem o segredo certo => "Acesso negado".
-- Cada função faz uma coisa só, com validações próprias. Não existe função genérica de leitura/escrita.
-- =====================================================================

-- Confere o segredo (uso interno; ninguém chama direto)
create or replace function public._pay_check(p_secret text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_secret is null or length(p_secret) < 32 or length(p_secret) > 200
     or not exists (select 1 from public.payment_server_secret s
                    where s.secret_sha256 = encode(sha256(convert_to(p_secret, 'utf8')), 'hex')) then
    raise exception 'Acesso negado';
  end if;
end $$;
revoke all on function public._pay_check(text) from public, anon, authenticated;

-- 1) Lê o pedido da cliente (dono confirmado pelo servidor) para cobrar. O valor vem SEMPRE daqui.
create or replace function public.pay_load_order(p_secret text, p_number bigint, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare o public.orders%rowtype; v_sum bigint; v_items jsonb; v_pay jsonb;
begin
  perform public._pay_check(p_secret);
  select * into o from public.orders where number = p_number and user_id = p_user;
  if not found then raise exception 'Pedido não encontrado'; end if;
  select coalesce(sum(unit_cents::bigint * qty), 0),
         coalesce(jsonb_agg(jsonb_build_object('name', name, 'unit_cents', unit_cents, 'qty', qty) order by id), '[]'::jsonb)
    into v_sum, v_items from public.order_items where order_id = o.id;
  if v_sum <> o.total_cents then raise exception 'Total do pedido inconsistente'; end if;
  select to_jsonb(p) - 'mp_payment_id' into v_pay from public.payments p
   where p.order_id = o.id and p.status in ('creating','pending','processing') limit 1;
  return jsonb_build_object('order_id', o.id, 'number', o.number, 'status', o.status, 'paid', o.paid_at is not null,
                            'total_cents', o.total_cents, 'items', v_items, 'active_payment', v_pay);
end $$;

-- 2) Começa uma cobrança: cria (ou devolve) a ÚNICA cobrança ativa do pedido. Trava contra clique duplo.
create or replace function public.pay_begin(p_secret text, p_number bigint, p_user uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.orders%rowtype; v_sum bigint; pay public.payments%rowtype;
begin
  perform public._pay_check(p_secret);
  if p_method not in ('pix','card') then raise exception 'Forma de pagamento inválida'; end if;
  select * into o from public.orders where number = p_number and user_id = p_user for update;   -- trava o pedido
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.paid_at is not null or o.status not in ('awaiting_confirmation','awaiting_payment') then
    raise exception 'Este pedido não aceita pagamento online';
  end if;
  select coalesce(sum(unit_cents::bigint * qty), 0) into v_sum from public.order_items where order_id = o.id;
  if v_sum <> o.total_cents or o.total_cents <= 0 then raise exception 'Total do pedido inconsistente'; end if;

  select * into pay from public.payments where order_id = o.id and status in ('creating','pending','processing');
  if found then
    if pay.status = 'creating' and pay.created_at > now() - interval '2 minutes' then
      return jsonb_build_object('action', 'busy');                      -- outra requisição está criando agora
    end if;
    if pay.status = 'creating' then                                     -- travou antes de gravar: repete com a MESMA chave
      return jsonb_build_object('action', 'retry', 'payment_id', pay.id, 'method', pay.method,
                                'amount_cents', pay.amount_cents, 'order_id', o.id);
    end if;
    return jsonb_build_object('action', 'existing', 'payment_id', pay.id, 'method', pay.method, 'status', pay.status,
                              'amount_cents', pay.amount_cents, 'mp_order_id', pay.mp_order_id, 'order_id', o.id,
                              'pix_qr_code', pay.pix_qr_code, 'pix_qr_base64', pay.pix_qr_base64, 'pix_expires_at', pay.pix_expires_at);
  end if;

  insert into public.payments (order_id, method, amount_cents) values (o.id, p_method, o.total_cents) returning * into pay;
  if o.status = 'awaiting_confirmation' then update public.orders set status = 'awaiting_payment' where id = o.id; end if;
  return jsonb_build_object('action', 'create', 'payment_id', pay.id, 'method', pay.method,
                            'amount_cents', pay.amount_cents, 'order_id', o.id);
end $$;

-- 3) Grava o que o Mercado Pago respondeu ao criar a cobrança. NUNCA marca como pago (isso é só a função 4).
create or replace function public.pay_attach(p_secret text, p_payment uuid, p_mp_order text, p_mp_payment text,
  p_status text, p_detail text, p_qr text, p_qr64 text, p_expires timestamptz, p_installments integer, p_brand text, p_last4 text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._pay_check(p_secret);
  if p_mp_order is null or length(p_mp_order) > 100 then raise exception 'Dados inválidos'; end if;
  update public.payments set
      mp_order_id = coalesce(mp_order_id, p_mp_order),
      mp_payment_id = left(p_mp_payment, 100),
      status = case when p_status in ('pending','processing','failed','expired','canceled') then p_status else 'processing' end,
      status_detail = left(p_detail, 100),
      pix_qr_code = case when method = 'pix' then left(p_qr, 1000) end,
      pix_qr_base64 = case when method = 'pix' then left(p_qr64, 60000) end,
      pix_expires_at = p_expires,
      installments = p_installments, card_brand = left(p_brand, 30),
      card_last4 = case when p_last4 ~ '^[0-9]{4}$' then p_last4 end,
      updated_at = now()
    where id = p_payment and status in ('creating','pending','processing') and (mp_order_id is null or mp_order_id = p_mp_order);
  if not found then
    -- se a confirmação (webhook) chegou antes deste registro, o pagamento já está ligado a essa order: tudo certo
    if not exists (select 1 from public.payments where id = p_payment and mp_order_id = p_mp_order) then raise exception 'Pagamento não encontrado'; end if;
  end if;
end $$;

-- 4) Marca uma cobrança como cancelada/falha por decisão do SERVIDOR (ex.: cliente trocou Pix por cartão)
create or replace function public.pay_close(p_secret text, p_payment uuid, p_status text, p_detail text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._pay_check(p_secret);
  if p_status not in ('failed','canceled') then raise exception 'Status inválido'; end if;
  update public.payments set status = p_status, status_detail = left(p_detail, 100), updated_at = now()
   where id = p_payment and status in ('creating','pending','processing');
end $$;

-- 5) RESULTADO CONFIRMADO pelo Mercado Pago (o servidor já consultou a order lá e conferiu assinatura,
--    conta recebedora e moeda). Aqui o banco confere de novo valor e pedido, marca como pago e baixa o estoque UMA vez.
create or replace function public.pay_apply_result(p_secret text, p_event_key text, p_mp_order text, p_order uuid,
  p_status text, p_detail text, p_amount_cents integer, p_paid_cents integer, p_currency text, p_mp_payment text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare pay public.payments%rowtype; o public.orders%rowtype; it record; cur integer; v_short text := ''; v_oid uuid; v_cancel jsonb := '[]'::jsonb;
begin
  perform public._pay_check(p_secret);
  if p_status not in ('pending','processing','paid','failed','expired','canceled','refunded','charged_back') then raise exception 'Status inválido'; end if;
  if p_event_key is not null and exists (select 1 from public.payment_events where event_key = p_event_key) then
    return jsonb_build_object('result', 'duplicate_event');
  end if;

  -- mesma ordem de travas das outras funções: primeiro o PEDIDO, depois a cobrança
  select order_id into v_oid from public.payments where mp_order_id = p_mp_order;
  if v_oid is null then
    -- a cobrança foi criada no Mercado Pago mas o servidor não chegou a gravar o id (queda no meio): liga pelo pedido de referência
    select order_id into v_oid from public.payments where order_id = p_order and mp_order_id is null and status = 'creating' limit 1;
  end if;
  if v_oid is null then raise exception 'Pagamento ainda não registrado'; end if;   -- erro => o Mercado Pago tenta de novo depois
  select * into o from public.orders where id = v_oid for update;
  if p_order is distinct from o.id then raise exception 'Pedido não confere'; end if;
  select * into pay from public.payments where (mp_order_id = p_mp_order or (mp_order_id is null and status = 'creating' and order_id = o.id)) order by (mp_order_id is not null) desc limit 1 for update;
  if not found then raise exception 'Pagamento ainda não registrado'; end if;
  if pay.mp_order_id is null then update public.payments set mp_order_id = p_mp_order where id = pay.id; pay.mp_order_id := p_mp_order; end if;

  if p_status = 'paid' then
    if p_currency is distinct from 'BRL' or p_amount_cents is distinct from pay.amount_cents or o.total_cents <> pay.amount_cents
       or p_paid_cents is null or p_paid_cents < pay.amount_cents then
      update public.payments set needs_attention = true, attention_reason = 'Valor/moeda do Mercado Pago não confere com o pedido. NÃO foi marcado como pago.', updated_at = now() where id = pay.id;
      insert into public.payment_events (event_key, mp_order_id, action, outcome) values (coalesce(p_event_key, gen_random_uuid()::text), p_mp_order, p_status, 'valor_nao_confere');
      return jsonb_build_object('result', 'amount_mismatch');
    end if;
    if pay.status = 'paid' then
      insert into public.payment_events (event_key, mp_order_id, action, outcome) values (coalesce(p_event_key, gen_random_uuid()::text), p_mp_order, p_status, 'ja_pago');
      return jsonb_build_object('result', 'already_paid');
    end if;
    if o.paid_at is not null then
      v_short := 'Pedido já estava pago (confirmação manual). Há um pagamento online duplicado: estornar no Mercado Pago.';
    elsif o.status = 'cancelled' then
      v_short := 'Pagamento recebido em pedido CANCELADO: estornar no Mercado Pago ou reativar o pedido.';
    else
      for it in select * from public.order_items where order_id = o.id and product_id is not null and not stock_deducted loop
        select stock into cur from public.products where id = it.product_id for update;
        if cur is not null then
          if cur < it.qty then
            v_short := v_short || 'Estoque insuficiente de "' || it.name || '" (tem ' || cur || ', pedido ' || it.qty || '). ';
          else
            update public.products set stock = stock - it.qty where id = it.product_id;
            update public.order_items set stock_deducted = true where id = it.id;
            insert into public.stock_movements (product_id, delta, reason, order_id, created_by)
            values (it.product_id, -it.qty, 'venda_online_confirmada', o.id, null);
          end if;
        end if;
      end loop;
      update public.orders set status = 'paid', paid_at = now() where id = o.id;
    end if;
    select coalesce(jsonb_agg(mp_order_id), '[]'::jsonb) into v_cancel from public.payments
      where order_id = o.id and id <> pay.id and status in ('creating','pending','processing') and mp_order_id is not null;
    update public.payments set status = 'canceled', status_detail = 'outro_pagamento_confirmado', updated_at = now()
      where order_id = o.id and id <> pay.id and status in ('creating','pending','processing');
    update public.payments set status = 'paid', status_detail = left(p_detail, 100), paid_amount_cents = p_paid_cents,
        mp_payment_id = coalesce(left(p_mp_payment, 100), mp_payment_id), paid_at = now(), updated_at = now(),
        needs_attention = (v_short <> ''), attention_reason = nullif(v_short, '')
      where id = pay.id;
    insert into public.payment_events (event_key, mp_order_id, action, outcome) values (coalesce(p_event_key, gen_random_uuid()::text), p_mp_order, p_status, 'pago');
    return jsonb_build_object('result', 'paid', 'needs_attention', v_short <> '', 'cancel_mp_orders', v_cancel);
  end if;

  -- demais status: atualiza a cobrança; um pagamento já confirmado só pode virar estornado/contestado
  if pay.status = 'paid' and p_status not in ('refunded','charged_back') then
    insert into public.payment_events (event_key, mp_order_id, action, outcome) values (coalesce(p_event_key, gen_random_uuid()::text), p_mp_order, p_status, 'ignorado');
    return jsonb_build_object('result', 'ignored');
  end if;
  update public.payments set status = p_status, status_detail = left(p_detail, 100), updated_at = now(),
      needs_attention = needs_attention or p_status in ('refunded','charged_back'),
      attention_reason = case when p_status in ('refunded','charged_back') then 'Pagamento ' || p_status || ': conferir o pedido e o estoque manualmente.' else attention_reason end
    where id = pay.id;
  insert into public.payment_events (event_key, mp_order_id, action, outcome) values (coalesce(p_event_key, gen_random_uuid()::text), p_mp_order, p_status, 'atualizado');
  return jsonb_build_object('result', 'updated');
end $$;

-- Permissões: o servidor usa a chave pública (papel anon), então o acesso é liberado, mas CADA função exige o segredo.
revoke all on function public.pay_load_order(text, bigint, uuid) from public;
revoke all on function public.pay_begin(text, bigint, uuid, text) from public;
revoke all on function public.pay_attach(text, uuid, text, text, text, text, text, text, timestamptz, integer, text, text) from public;
revoke all on function public.pay_close(text, uuid, text, text) from public;
revoke all on function public.pay_apply_result(text, text, text, uuid, text, text, integer, integer, text, text) from public;
grant execute on function public.pay_load_order(text, bigint, uuid) to anon, authenticated;
grant execute on function public.pay_begin(text, bigint, uuid, text) to anon, authenticated;
grant execute on function public.pay_attach(text, uuid, text, text, text, text, text, text, timestamptz, integer, text, text) to anon, authenticated;
grant execute on function public.pay_close(text, uuid, text, text) to anon, authenticated;
grant execute on function public.pay_apply_result(text, text, text, uuid, text, text, integer, integer, text, text) to anon, authenticated;
