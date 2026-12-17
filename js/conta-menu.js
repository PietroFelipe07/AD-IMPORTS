/* AD Imports · menu do ícone de usuário (visitante x cliente logado).
   Não cria login nem sessão: só lê a sessão que a página /conta/ já grava (chave ad-cliente-auth). */
(function(){
'use strict';
if(window.adAcctRefresh)return;
var KEY='ad-cliente-auth',NAME='adimports.nome',lib=null;
var me=document.currentScript,BASE=me&&me.src?me.src.replace(/js\/conta-menu\.js.*$/,''):'/';
var WA=String(typeof AD_WHATSAPP==='undefined'?'':AD_WHATSAPP).replace(/\D/g,'');if(!/^\d{12,13}$/.test(WA))WA='';
var btns=[],panel=null,openBtn=null;

function stored(){try{var o=JSON.parse(localStorage.getItem(KEY)||'null');return o&&o.user&&(o.access_token||o.refresh_token)?o:null;}catch(e){return null;}}
function who(){
  var s=stored();if(!s)return null;var u=s.user,m=u.user_metadata||{},n='';
  try{var c=JSON.parse(localStorage.getItem(NAME)||'null');if(c&&c.id===u.id)n=c.name;}catch(e){}
  n=n||m.full_name||m.name||'';
  var email=u.email||'';return {id:u.id,email:email,name:n||(email.split('@')[0]||'Cliente')};
}
function h(t,a,k){var e=document.createElement(t);a=a||{};Object.keys(a).forEach(function(n){var v=a[n];if(v==null||v===false)return;if(n==='class')e.className=v;else if(n==='text')e.textContent=v;else if(n.slice(0,2)==='on')e.addEventListener(n.slice(2),v);else e.setAttribute(n,v);});(k||[]).forEach(function(c){if(c!=null)e.appendChild(typeof c==='string'?document.createTextNode(c):c);});return e;}
function ico(p){var s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.innerHTML=p;return s;}
var IC={dados:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',pedidos:'<path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7a3 3 0 016 0"/>',fav:'<path d="M12 20s-7-4.500-7-10a4 4 0 017-2.500A4 4 0 0119 10c0 5.500-7 10-7 10z"/>',aval:'<path d="M12 3l2.700 5.600 6.100.9-4.400 4.300 1 6.100L12 17l-5.400 2.900 1-6.100L3.200 9.500l6.100-.9L12 3z"/>',wa:'<path d="M4 20l1.300-4.200A8 8 0 1 1 8.300 18.800L4 20z"/>',sair:'<path d="M10 4H5v16h5"/><path d="M15 8l4 4-4 4M9 12h10"/>'};

var css='.adm{position:fixed;z-index:2147483000;width:310px;max-width:calc(100vw - 24px);background:#0b0a07;border:1px solid rgba(214,173,55,.45);border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.75),0 0 0 1px rgba(0,0,0,.6);color:#fff;font:16px/1.4 Jost,system-ui,sans-serif;opacity:0;transform:translateY(-8px) scale(.98);transform-origin:top right;pointer-events:none;transition:opacity .2s ease,transform .2s ease;overflow:hidden}'
+'.adm.on{opacity:1;transform:none;pointer-events:auto}'
+'.adm-h{display:flex;gap:12px;align-items:center;padding:16px 16px 14px;border-bottom:1px solid rgba(214,173,55,.25);background:linear-gradient(180deg,rgba(214,173,55,.12),transparent)}'
+'.adm-av{width:44px;height:44px;border-radius:50%;flex:none;display:grid;place-items:center;font:600 1.15rem "Bodoni Moda",serif;color:#080808;background:linear-gradient(180deg,#F1D27A,#D6AD37 60%,#9c7a1c)}'
+'.adm-id{min-width:0}.adm-id b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.adm-id small{display:block;color:#B9B9B9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
+'.adm a,.adm button.it{display:flex;align-items:center;gap:14px;width:100%;padding:13px 18px;background:none;border:0;border-left:3px solid transparent;color:#eee;text-align:left;font:inherit;cursor:pointer;text-decoration:none;min-height:48px}'
+'.adm a:hover,.adm button.it:hover,.adm a:focus-visible,.adm button.it:focus-visible{background:rgba(214,173,55,.12);border-left-color:#D6AD37;color:#F1D27A;outline:none}'
+'.adm svg{width:20px;height:20px;flex:none;stroke:#D6AD37;fill:none;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}'
+'.adm hr{border:0;border-top:1px solid rgba(214,173,55,.2);margin:4px 0}'
+'.adm .out{color:#f0b3a8}.adm .out svg{stroke:#f0b3a8}'
+'.acct.adm-on::after{content:"";position:absolute;right:1px;top:1px;width:11px;height:11px;border-radius:50%;background:#D6AD37;border:2px solid #080808}'
+'@media (max-width:640px){.adm{left:12px!important;right:12px;width:auto;max-width:none;transform-origin:top center}}'
+'@media (prefers-reduced-motion:reduce){.adm{transition:none}}';
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

function item(href,icon,label,ext){return h('a',{href:href,role:'menuitem',target:ext?'_blank':null,rel:ext?'noopener':null,onclick:function(){close();}},[ico(IC[icon]),h('span',{text:label})]);}
function build(w){
  var p=h('div',{class:'adm',role:'menu','aria-label':'Menu da conta'});
  p.appendChild(h('div',{class:'adm-h'},[h('div',{class:'adm-av','aria-hidden':'true',text:w.name.trim().charAt(0).toUpperCase()}),h('div',{class:'adm-id'},[h('b',{text:w.name}),h('small',{text:w.email})])]));
  p.appendChild(item(BASE+'minha-conta/#dados','dados','Meus Dados'));
  p.appendChild(item(BASE+'minha-conta/#pedidos','pedidos','Meus Pedidos'));
  p.appendChild(item(BASE+'minha-conta/#favoritos','fav','Favoritos'));
  p.appendChild(item(BASE+'minha-conta/#avaliacoes','aval','Minhas Avaliações'));
  if(WA)p.appendChild(item('https://wa.me/'+WA+'?text='+encodeURIComponent('Olá! Preciso de atendimento. (cliente: '+w.email+')'),'wa','Atendimento',true));
  p.appendChild(h('hr'));
  p.appendChild(h('button',{class:'it out',type:'button',role:'menuitem',onclick:signOut},[ico(IC.sair),h('span',{text:'Sair da Conta'})]));
  return p;
}
function place(b){var r=b.getBoundingClientRect();panel.style.top=Math.round(r.bottom+10)+'px';if(window.innerWidth>640){panel.style.right=Math.max(12,Math.round(window.innerWidth-r.right))+'px';panel.style.left='auto';}}
function open(b){
  var w=who();if(!w)return;close(true);openBtn=b;panel=build(w);document.body.appendChild(panel);place(b);
  requestAnimationFrame(function(){panel.classList.add('on');});b.setAttribute('aria-expanded','true');
  var f=panel.querySelector('a');if(f)setTimeout(function(){try{f.focus({preventScroll:true});}catch(e){}},60);
  verify();
}
function close(now){
  if(!panel)return;var p=panel;panel=null;if(openBtn){openBtn.setAttribute('aria-expanded','false');}openBtn=null;
  if(now){p.remove();return;}p.classList.remove('on');setTimeout(function(){p.remove();},220);
}
function loadLib(){
  if(lib)return lib;
  lib=new Promise(function(res,rej){
    if(window.supabase)return res(window.supabase);
    var s=document.createElement('script');s.src=BASE+'vendor/supabase.js';s.onload=function(){res(window.supabase);};s.onerror=function(){rej();};document.head.appendChild(s);});
  return lib;
}
function client(){var C=window.AD_CONFIG||{};return loadLib().then(function(L){return L.createClient(C.supabaseUrl,C.supabaseKey,{auth:{storageKey:KEY,persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});});}
/* confere com o Supabase se a sessão guardada ainda vale; se não vale, volta ao estado de visitante */
function verify(){var C=window.AD_CONFIG||{};if(!C.supabaseUrl||!C.supabaseKey||!stored())return;
  client().then(function(c){return c.auth.getSession();}).then(function(r){if(!r.data.session){try{localStorage.removeItem(KEY);}catch(e){}refresh();}},function(){});}
function signOut(){
  var C=window.AD_CONFIG||{},done=function(){try{localStorage.removeItem(KEY);localStorage.removeItem(NAME);}catch(e){}close();refresh();if(/\/minha-conta\//.test(location.pathname))location.href=BASE;};
  if(!C.supabaseUrl||!C.supabaseKey){done();return;}
  client().then(function(c){return c.auth.signOut({scope:'local'});}).then(done,done);
}
function refresh(){
  var w=who();
  btns.forEach(function(b){
    b.classList.toggle('adm-on',!!w);b.setAttribute('aria-haspopup',w?'menu':'false');b.setAttribute('aria-expanded','false');
    b.setAttribute('aria-label',w?'Menu da conta de '+w.name:'Entrar ou criar conta');
  });
  if(!w&&panel)close(true);
}
function init(){
  btns=[].slice.call(document.querySelectorAll('a.acct'));
  btns.forEach(function(b){
    b.addEventListener('click',function(e){
      if(!who())return;                     /* visitante: o link leva ao login (e volta para Minha Conta) */
      e.preventDefault();e.stopPropagation();panel&&openBtn===b?close():open(b);
    },true);
  });
  document.addEventListener('click',function(e){if(panel&&!panel.contains(e.target)&&!(openBtn&&openBtn.contains(e.target)))close();});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&panel){var b=openBtn;close();if(b)b.focus();}});
  window.addEventListener('resize',function(){if(panel&&openBtn)place(openBtn);});
  window.addEventListener('scroll',function(){if(panel)close();},true);
  window.addEventListener('storage',function(e){if(!e.key||e.key===KEY||e.key===NAME)refresh();});   /* login/logout em outra aba */
  window.addEventListener('pageshow',refresh);window.addEventListener('focus',refresh);
  refresh();
}
window.adAcctRefresh=refresh;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
