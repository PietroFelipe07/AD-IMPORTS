/* AD Imports · módulo visual do cálculo de frete (carrinho e checkout).
 * ETAPA PREPARATÓRIA: o frete real está DESLIGADO. Enquanto PRECOS_NA_LOJA for false, nenhum
 * preço nem prazo é mostrado e nada é somado ao pedido: o cliente vê só o aviso de que a
 * entrega é combinada pelo WhatsApp. Este arquivo não contém token nem dado de transportadora. */
(function(){
'use strict';
if(window.ADFrete)return;
var ENDPOINT='/.netlify/functions/frete';
var MSG_OFF='Frete indisponível no momento. Combine a entrega pelo WhatsApp.';
var MSG_CEP='Informe um CEP válido, com 8 dígitos.';
/* Fica FALSE até a ativação (SQL de pedido com frete + Sandbox testado). Com false, mesmo que o servidor
   devolva opções, a loja não as exibe e o pedido segue como hoje. */
var PRECOS_NA_LOJA=false;
var cur=null;   /* última cotação escolhida: {key, opcao} */

function digits(v){return String(v||'').replace(/\D/g,'');}
function validCEP(v){var c=digits(v);return /^\d{8}$/.test(c)&&!/^(\d)\1{7}$/.test(c);}
function maskCEP(v){var c=digits(v).slice(0,8);return c.length>5?c.slice(0,5)+'-'+c.slice(5):c;}
function brl(c){return (c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}).replace(/\u00a0/g,' ');}
function h(t,a,k){var e=document.createElement(t);a=a||{};Object.keys(a).forEach(function(n){var v=a[n];if(v==null||v===false)return;if(n==='class')e.className=v;else if(n==='text')e.textContent=v;else if(n.slice(0,2)==='on')e.addEventListener(n.slice(2),v);else e.setAttribute(n,v);});(k||[]).forEach(function(c){if(c!=null)e.appendChild(typeof c==='string'?document.createTextNode(c):c);});return e;}

var css='.adf{margin:0 0 12px;font:inherit}'
+'.adf-t{font-size:.78rem;letter-spacing:.14em;color:#D6AD37;margin:0 0 8px;font-weight:600}'
+'.adf-row{display:flex;gap:8px}'
+'.adf-in{flex:1;min-width:0;min-height:46px;padding:0 14px;background:#0b0a08;border:1px solid rgba(255,255,255,.28);border-radius:10px;color:#fff;font:inherit;font-size:16px}'
+'.adf-in:focus{outline:none;border-color:#D6AD37;box-shadow:0 0 0 3px rgba(214,173,55,.2)}'
+'.adf-in.bad{border-color:#f6a698}'
+'.adf-bt{min-height:46px;padding:0 16px;border-radius:10px;border:1px solid #D6AD37;background:#050403;color:#F1D27A;font:inherit;font-weight:600;font-size:.9rem;letter-spacing:.06em;cursor:pointer;white-space:nowrap}'
+'.adf-bt:hover:not(:disabled){background:#D6AD37;color:#080808}.adf-bt:disabled{opacity:.55;cursor:wait}'
+'.adf-h{display:block;margin-top:6px;color:#B9B9B9;font-size:.78rem}.adf-out{margin-top:10px;font-size:.92rem;line-height:1.45;color:#d6d6d6}.adf-out:empty{display:none}'
+'.adf-out.bad{color:#f6a698}.adf-out.off{border:1px dashed rgba(214,173,55,.45);border-radius:10px;padding:10px 12px;color:#F1D27A}'
+'.adf-opt{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid rgba(214,173,55,.3);border-radius:10px;margin-bottom:8px;cursor:pointer}'
+'.adf-opt:hover,.adf-opt:has(input:checked){border-color:#D6AD37;background:rgba(214,173,55,.08)}'
+'.adf-opt input{margin-top:4px;accent-color:#D6AD37}.adf-opt b{display:block;color:#fff}.adf-opt small{color:#B9B9B9}.adf-opt .p{margin-left:auto;font-weight:600;color:#F1D27A;white-space:nowrap}';
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

function quote(cep,itens){
  var ctl=new AbortController(),t=setTimeout(function(){ctl.abort();},12000);
  return fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cep:digits(cep),itens:itens}),signal:ctl.signal})
    .then(function(r){clearTimeout(t);if(!r.ok)return {ok:false,msg:MSG_OFF};return r.json();})
    .then(function(j){
      if(j&&j.ok===false)return j;
      if(!j||!j.disponivel||!PRECOS_NA_LOJA||!Array.isArray(j.opcoes))return {ok:false,msg:MSG_OFF};
      if(!j.opcoes.length)return {ok:false,msg:'Nenhuma transportadora atende este CEP no momento. Combine a entrega pelo WhatsApp.'};
      return {ok:true,opcoes:j.opcoes};
    },function(){clearTimeout(t);return {ok:false,msg:MSG_OFF};});
}
function emit(opcao){window.dispatchEvent(new CustomEvent('adfrete:change',{detail:{opcao:opcao||null}}));}

/* mount(box,{getItems:fn→[{id,qty}], cepInput:<input opcional já existente>, title:'texto'}) */
function mount(box,o){
  o=o||{};box.classList.add('adf');box.textContent='';
  var own=!o.cepInput,inp=o.cepInput||h('input',{class:'adf-in',type:'text',inputmode:'numeric',autocomplete:'postal-code',maxlength:'9',placeholder:'CEP de entrega','aria-label':'CEP de entrega'});
  var btn=h('button',{class:'adf-bt',type:'button',text:'Calcular frete'}),out=h('div',{class:'adf-out',role:'status','aria-live':'polite'});
  if(own){box.appendChild(h('p',{class:'adf-t',text:o.title||'ENTREGA'}));box.appendChild(h('div',{class:'adf-row'},[inp,btn]));}
  else{box.appendChild(h('p',{class:'adf-t',text:o.title||'ENTREGA'}));box.appendChild(h('div',{class:'adf-row'},[btn]));box.appendChild(h('small',{class:'adf-h',text:'Usa o CEP informado no endereço.'}));}
  box.appendChild(out);
  function clear(){out.textContent='';out.className='adf-out';cur=null;emit(null);}
  function msg(t,cls){out.textContent=t;out.className='adf-out '+(cls||'');}
  if(own)inp.addEventListener('input',function(){var m=maskCEP(inp.value);if(inp.value!==m)inp.value=m;inp.classList.remove('bad');clear();});
  else inp.addEventListener('input',function(){clear();});
  btn.addEventListener('click',function(){
    if(!validCEP(inp.value)){inp.classList.add('bad');msg(MSG_CEP,'bad');try{inp.focus();}catch(e){}return;}
    inp.classList.remove('bad');
    var itens=(o.getItems?o.getItems():[]).map(function(i){return {id:i.id,qty:i.qty};});
    if(!itens.length){msg('Seu carrinho está vazio.','bad');return;}
    btn.disabled=true;msg('Consultando…');
    var key=digits(inp.value)+JSON.stringify(itens);
    quote(inp.value,itens).then(function(r){
      btn.disabled=false;
      if(!r.ok){msg(r.msg||MSG_OFF,'off');cur=null;emit(null);return;}
      out.textContent='';out.className='adf-out';
      r.opcoes.forEach(function(op,i){
        var prazo=op.prazo_dias_min===op.prazo_dias_max?op.prazo_dias_max+' dias úteis':op.prazo_dias_min+' a '+op.prazo_dias_max+' dias úteis';
        var rd=h('input',{type:'radio',name:'adf-'+box.id,value:String(op.id)});
        rd.addEventListener('change',function(){cur={key:key,opcao:op};emit(op);});
        out.appendChild(h('label',{class:'adf-opt'},[rd,h('span',{},[h('b',{text:(op.transportadora?op.transportadora+' · ':'')+op.servico}),h('small',{text:'Entrega em '+prazo})]),h('span',{class:'p',text:brl(op.preco_centavos)})]));
      });
    });
  });
  return {input:inp,reset:clear};
}
/* a opção escolhida só vale para o mesmo CEP e o mesmo carrinho */
function current(cep,itens){
  if(!cur)return null;
  var key=digits(cep)+JSON.stringify((itens||[]).map(function(i){return {id:i.id,qty:i.qty};}));
  return cur.key===key?cur.opcao:null;
}
window.ADFrete={mount:mount,validCEP:validCEP,maskCEP:maskCEP,current:current,MSG_OFF:MSG_OFF};
})();
