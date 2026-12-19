/* Webhook do Mercado Pago (tópico "order"). Fluxo: 1) confere a ASSINATURA; 2) consulta a order no Mercado Pago;
 * 3) o banco confere valor/moeda/pedido e marca como pago uma única vez. O corpo da notificação NUNCA decide nada. */
'use strict';
const P = require('../lib/pagamento');

function validar(c, event, validator) {
  const h = event.headers || {};
  const q = event.queryStringParameters || {};
  const dataId = q['data.id'] || q.data_id || '';
  const tentativas = [String(dataId), String(dataId).toLowerCase()];     // a documentação manda minúsculas para ids alfanuméricos; aceitamos as duas formas
  let ultimo;
  for (const id of tentativas) {
    try { validator.validate({ xSignature: h['x-signature'], xRequestId: h['x-request-id'], dataId: id, secret: c.webhookSecret }); return String(dataId); }
    catch (e) { ultimo = e; }
  }
  throw ultimo;
}

function criar(deps = {}) {
  return async (event) => {
    try {
      if (event.httpMethod !== 'POST') return P.json(405, { erro: 'Método não permitido.' });
      const c = deps.config || P.config();
      if (!c.pronto) return P.json(503, { erro: 'Indisponível.' });
      const { WebhookSignatureValidator } = require('mercadopago');
      let dataId;
      try { dataId = validar(c, event, deps.validator || WebhookSignatureValidator); }
      catch (e) { console.error('webhook: assinatura inválida', e && e.reason); return P.json(401, { erro: 'Assinatura inválida.' }); }

      let corpo = {}; try { corpo = JSON.parse(event.body || '{}'); } catch (e) { return P.json(400, { erro: 'Corpo inválido.' }); }
      if (corpo.type && corpo.type !== 'order') return P.json(200, { ok: true, ignorado: 'tipo' });      // outros tópicos: só confirma o recebimento
      if (corpo.data && corpo.data.id && String(corpo.data.id).toLowerCase() !== dataId.toLowerCase()) return P.json(400, { erro: 'Identificador não confere.' });
      if (corpo.live_mode === true && c.ambiente !== 'production') return P.json(200, { ok: true, ignorado: 'ambiente' });
      if (corpo.live_mode === false && c.ambiente === 'production') return P.json(200, { ok: true, ignorado: 'ambiente' });

      const evento = corpo.id != null ? 'mp:' + String(corpo.id) : null;
      const r = await P.reconciliar(c, dataId, evento, deps.api);
      return P.json(200, { ok: true, resultado: r.result });
    } catch (e) {
      if (e instanceof P.ErroPag && (e.status === 403 || e.status === 422)) { console.error('webhook: rejeitado', e.status); return P.json(200, { ok: true, ignorado: 'conferencia' }); }
      if (!(e instanceof P.ErroPag)) console.error('webhook: erro', e && e.name);
      return P.json(e instanceof P.ErroPag && e.status < 500 ? e.status : 500, { erro: 'Falha ao processar.' });   // 5xx => o Mercado Pago tenta de novo
    }
  };
}
exports.criar = criar;
exports.handler = criar();
