// Gera a pasta "dist" (o site que vai ao ar) e grava o config.js a partir das
// variáveis de ambiente do Netlify. Só valores PÚBLICOS passam por aqui.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), dist = path.join(root, 'dist');
const url = (process.env.SUPABASE_URL || 'https://vzawwpivqpnmsrqplzjo.supabase.co').trim().replace(/\/+$/, '');
const key = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
const wa  = (process.env.WHATSAPP_NUMBER || '').replace(/\D/g, '');
const fail = m => { console.error('\n❌ ' + m + '\n'); process.exit(1); };

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) fail('SUPABASE_URL inválida: ' + url);
if (!key) fail('Falta a variável SUPABASE_PUBLISHABLE_KEY no Netlify (Site configuration > Environment variables).');
if (/^sb_secret_/.test(key)) fail('Você colocou uma chave SECRET. Use somente a chave PUBLISHABLE (sb_publishable_...).');
if (key.split('.').length === 3) {            // chave antiga em formato JWT: conferir o papel
  try { const r = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role;
        if (r !== 'anon') fail('Esta chave tem o papel "' + r + '" e NUNCA pode ir para o site. Use a anon/publishable.'); } catch (e) {}
} else if (!/^sb_publishable_/.test(key)) fail('A chave não parece uma Publishable Key (começa com sb_publishable_).');
if (wa && !/^55\d{10,11}$/.test(wa)) console.warn('⚠️  WHATSAPP_NUMBER fora do padrão 55 + DDD + número (' + wa + ').');
if (!wa) console.warn('⚠️  WHATSAPP_NUMBER não definido: o botão de enviar pedido avisará que o WhatsApp não foi configurado.');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });
for (const f of ['index.html', 'robots.txt', '_headers'])
  fs.copyFileSync(path.join(root, f), path.join(dist, f));
for (const d of ['admin', 'img', 'vendor']) fs.cpSync(path.join(root, d), path.join(dist, d), { recursive: true });
fs.writeFileSync(path.join(dist, 'config.js'),
  '/* gerado no deploy a partir das variáveis do Netlify (valores públicos) */\n' +
  'var AD_WHATSAPP = ' + JSON.stringify(wa) + ';\n' +
  'window.AD_CONFIG = { supabaseUrl: ' + JSON.stringify(url) + ', supabaseKey: ' + JSON.stringify(key) + ' };\n');
console.log('✅ Site gerado em dist/ — Supabase: ' + url + ' · WhatsApp: ' + (wa || '(vazio)'));
