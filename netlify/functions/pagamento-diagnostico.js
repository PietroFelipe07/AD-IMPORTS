/* TEMPORÁRIO · só responde em endereços de prévia (deploy-preview-N--...). Nunca devolve valores: só características do
   segredo (tamanho, espaços) e QUAL variação dele o banco aceita. Será removido assim que o problema do segredo for resolvido. */
'use strict';
const P = require('../lib/pagamento');
exports.handler = async (event) => {
  const host = String((event.headers && (event.headers['x-forwarded-host'] || event.headers.host)) || '');
  if (!/^deploy-preview-\d+--/.test(host)) return P.json(404, { erro: 'Não encontrado.' });
  const c = P.config();
  const raw = process.env.PAGAMENTO_DB_SEGREDO;
  const out = { definida: raw !== undefined, tamanho_bruto: raw ? raw.length : 0, tamanho_aparado: c.dbSecret.length,
    tem_espaco_ou_quebra_nas_pontas: raw ? raw !== raw.trim() : false, so_hexadecimal: /^[0-9a-f]+$/i.test(c.dbSecret),
    tem_maiusculas: /[A-F]/.test(c.dbSecret), ultimos4: c.dbSecret.slice(-4), url_banco_ok: /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(c.sbUrl), chave_publica_banco: !!c.sbKey };
  if (!c.sbKey || !raw) return P.json(200, out);
  const t = (raw || '').trim();
  const variantes = { aparado: t, bruto: raw, 'aparado+LF': t + '\n', 'aparado+CRLF': t + '\r\n', minusculas: t.toLowerCase(), maiusculas: t.toUpperCase(), 'sem_hifens': t.replace(/-/g, '') };
  out.resultado = {};
  for (const [nome, valor] of Object.entries(variantes)) {
    try {
      const r = await fetch(c.sbUrl + '/rest/v1/rpc/pay_status', { method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: c.sbKey, Authorization: 'Bearer ' + c.sbKey },
        body: JSON.stringify({ p_secret: valor, p_number: 1, p_user: '00000000-0000-0000-0000-000000000000' }) });
      const j = await r.json().catch(() => ({}));
      const m = String((j && (j.message || j.msg)) || '');
      // segredo certo => o banco chega até "Pedido não encontrado"; errado => "Acesso negado"
      out.resultado[nome] = /Acesso negado/.test(m) ? 'recusado' : /Pedido não encontrado/.test(m) ? 'ACEITO' : 'outro:' + r.status + ':' + m.slice(0, 80);
    } catch (e) { out.resultado[nome] = 'erro_de_rede'; }
  }
  return P.json(200, out);
};
