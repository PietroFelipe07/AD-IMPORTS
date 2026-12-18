/* Diz ao site se o pagamento online está ligado e devolve a chave PÚBLICA do Mercado Pago (feita para ir ao navegador). */
'use strict';
const P = require('../lib/pagamento');
exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return P.json(405, { erro: 'Método não permitido.' });
  const c = P.config();
  if (!c.pronto) return P.json(200, { ativo: false });
  return P.json(200, { ativo: true, ambiente: c.ambiente, publicKey: c.publicKey });
};
