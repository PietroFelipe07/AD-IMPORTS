/* AD Imports · cotação de frete (Melhor Envio) — roda no SERVIDOR do Netlify.
 * Etapa preparatória: com FRETE_ATIVO diferente de "true" ela responde "indisponível" logo no início,
 * sem consultar o banco, sem chamar o Melhor Envio e sem devolver preço algum.
 * Segredos (token) vêm só das variáveis de ambiente do Netlify. Nada aqui é inventado:
 * peso e medidas vêm do cadastro dos produtos; se faltar qualquer um, não há cotação. */
'use strict';

const MSG_OFF = 'Frete indisponível no momento. Combine a entrega pelo WhatsApp.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOSTS = { production: 'https://www.melhorenvio.com.br', sandbox: 'https://sandbox.melhorenvio.com.br' };

const json = (status, body) => ({
  statusCode: status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});
const off = (motivo) => json(200, { disponivel: false, motivo, mensagem: MSG_OFF });

async function timedFetch(url, opts, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { erro: 'Método não permitido.' });
  if ((event.body || '').length > 8000) return json(413, { erro: 'Pedido muito grande.' });

  let dados;
  try { dados = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { erro: 'Dados inválidos.' }); }
  const cep = String(dados.cep || '').replace(/\D/g, '');
  if (!/^\d{8}$/.test(cep) || /^(\d)\1{7}$/.test(cep)) return json(400, { erro: 'CEP inválido.' });
  const itens = dados.itens;
  if (!Array.isArray(itens) || itens.length < 1 || itens.length > 30) return json(400, { erro: 'Carrinho inválido.' });
  for (const it of itens) {
    if (!it || !UUID.test(String(it.id)) || !Number.isInteger(it.qty) || it.qty < 1 || it.qty > 20) return json(400, { erro: 'Carrinho inválido.' });
  }

  /* Interruptor geral: desligado = nenhuma consulta externa e nenhum valor */
  if (process.env.FRETE_ATIVO !== 'true') return off('desativado');

  const token = process.env.MELHOR_ENVIO_TOKEN;
  const origem = String(process.env.FRETE_CEP_ORIGEM || '').replace(/\D/g, '');
  const ambiente = process.env.MELHOR_ENVIO_AMBIENTE === 'production' ? 'production' : 'sandbox';
  const contato = process.env.MELHOR_ENVIO_CONTATO;
  const sbUrl = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const sbKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!token || !/^\d{8}$/.test(origem) || !contato || !sbUrl || !sbKey) return off('configuracao');

  try {
    /* 1) Dados reais de embalagem e preço, direto do cadastro dos produtos */
    const r = await timedFetch(sbUrl + '/rest/v1/rpc/shipping_packages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: sbKey, Authorization: 'Bearer ' + sbKey },
      body: JSON.stringify({ p_items: itens.map((i) => ({ id: i.id, qty: i.qty })) }),
    }, 8000);
    if (!r.ok) return off('cadastro');
    const pacotes = await r.json();
    if (!Array.isArray(pacotes) || pacotes.length !== itens.length) return off('produto');

    /* 2) Sem peso e as 3 medidas de TODOS os itens, não existe cotação (nada é estimado) */
    const completo = pacotes.every((p) => p.weight_g > 0 && Number(p.height_cm) > 0 && Number(p.width_cm) > 0 && Number(p.length_cm) > 0);
    if (!completo) return off('embalagem_incompleta');

    /* 3) Cada produto vai individualmente (medidas e peso UNITÁRIOS + quantidade); o Melhor Envio faz o empacotamento */
    const corpo = {
      from: { postal_code: origem },
      to: { postal_code: cep },
      products: pacotes.map((p) => ({
        id: p.id, width: Number(p.width_cm), height: Number(p.height_cm), length: Number(p.length_cm),
        weight: p.weight_g / 1000,                                  // API em quilos
        insurance_value: Math.round(p.unit_cents) / 100,            // valor segurado unitário = preço real
        quantity: p.qty,
      })),
      options: { receipt: false, own_hand: false },
    };
    const me = await timedFetch(HOSTS[ambiente] + '/api/v2/me/shipment/calculate', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'AD Imports (' + contato + ')' },
      body: JSON.stringify(corpo),
    }, 10000);
    if (!me.ok) return off('transportadora');
    const lista = await me.json();
    if (!Array.isArray(lista)) return off('transportadora');

    /* 4) Só entram opções com preço e prazo reais devolvidos pelo Melhor Envio */
    const opcoes = lista
      .filter((s) => s && !s.error && Number(s.custom_price ?? s.price) > 0 && (s.custom_delivery_time ?? s.delivery_time) != null)
      .map((s) => {
        const faixa = s.custom_delivery_range || s.delivery_range || null;
        const dias = Number(s.custom_delivery_time ?? s.delivery_time);
        return {
          id: s.id,
          servico: s.name,
          transportadora: s.company && s.company.name,
          preco_centavos: Math.round(Number(s.custom_price ?? s.price) * 100),
          prazo_dias_min: faixa && faixa.min != null ? Number(faixa.min) : dias,
          prazo_dias_max: faixa && faixa.max != null ? Number(faixa.max) : dias,
        };
      })
      .sort((a, b) => a.preco_centavos - b.preco_centavos);
    if (!opcoes.length) return off('sem_opcoes');
    return json(200, { disponivel: true, opcoes });
  } catch (e) {
    return off('erro');                 /* nunca devolve detalhes internos nem o token */
  }
};
