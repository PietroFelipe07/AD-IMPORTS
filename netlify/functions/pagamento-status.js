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
      const H = { apikey: c.sbKey, Authorization: 'Bearer ' + user.jwt };                 // lê com o login do próprio cliente (RLS)
      const ler = async () => {
        const o = await fetch(c.sbUrl + '/rest/v1/orders?select=id,status,paid_at&number=eq.' + numero, { headers: H }).then((r) => r.json());
        if (!Array.isArray(o) || !o[0]) throw new P.ErroPag(404, 'Pedido não encontrado.');
        const p = await fetch(c.sbUrl + '/rest/v1/payments?select=id,method,status,status_detail,mp_order_id,pix_qr_code,pix_qr_base64,pix_expires_at&order_id=eq.' + o[0].id + '&order=created_at.desc&limit=1', { headers: H }).then((r) => r.json());
        return { o: o[0], p: Array.isArray(p) ? p[0] : null };
      };
      let { o, p } = await ler();
      if (p && ['pending', 'processing'].includes(p.status) && p.mp_order_id) {
        await P.reconciliar(c, p.mp_order_id, null, deps.api).catch(() => null);
        ({ o, p } = await ler());
      }
      return P.json(200, {
        pedido: numero, pago: !!o.paid_at, pedido_status: o.status,
        status: p ? p.status : 'sem_pagamento', metodo: p ? (p.method === 'pix' ? 'pix' : 'cartao') : null,
        mensagem: p && p.status === 'failed' ? P.motivoRecusa(p.status_detail) : null,
        pix: p && p.method === 'pix' && ['pending', 'processing'].includes(p.status) ? { copia_e_cola: p.pix_qr_code, qr_base64: p.pix_qr_base64, expira_em: p.pix_expires_at } : null,
      });
    } catch (e) { return P.erro(e); }
  };
}
exports.criar = criar;
exports.handler = criar();
