/* Diz ao site se o pagamento online está ligado e devolve a chave PÚBLICA do Mercado Pago (feita para ir ao navegador). */
'use strict';
const P = require('../lib/pagamento');
exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return P.json(405, { erro: 'Método não permitido.' });
  const c = P.config();
  if (!c.pronto) {
    // Fora de produção (prévias/testes) mostra os NOMES das variáveis que o servidor não enxerga, para facilitar o acerto. Nunca valores.
    const dev = process.env.CONTEXT && process.env.CONTEXT !== 'production';
    return P.json(200, dev ? { ativo: false, faltando: c.faltando, contexto: process.env.CONTEXT } : { ativo: false });
  }
  return P.json(200, { ativo: true, ambiente: c.ambiente, publicKey: c.publicKey });
};
