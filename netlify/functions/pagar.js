/* Cria a cobrança (Pix ou cartão) de UM pedido do cliente logado, na API Orders do Mercado Pago.
 * O valor vem do banco (pay_begin/pay_load_order); o navegador só diz o número do pedido e a forma de pagamento.
 * Cartão: o navegador manda só o TOKEN gerado pelo Card Payment Brick (nunca o número do cartão). */
'use strict';
const P = require('../lib/pagamento');

function criar(deps = {}) {
  return async (event) => {
    try {
      if (event.httpMethod !== 'POST') return P.json(405, { erro: 'Método não permitido.' });
      const c = deps.config || P.config();
      if (!c.pronto) return P.json(503, { erro: 'Pagamento online indisponível no momento.', manual: true });
      if ((event.body || '').length > 6000) return P.json(413, { erro: 'Pedido muito grande.' });
      let d; try { d = JSON.parse(event.body || '{}'); } catch (e) { return P.json(400, { erro: 'Dados inválidos.' }); }
      const numero = d.pedido;
      const metodo = d.metodo === 'pix' ? 'pix' : d.metodo === 'cartao' ? 'card' : null;
      if (!Number.isInteger(numero) || numero < 1 || !metodo) return P.json(400, { erro: 'Dados inválidos.' });
      const cartao = d.cartao || {};
      if (metodo === 'card') {
        const idn = cartao.identification;
        if (!/^[\w-]{10,200}$/.test(String(cartao.token || '')) || !/^[a-z0-9_]{2,30}$/.test(String(cartao.payment_method_id || ''))
            || !Number.isInteger(cartao.installments) || cartao.installments < 1 || cartao.installments > 36
            || (idn && (idn.type !== 'CPF' || !/^\d{11}$/.test(String(idn.number || '')))))
          return P.json(400, { erro: 'Dados do cartão inválidos. Confira e tente novamente.' });
      }

      const user = await P.clienteDoToken(c, (event.headers || {}).authorization || (event.headers || {}).Authorization);
      if (!/^\S+@\S+\.\S+$/.test(user.email)) return P.json(400, { erro: 'Sua conta precisa de um e-mail válido.' });
      const api = deps.api || P.sdk(c);

      let ped = await P.rpc(c, 'pay_load_order', { p_number: numero, p_user: user.id });
      let b = await P.rpc(c, 'pay_begin', { p_number: numero, p_user: user.id, p_method: metodo });

      // cobrança "ativa" que na verdade já acabou no Mercado Pago (Pix vencido, recusada, cancelada): atualiza e começa uma nova, uma única vez
      if (b.action === 'existing' && b.mp_order_id) {
        const r0 = await P.reconciliar(c, b.mp_order_id, null, api).catch(() => null);
        if (r0 && r0.status === 'paid') return P.json(200, { status: 'paid', pedido: numero });
        if (r0 && r0.status === 'test_approved') return P.json(200, { status: 'test_approved', pedido: numero, teste: true });
        if (r0 && ['expired', 'failed', 'canceled'].includes(r0.status)) b = await P.rpc(c, 'pay_begin', { p_number: numero, p_user: user.id, p_method: metodo });
      }

      if (b.action === 'busy') return P.json(409, { erro: 'Seu pagamento já está sendo criado. Aguarde alguns segundos e confira o status.' });

      if (b.action === 'existing') {
        // já existe uma cobrança ativa: nunca cria outra por cima
        if (b.method === metodo) {
          return P.json(200, Object.assign(resposta(b, numero), c.ambiente === 'test' ? { teste: true } : {}));
        }
        if (b.method === 'pix' && metodo === 'card') {                 // cliente trocou Pix por cartão: cancela o Pix aberto
          try {
            await api.cancel({ id: b.mp_order_id });
            await P.rpc(c, 'pay_close', { p_payment: b.payment_id, p_status: 'canceled', p_detail: 'trocado_por_cartao' });
          } catch (e) {
            const r = await P.reconciliar(c, b.mp_order_id, null, api).catch(() => null);
            if (r && r.status === 'paid') return P.json(200, { status: 'paid', pedido: numero });
            return P.json(409, { erro: 'Não foi possível trocar a forma de pagamento agora. Use o Pix já gerado ou aguarde.' });
          }
          b = await P.rpc(c, 'pay_begin', { p_number: numero, p_user: user.id, p_method: metodo });
          if (b.action !== 'create') return P.json(409, { erro: 'Pagamento em andamento. Aguarde alguns segundos.' });
        } else {
          return P.json(409, { erro: 'Há um pagamento em análise neste pedido. Aguarde o resultado.', status: b.status });
        }
      }
      if (b.method !== metodo) return P.json(409, { erro: 'Há um pagamento anterior em verificação. Aguarde alguns minutos.' });

      // monta a order com valores do BANCO
      const total = P.fromCents(b.amount_cents);
      let pm = metodo === 'pix' ? { id: 'pix', type: 'bank_transfer' } : null;
      if (metodo === 'card') {
        const tipo = await (deps.tipoCartao || P.tipoDoCartao)(c, cartao.payment_method_id);
        if (!tipo) { await P.rpc(c, 'pay_close', { p_payment: b.payment_id, p_status: 'failed', p_detail: 'bandeira_invalida' }); return P.json(400, { erro: 'Cartão não aceito. Tente outro.' }); }
        pm = Object.assign({}, { id: cartao.payment_method_id, type: tipo, token: cartao.token, installments: cartao.installments });
      }
      const pagamento = { amount: total, payment_method: pm };
      if (metodo === 'pix') pagamento.expiration_time = c.pixValidade;
      const body = {
        type: 'online', processing_mode: 'automatic', total_amount: total, external_reference: ped.order_id,
        description: 'Pedido AD Imports nº ' + numero,
        payer: Object.assign({ email: user.email }, c.ambiente === 'test' && metodo === 'pix' ? { first_name: 'APRO' } : {}, metodo === 'card' && cartao.identification ? { identification: { type: 'CPF', number: cartao.identification.number } } : {}),
        items: ped.items.map((i) => ({ title: String(i.name).slice(0, 150), unit_price: P.fromCents(i.unit_cents), quantity: i.qty })),
        transactions: { payments: [pagamento] },
      };

      let o;
      try {
        o = await api.create({ body, requestOptions: { idempotencyKey: b.payment_id } });   // mesma chave em qualquer repetição
      } catch (e) {
        const http = Number(e && (e.status || e.statusCode) || 0);
        if (http >= 400 && http < 500 && http !== 408 && http !== 409 && http !== 429) {         // recusa definitiva do pedido
          await P.rpc(c, 'pay_close', { p_payment: b.payment_id, p_status: 'failed', p_detail: 'mp_' + http });
          console.error('pagar: Mercado Pago recusou a criação', http, 'pedido', numero);
          return P.json(402, { erro: 'Não foi possível processar o pagamento. Confira os dados ou use outra forma de pagamento.' });
        }
        console.error('pagar: falha temporária no Mercado Pago, pedido', numero);                  // mantém "creating": a repetição usa a mesma chave
        return P.json(502, { erro: 'Não conseguimos confirmar com o Mercado Pago. Aguarde 2 minutos antes de tentar de novo; você não será cobrado em duplicidade.' });
      }

      const p0 = (o.transactions && o.transactions.payments && o.transactions.payments[0]) || {};
      const pmr = p0.payment_method || {};
      let st = P.statusInterno(o) || 'processing';
      if (st === 'paid') st = 'processing';                                // "pago" só pelo caminho único abaixo
      const exp = metodo === 'pix' && /^\d{4}-/.test(String(p0.date_of_expiration || '')) ? p0.date_of_expiration : null;
      await P.rpc(c, 'pay_attach', {
        p_payment: b.payment_id, p_mp_order: String(o.id), p_mp_payment: p0.id ? String(p0.id) : null, p_status: st, p_detail: String(o.status_detail || ''),
        p_qr: pmr.qr_code || null, p_qr64: pmr.qr_code_base64 || null, p_expires: exp,
        p_installments: metodo === 'card' ? cartao.installments : null, p_brand: metodo === 'card' ? cartao.payment_method_id : null,
        p_last4: (p0.card && (p0.card.last_four_digits || p0.card.last_4_digits)) || null,
      });
      // Pix: o valor embutido no código que o Mercado Pago devolveu precisa ser o do pedido. Em produção, se não bater, NÃO mostramos o código.
      let valorCodigo = null;
      if (metodo === 'pix' && pmr.qr_code) {
        valorCodigo = P.valorDoCodigoPix(pmr.qr_code);
        if (c.ambiente !== 'test' && valorCodigo !== null && valorCodigo !== b.amount_cents) {
          await P.rpc(c, 'pay_close', { p_payment: b.payment_id, p_status: 'failed', p_detail: 'valor_do_codigo_diferente' });
          try { await api.cancel({ id: String(o.id) }); } catch (e) { /* melhor esforço */ }
          console.error('pagar: valor do código Pix difere do pedido', numero);
          return P.json(502, { erro: 'Não foi possível gerar um Pix confiável agora. Tente de novo ou combine pelo WhatsApp.' });
        }
      }
      const rec = await P.reconciliar(c, String(o.id), null, api).catch(() => null);   // cartão aprovado na hora vira "pago" aqui, após consulta ao MP
      const final = rec && rec.status ? rec.status : st;
      if (final === 'test_approved') return P.json(200, { status: 'test_approved', pedido: numero, teste: true });
      if (final === 'paid') return P.json(200, { status: 'paid', pedido: numero });
      if (final === 'failed' || final === 'expired' || final === 'canceled')
        return P.json(200, { status: 'failed', pedido: numero, mensagem: P.motivoRecusa(o.status_detail) });
      const out = resposta({ method: metodo, status: final, payment_id: b.payment_id, pix_qr_code: pmr.qr_code, pix_qr_base64: pmr.qr_code_base64, pix_expires_at: exp }, numero);
      if (out.pix) { out.pix.valor_pedido_centavos = b.amount_cents; out.pix.valor_no_codigo_centavos = valorCodigo; }
      if (c.ambiente === 'test') out.teste = true;
      return P.json(200, out);
    } catch (e) {
      if (!(e instanceof P.ErroPag)) console.error('pagar: erro inesperado', e && e.name);
      return P.erro(e);
    }
  };
}
function resposta(b, numero) {
  const r = { status: b.status === 'pending' || b.status === 'processing' ? b.status : 'processing', pedido: numero, metodo: b.method === 'pix' ? 'pix' : 'cartao' };
  if (b.method === 'pix') r.pix = { copia_e_cola: b.pix_qr_code || null, qr_base64: b.pix_qr_base64 || null, expira_em: b.pix_expires_at || null };
  return r;
}
exports.criar = criar;
exports.handler = criar();
