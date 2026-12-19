/* AD Imports · núcleo dos pagamentos (Mercado Pago · API Orders). Roda SÓ no servidor do Netlify.
 * Segredos vêm das variáveis de ambiente. Nada aqui é registrado em log além de códigos e IDs:
 * nunca token de cartão, CPF, e-mail, Access Token ou segredos. */
'use strict';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ErroPag extends Error {
  constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra || {}; }
}

/* ---------- configuração (variáveis do Netlify) ---------- */
function config(env = process.env) {
  const prod = env.MP_AMBIENTE === 'production';
  const s = (n) => String(env[n] || '').trim();
  const c = {
    ativo: s('PAGAMENTO_ATIVO').toLowerCase() === 'true',
    ambiente: prod ? 'production' : 'test',
    accessToken: s(prod ? 'MP_ACCESS_TOKEN_PROD' : 'MP_ACCESS_TOKEN_TEST'),
    publicKey: s(prod ? 'MP_PUBLIC_KEY_PROD' : 'MP_PUBLIC_KEY_TEST'),
    webhookSecret: s(prod ? 'MP_WEBHOOK_SECRET_PROD' : 'MP_WEBHOOK_SECRET_TEST'),
    mpUserId: s('MP_USER_ID'),                         // conta recebedora (obrigatória em produção)
    dbSecret: s('PAGAMENTO_DB_SEGREDO'),
    sbUrl: (s('SUPABASE_URL') || 'https://vzawwpivqpnmsrqplzjo.supabase.co').replace(/\/+$/, ''),   // mesmo padrão público do build
    sbKey: s('SUPABASE_PUBLISHABLE_KEY'),
    pixValidade: /^PT(\d+H)?(\d+M)?$/.test(s('PIX_VALIDADE')) && s('PIX_VALIDADE') !== 'PT' ? s('PIX_VALIDADE') : 'PT1H',
  };
  // Diagnóstico SEM valores: só os NOMES do que falta (usado apenas fora de produção, ver pagamento-config)
  c.faltando = [];
  if (!c.ativo) c.faltando.push('PAGAMENTO_ATIVO (precisa ser exatamente true)');
  if (!c.accessToken) c.faltando.push(prod ? 'MP_ACCESS_TOKEN_PROD' : 'MP_ACCESS_TOKEN_TEST');
  if (!c.publicKey) c.faltando.push(prod ? 'MP_PUBLIC_KEY_PROD' : 'MP_PUBLIC_KEY_TEST');
  if (!c.webhookSecret) c.faltando.push(prod ? 'MP_WEBHOOK_SECRET_PROD' : 'MP_WEBHOOK_SECRET_TEST');
  if (c.dbSecret.length < 32) c.faltando.push(c.dbSecret ? 'PAGAMENTO_DB_SEGREDO (menor que 32 caracteres)' : 'PAGAMENTO_DB_SEGREDO');
  
  if (!c.sbKey) c.faltando.push('SUPABASE_PUBLISHABLE_KEY');
  if (prod && !c.mpUserId) c.faltando.push('MP_USER_ID');
  c.pronto = !!(c.ativo && c.accessToken && c.publicKey && c.webhookSecret && c.dbSecret.length >= 32 && c.sbUrl && c.sbKey && (!prod || c.mpUserId));
  return c;
}

/* ---------- banco (somente funções com segredo próprio; sem chave service_role) ---------- */
async function rpc(c, nome, args) {
  const r = await fetch(c.sbUrl + '/rest/v1/rpc/' + nome, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: c.sbKey, Authorization: 'Bearer ' + c.sbKey },
    body: JSON.stringify({ p_secret: c.dbSecret, ...args }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const m = String((j && (j.message || j.msg)) || '');
    if (/Acesso negado/.test(m)) throw new ErroPag(500, 'Configuração do banco inválida (segredo).');
    if (/Pedido não encontrado/.test(m)) throw new ErroPag(404, 'Pedido não encontrado.');
    if (/não aceita pagamento online/.test(m)) throw new ErroPag(409, 'Este pedido não aceita pagamento online (já pago ou cancelado).');
    if (/ainda não registrado/.test(m)) throw new ErroPag(503, 'Pagamento ainda não registrado.');
    throw new ErroPag(502, 'Erro ao falar com o banco.');
  }
  return j;
}

/* Confirma quem é o cliente consultando o próprio Supabase com o token dele */
async function clienteDoToken(c, authHeader) {
  const m = /^Bearer\s+([\w.\-]+)$/.exec(String(authHeader || ''));
  if (!m) throw new ErroPag(401, 'Entre na sua conta para pagar.');
  const r = await fetch(c.sbUrl + '/auth/v1/user', { headers: { apikey: c.sbKey, Authorization: 'Bearer ' + m[1] } });
  const u = await r.json().catch(() => null);
  if (!r.ok || !u || !UUID.test(String(u.id || ''))) throw new ErroPag(401, 'Sessão expirada. Entre novamente.');
  return { id: u.id, email: String(u.email || ''), jwt: m[1] };
}

/* ---------- Mercado Pago (SDK oficial) ---------- */
function sdk(c) {
  const { MercadoPagoConfig, Order } = require('mercadopago');
  const cli = new MercadoPagoConfig({ accessToken: c.accessToken, options: { timeout: 15000 } });
  return new Order(cli);
}
async function tipoDoCartao(c, id) {            // credit_card | debit_card (a API de ordens exige o tipo)
  const r = await fetch('https://api.mercadopago.com/v1/payment_methods', { headers: { Authorization: 'Bearer ' + c.accessToken } });
  const l = await r.json().catch(() => null);
  const m = Array.isArray(l) && l.find((x) => x.id === id);
  return m && (m.payment_type_id === 'credit_card' || m.payment_type_id === 'debit_card') ? m.payment_type_id : null;
}

/* ---------- valores ---------- */
const toCents = (v) => {
  const s = String(v == null ? '' : v).trim();
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s);
  return m ? parseInt(m[1], 10) * 100 + parseInt((m[2] || '').padEnd(2, '0') || '0', 10) : null;
};
const fromCents = (n) => (n / 100).toFixed(2);

/* status da order do Mercado Pago -> status interno (null = não mexer) */
function statusInterno(o) {
  const s = String(o && o.status || ''), d = String(o && o.status_detail || '');
  if (s === 'processed' && d === 'accredited') return 'paid';
  if (s === 'refunded' || (s === 'processed' && d === 'refunded')) return 'refunded';
  if (s === 'charged_back') return 'charged_back';
  if (s === 'action_required') return 'pending';
  if (s === 'created' || s === 'processing') return 'processing';
  if (s === 'expired' || (s === 'failed' && d === 'expired')) return 'expired';
  if (s === 'failed') return 'failed';
  if (s === 'canceled' || s === 'cancelled') return 'canceled';
  return null;                                   // ex.: processed/partially_refunded: não decidimos sozinhos
}

/* Consulta o Mercado Pago e aplica o resultado no banco (ÚNICO caminho para marcar "pago") */
async function reconciliar(c, mpOrderId, eventKey, api) {
  if (!/^[A-Za-z0-9_-]{5,60}$/.test(String(mpOrderId))) throw new ErroPag(400, 'Identificador inválido.');
  const o = await (api || sdk(c)).get({ id: mpOrderId });
  if (c.mpUserId && String(o.user_id || '') !== c.mpUserId) throw new ErroPag(403, 'Conta recebedora não confere.');
  const ref = String(o.external_reference || '');
  if (!UUID.test(ref)) throw new ErroPag(422, 'Pedido de referência inválido.');
  const st = statusInterno(o);
  if (!st) return { result: 'ignored', status: null };
  const p0 = o.transactions && o.transactions.payments && o.transactions.payments[0] || {};
  const amount = toCents(o.total_amount);
  // AMBIENTE DE TESTE: o Mercado Pago aprova sozinho a order de teste (pagador APRO). Isso NUNCA marca o pedido real como pago
  // nem baixa estoque: o pagamento de teste é encerrado como "cancelado/teste_aprovado_sem_baixa" e o pedido segue aguardando.
  if (c.ambiente === 'test' && st === 'paid') {
    await rpc(c, 'pay_apply_result', {
      p_event_key: eventKey || null, p_mp_order: String(o.id || mpOrderId), p_order: ref, p_status: 'canceled', p_detail: 'teste_aprovado_sem_baixa',
      p_amount_cents: amount, p_paid_cents: 0, p_currency: String(o.currency || 'BRL').toUpperCase(), p_mp_payment: p0.id ? String(p0.id) : null,
    });
    return { result: 'test_approved', status: 'test_approved' };
  }
  const paid = toCents(o.total_paid_amount != null ? o.total_paid_amount : p0.paid_amount);
  const r = await rpc(c, 'pay_apply_result', {
    p_event_key: eventKey || null, p_mp_order: String(o.id || mpOrderId), p_order: ref, p_status: st, p_detail: String(o.status_detail || ''),
    p_amount_cents: amount, p_paid_cents: paid, p_currency: String(o.currency || 'BRL').toUpperCase(), p_mp_payment: p0.id ? String(p0.id) : null,
  });
  if (r && Array.isArray(r.cancel_mp_orders)) {                       // outras cobranças abertas do mesmo pedido: cancela no Mercado Pago (melhor esforço)
    for (const id of r.cancel_mp_orders) { try { await (api || sdk(c)).cancel({ id: String(id) }); } catch (e) { console.error('cancelar cobrança irmã falhou'); } }
  }
  return { ...r, status: st };
}

/* Lê o valor (tag 54) do código Pix copia-e-cola (padrão EMV) em centavos; null se não houver valor ou o código for ilegível.
   Serve só para CONFERIR o que o Mercado Pago devolveu; nunca para gerar código. */
function valorDoCodigoPix(code) {
  const s = String(code || '');
  let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2), len = Number(s.slice(i + 2, i + 4));
    if (!/^\d\d$/.test(tag) || !Number.isInteger(len) || i + 4 + len > s.length) return null;
    const val = s.slice(i + 4, i + 4 + len);
    if (tag === '54') return /^\d+(\.\d{1,2})?$/.test(val) ? toCents(val) : null;
    i += 4 + len;
  }
  return null;
}

/* mensagem amigável para o cliente (nunca devolve texto bruto do Mercado Pago) */
function motivoRecusa(detail) {
  const d = String(detail || '');
  if (/insufficient/.test(d)) return 'Saldo ou limite insuficiente. Tente outro cartão ou forma de pagamento.';
  if (/bad_filled|invalid|security_code|expiration/.test(d)) return 'Confira os dados do cartão e tente novamente.';
  if (/call_for_authorize|required_call/.test(d)) return 'O banco pediu autorização. Fale com o banco ou use outro cartão.';
  if (/high_risk|blacklist|fraud/.test(d)) return 'Pagamento não aprovado por segurança. Tente outra forma de pagamento.';
  return 'Pagamento não aprovado. Tente outro cartão ou use o Pix.';
}

const json = (status, body) => ({ statusCode: status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
const erro = (e) => e instanceof ErroPag ? json(e.status, { erro: e.message, ...e.extra }) : json(500, { erro: 'Erro interno. Tente novamente.' });

module.exports = { valorDoCodigoPix, UUID, ErroPag, config, rpc, clienteDoToken, sdk, tipoDoCartao, toCents, fromCents, statusInterno, reconciliar, motivoRecusa, json, erro };
