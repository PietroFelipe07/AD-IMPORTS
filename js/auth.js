/* AD Imports · acesso do CLIENTE ao Supabase Auth — UMA única instância por página.
   Por que existe: várias partes do site (menu da conta, Minha Conta, produto, checkout) criavam, cada uma, seu próprio cliente com a
   MESMA chave de sessão e todos renovando o token ao mesmo tempo. O token de renovação só vale uma vez; quando dois clientes
   disputavam, um deles falhava e a sessão era derrubada. Aqui há um só cliente, compartilhado.
   A sessão fica no localStorage (chave ad-cliente-auth), com renovação automática. A senha nunca é guardada.
   O painel /admin continua separado (chave ad-admin-auth, cliente próprio). */
(function () {
  'use strict';
  if (window.ADAuth) return;
  var KEY = 'ad-cliente-auth';
  var me = document.currentScript;
  var BASE = me && me.src ? me.src.replace(/js\/auth\.js.*$/, '') : '/';
  var libP = null;

  function cfg() { return window.AD_CONFIG || {}; }
  function configured() { var C = cfg(); return !!(C.supabaseUrl && C.supabaseKey); }

  function create(L, detectInUrl) {
    if (window.__adAuthClient) return window.__adAuthClient;
    var C = cfg();
    window.__adAuthClient = L.createClient(C.supabaseUrl, C.supabaseKey, {
      auth: { storageKey: KEY, storage: window.localStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: !!detectInUrl }
    });
    return window.__adAuthClient;
  }
  function loadLib() {
    if (libP) return libP;
    libP = new Promise(function (res, rej) {
      if (window.supabase) return res(window.supabase);
      var s = document.createElement('script');
      s.src = BASE + 'vendor/supabase.js'; s.onload = function () { res(window.supabase); }; s.onerror = function () { libP = null; rej(new Error('lib')); };
      document.head.appendChild(s);
    });
    return libP;
  }
  window.ADAuth = {
    KEY: KEY,
    configured: configured,
    /* síncrono: use quando o vendor/supabase.js já foi carregado na página */
    get: function (detectInUrl) { return configured() && window.supabase ? create(window.supabase, detectInUrl) : null; },
    /* assíncrono: carrega a biblioteca se preciso */
    client: function (detectInUrl) { if (!configured()) return Promise.reject(new Error('config')); return loadLib().then(function (L) { return create(L, detectInUrl); }); },
    /* sessão atual; espera a recuperação da sessão guardada (e a renovação, se o token venceu) antes de responder */
    session: function () { return this.client().then(function (c) { return c.auth.getSession(); }).then(function (r) { return r && r.data ? r.data.session : null; }); }
  };
})();
