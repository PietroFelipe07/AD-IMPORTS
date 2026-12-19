/* Status do pagamento de um pedido do cliente logado. Se ainda estiver em aberto, confere no Mercado Pago
 * (mesmo caminho do webhook), então o resultado aparece mesmo se a notificação atrasar. */
'use strict';
const P = require('../lib/pagamento');

function criar(deps = {}) {
  return async (event) => {
    try {
      if (event.httpMethod !== 'GET') return P.json(405, { erro: 'Método não permitido.' });
      const c = deps.config || P.config();
      if (!c.pronto) return P.json(503, { erro: 'Pagamento online indisponível.' });
      const numero = Number((event.queryStringParameters || {}).pedido);
      if (!Number.isInteger(numero) || numero < 1) return P.json(400, { erro: 'Pedido inválido.' });
      const user = await P.clienteDoToken(c, (event.headers || {}).authorization || (event.headers || {}).Authorization);
      // lê pelo servidor com função própria do banco (o cliente não lê a tabela payments; só recebe o necessário)
      const ler = async () => {
        const r = await P.rpc(c, 'pay_status', { p_number: numero, p_user: user.id });
        return { o: { paid_at: r.paid ? true : null, status: r.order_status }, p: r.payment };
      };
      let { o, p } = await ler();
      if (p && ['pending', 'processing'].includes(p.status) && p.mp_order_id) {
        await P.reconciliar(c, p.mp_order_id, null, deps.api).catch(() => null);
        ({ o, p } = await ler());
      }
      const testeOk = !!(p && p.status === 'canceled' && p.status_detail === 'teste_aprovado_sem_baixa');
      return P.json(200, {
        pedido: numero, pago: !!o.paid_at, pedido_status: o.status, teste: c.ambiente === 'test',
        status: testeOk ? 'test_approved' : p ? p.status : 'sem_pagamento', metodo: p ? (p.method === 'pix' ? 'pix' : 'cartao') : null,
        mensagem: p && p.status === 'failed' ? P.motivoRecusa(p.status_detail) : null,
        pix: p && p.method === 'pix' && ['pending', 'processing'].includes(p.status) ? { copia_e_cola: p.pix_qr_code, qr_base64: p.pix_qr_base64, expira_em: p.pix_expires_at } : null,
      });
    } catch (e) { return P.erro(e); }
  };
}
exports.criar = criar;
exports.handler = criar();
