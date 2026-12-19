/* AD Imports · pagamento online (Mercado Pago · Checkout Transparente): Pix e cartão DENTRO da loja.
 * Fica DESLIGADO enquanto o servidor não responder "ativo": nesse caso o checkout continua exatamente como antes
 * (pedido pelo WhatsApp). Aqui nunca passa número de cartão: o Card Payment Brick (Mercado Pago) devolve só um token.
 * A chave usada no navegador é a PÚBLICA, que o próprio Mercado Pago entrega para este fim. */
(function(){
'use strict';
if(window.ADPag)return;
var FN='/.netlify/functions/';
var cfg=null;
var ready=fetch(FN+'pagamento-config',{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){cfg=j&&j.ativo&&j.publicKey?j:null;},function(){cfg=null;});

function h(t,a,k){var e=document.createElement(t);a=a||{};Object.keys(a).forEach(function(n){var v=a[n];if(v==null||v===false)return;if(n==='class')e.className=v;else if(n==='text')e.textContent=v;else if(n.slice(0,2)==='on')e.addEventListener(n.slice(2),v);else e.setAttribute(n,v);});(k||[]).forEach(function(c){if(c!=null)e.appendChild(typeof c==='string'?document.createTextNode(c):c);});return e;}
function brl(c){return (c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}).replace(/\u00a0/g,' ');}
function emailDoToken(t){try{var p=JSON.parse(atob(String(t).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));return /^\S+@\S+$/.test(p.email||'')?p.email:'';}catch(e){return '';}}

var css='.adp{max-width:560px;margin:0 auto;color:#fff;font:inherit}'
+'.adp h3{font-family:"Bodoni Moda",serif;font-weight:500;letter-spacing:.06em;font-size:1.3rem;margin:0 0 6px}'
+'.adp .adp-tot{font-size:1.9rem;color:#F1D27A;margin:0 0 16px}.adp .adp-sub{color:#B9B9B9;font-size:.9rem;margin:0 0 14px;line-height:1.5}'
+'.adp-tabs{display:flex;gap:8px;margin:0 0 16px}.adp-tab{flex:1;min-height:48px;border-radius:10px;border:1px solid rgba(214,173,55,.4);background:#050403;color:#d6d6d6;font:inherit;font-weight:600;letter-spacing:.08em;font-size:.82rem;cursor:pointer}'
+'.adp-tab[aria-selected=true]{background:#D6AD37;color:#080808;border-color:#D6AD37}'
+'.adp-pane{border:1px solid rgba(214,173,55,.25);border-radius:12px;padding:16px;background:rgba(255,255,255,.02)}'
+'.adp-btn{min-height:48px;padding:0 20px;border-radius:10px;border:1px solid #D6AD37;background:#D6AD37;color:#080808;font:inherit;font-weight:700;letter-spacing:.08em;cursor:pointer}.adp-btn:disabled{opacity:.55;cursor:wait}'
+'.adp-btn.ghost{background:transparent;color:#F1D27A}.adp-link{background:none;border:0;color:#F1D27A;text-decoration:underline;font:inherit;cursor:pointer;padding:12px 0;margin-top:8px}'
+'.adp-qr{display:block;width:230px;height:230px;max-width:100%;margin:6px auto 12px;background:#fff;padding:8px;border-radius:10px}'
+'.adp-code{width:100%;min-height:84px;box-sizing:border-box;background:#0b0a08;border:1px solid rgba(255,255,255,.28);border-radius:10px;color:#fff;padding:10px;font:12px/1.4 monospace;resize:none}'
+'.adp-msg{margin:12px 0 0;font-size:.92rem;line-height:1.45}.adp-msg.bad{color:#f6a698}.adp-msg.ok{color:#9fe0a6}.adp-msg.wait{color:#F1D27A}'
+'.adp-ok{text-align:center;padding:10px 0}.adp-ok .tick{font-size:2.4rem;color:#9fe0a6}.adp-row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:14px}'
+'.adp-test{border:2px solid #F1D27A;background:rgba(241,210,122,.12);color:#F1D27A;border-radius:10px;padding:12px 14px;margin:0 0 14px;font-size:.9rem;line-height:1.45}.adp-test b{display:block;letter-spacing:.06em;margin-bottom:4px}'
+'.adp-note{font-size:.82rem;color:#B9B9B9;margin:10px 0 0;line-height:1.45}';
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);

function post(url,tok,body){return fetch(FN+url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok},body:JSON.stringify(body)}).then(function(r){return r.json().catch(function(){return {};}).then(function(j){j.__s=r.status;return j;});},function(){return {__s:0,erro:'Sem conexão. Tente novamente.'};});}
function get(url,tok){return fetch(FN+url,{headers:{Authorization:'Bearer '+tok},cache:'no-store'}).then(function(r){return r.json().catch(function(){return {};}).then(function(j){j.__s=r.status;return j;});},function(){return {__s:0};});}

function loadSDK(){
  return new Promise(function(res,rej){
    if(window.MercadoPago)return res();
    var s=document.createElement('script');s.src='https://sdk.mercadopago.com/js/v2';s.onload=function(){res();};s.onerror=function(){rej(new Error('sdk'));};document.head.appendChild(s);
  });
}

/* o.numero, o.totalCents, o.getToken():Promise<jwt>, o.host (elemento), o.waManual (url), o.waPaid (url), o.onPaid() */
function open(o){
  var host=o.host,tok=null,poll=null,brick=null,mp=null,done=false,busy=false;
  host.textContent='';host.hidden=false;
  var teste=!!(cfg&&cfg.ambiente==='test');
  var box=h('div',{class:'adp'});host.appendChild(box);
  if(teste)box.appendChild(h('div',{class:'adp-test',role:'note'},[h('b',{text:'AMBIENTE DE TESTE · NENHUMA COBRANÇA REAL'}),'O Pix e o cartão desta tela são uma simulação do Mercado Pago. O código Pix de teste NÃO pode ser pago pelo aplicativo do banco: ele é aprovado automaticamente pelo Mercado Pago em instantes. O pedido real não é marcado como pago e o estoque não é alterado.']));
  var msg=h('p',{class:'adp-msg',role:'status','aria-live':'polite'});
  function say(t,c){msg.textContent=t||'';msg.className='adp-msg '+(c||'');}
  function stop(){if(poll){clearInterval(poll);poll=null;}try{if(brick&&brick.unmount)brick.unmount();}catch(e){}brick=null;}

  var tabPix=h('button',{class:'adp-tab',type:'button',role:'tab','aria-selected':'true',text:'PIX'});
  var tabCard=h('button',{class:'adp-tab',type:'button',role:'tab','aria-selected':'false',text:'CARTÃO'});
  var panePix=h('div',{class:'adp-pane',role:'tabpanel'});
  var paneCard=h('div',{class:'adp-pane',role:'tabpanel',hidden:true});
  var manual=h('button',{class:'adp-link',type:'button',text:'Prefiro combinar o pagamento pelo WhatsApp',onclick:function(){
    stop();say('Pedido nº '+o.numero+' registrado e aguardando pagamento. Combine o pagamento pelo WhatsApp.','wait');window.open(o.waManual,'_blank','noopener');}});

  function success(){
    if(done)return;done=true;stop();try{o.onPaid&&o.onPaid();}catch(e){}
    box.textContent='';
    box.appendChild(h('div',{class:'adp-ok'},[h('div',{class:'tick','aria-hidden':'true',text:'✓'}),h('h3',{text:'PAGAMENTO CONFIRMADO'}),
      h('p',{class:'adp-sub',text:'Pedido nº '+o.numero+' pago. Obrigado pela compra! Se quiser, fale com a gente sobre a entrega.'}),
      h('div',{class:'adp-row'},[h('a',{class:'adp-btn',href:o.waPaid,target:'_blank',rel:'noopener',text:'FALAR COM A AD IMPORTS',style:'display:inline-flex;align-items:center;text-decoration:none'}),
        h('button',{class:'adp-btn ghost',type:'button',text:'FECHAR',onclick:function(){host.hidden=true;if(o.onClose)o.onClose();}})])]));
  }
  function testeAprovado(){
    if(done)return;done=true;stop();box.textContent='';
    box.appendChild(h('div',{class:'adp-ok'},[h('div',{class:'tick','aria-hidden':'true',text:'✓'}),h('h3',{text:'PAGAMENTO DE TESTE APROVADO'}),
      h('p',{class:'adp-sub',text:'O Mercado Pago aprovou esta order de teste (resposta verificada pelo servidor). Nada foi cobrado, o pedido nº '+o.numero+' continua aguardando pagamento e o estoque não foi alterado.'}),
      h('div',{class:'adp-row'},[h('button',{class:'adp-btn ghost',type:'button',text:'FECHAR',onclick:function(){host.hidden=true;if(o.onClose)o.onClose();}})])]));
  }
  function startPoll(){
    if(poll||done)return;var t0=Date.now();
    poll=setInterval(function(){
      if(done||Date.now()-t0>35*60*1000){stop();return;}
      o.getToken().then(function(t){return get('pagamento-status?pedido='+o.numero,t);}).then(function(r){
        if(done)return;
        if(r.status==='test_approved')return testeAprovado();
        if(r.pago||r.status==='paid')return success();
        if(r.status==='failed'||r.status==='expired'||r.status==='canceled'){stop();say(r.status==='expired'?'O Pix expirou. Gere um novo para pagar.':(r.mensagem||'Pagamento não concluído. Tente novamente.'),'bad');resetPix();}
      });
    },5000);
  }

  /* ---------- Pix ---------- */
  var pixOut=h('div');
  var pixBtn=h('button',{class:'adp-btn',type:'button',text:'GERAR PIX',onclick:gerarPix});
  function resetPix(){pixOut.textContent='';pixBtn.hidden=false;pixBtn.disabled=false;busy=false;}
  panePix.appendChild(h('p',{class:'adp-sub',text:'Você recebe um QR Code e o código Copia e Cola. Assim que o Pix for pago, o pedido é confirmado automaticamente.'}));
  panePix.appendChild(pixBtn);panePix.appendChild(pixOut);
  function mostrarPix(p){
    pixBtn.hidden=true;pixOut.textContent='';
    if(p.qr_base64)pixOut.appendChild(h('img',{class:'adp-qr',alt:'QR Code do Pix',src:'data:image/png;base64,'+p.qr_base64}));
    if(p.copia_e_cola){
      var ta=h('textarea',{class:'adp-code',readonly:'readonly','aria-label':'Pix Copia e Cola'});ta.value=p.copia_e_cola;pixOut.appendChild(ta);
      pixOut.appendChild(h('div',{class:'adp-row'},[h('button',{class:'adp-btn',type:'button',text:'COPIAR CÓDIGO',onclick:function(){
        function ok(){say(teste?'Código copiado. Em teste ele NÃO funciona no app do banco; aguarde a aprovação automática.':'Código copiado. Cole no app do seu banco (Pix Copia e Cola).','ok');}
        function manual(){ta.focus();ta.select();say('Não foi possível copiar automaticamente. O código está selecionado: copie com Ctrl+C (ou segure e toque em Copiar).','wait');}
        if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(p.copia_e_cola).then(ok,manual);else{ta.focus();ta.select();var c=false;try{c=document.execCommand('copy');}catch(e){}c?ok():manual();}}})]));
    }
    pixOut.appendChild(h('p',{class:'adp-note',text:'Valor do pedido: '+brl(o.totalCents)+'.'}));
    if(teste&&p.valor_no_codigo_centavos!=null&&p.valor_no_codigo_centavos!==o.totalCents)pixOut.appendChild(h('p',{class:'adp-note',text:'Atenção (teste): o código de teste devolvido pelo Mercado Pago embute '+brl(p.valor_no_codigo_centavos)+', diferente do pedido. Isso só acontece no ambiente de teste, onde o Pix é simulado.'}));
    var ate=p.expira_em?new Date(p.expira_em):null;
    say('Aguardando o pagamento…'+(ate&&!isNaN(ate)?' Válido até '+ate.toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+'.':''),'wait');
    startPoll();
  }
  function gerarPix(){
    if(busy)return;busy=true;pixBtn.disabled=true;say('Gerando o Pix…','wait');
    o.getToken().then(function(t){tok=t;return post('pagar',t,{pedido:o.numero,metodo:'pix'});}).then(function(r){
      busy=false;
      if(r.status==='test_approved')return testeAprovado();
      if(r.status==='paid')return success();
      if(r.pix&&(r.pix.copia_e_cola||r.pix.qr_base64))return mostrarPix(r.pix);
      pixBtn.disabled=false;say(r.erro||'Não foi possível gerar o Pix agora. Tente de novo ou combine pelo WhatsApp.','bad');
    },function(){busy=false;pixBtn.disabled=false;say('Sua sessão expirou. Entre novamente.','bad');});
  }

  /* ---------- Cartão (Card Payment Brick) ---------- */
  var brickBox=h('div',{id:'adp-brick'});
  paneCard.appendChild(h('p',{class:'adp-sub',text:'Crédito ou débito, conforme habilitado pelo Mercado Pago. As parcelas, os juros e o valor total aparecem no formulário abaixo, antes de você confirmar.'}));
  paneCard.appendChild(brickBox);
  paneCard.appendChild(h('p',{class:'adp-note',text:'Os dados do cartão são digitados direto no ambiente seguro do Mercado Pago. A AD Imports não recebe nem guarda o número do cartão nem o CPF.'}));
  var brickStarted=false;
  function iniciarBrick(){
    if(brickStarted)return;brickStarted=true;say('Carregando o formulário seguro…','wait');
    Promise.all([loadSDK(),o.getToken()]).then(function(v){
      tok=v[1];mp=new window.MercadoPago(cfg.publicKey,{locale:'pt-BR'});
      return mp.bricks().create('cardPayment','adp-brick',{
        initialization:{amount:o.totalCents/100,payer:{email:emailDoToken(tok)}},
        customization:{paymentMethods:{minInstallments:1,maxInstallments:12},visual:{style:{theme:'dark'}}},
        callbacks:{
          onReady:function(){say('');},
          onError:function(){say('Confira os dados do cartão.','bad');},
          onSubmit:function(f){
            return new Promise(function(res,rej){
              say('Processando o pagamento…','wait');
              var idn=f.payer&&f.payer.identification;
              o.getToken().then(function(t){return post('pagar',t,{pedido:o.numero,metodo:'cartao',cartao:{token:f.token,payment_method_id:f.payment_method_id,installments:Number(f.installments)||1,
                identification:idn&&idn.type==='CPF'?{type:'CPF',number:String(idn.number||'').replace(/\D/g,'')}:undefined}});}).then(function(r){
                if(r.status==='test_approved'){res();return testeAprovado();}
                if(r.status==='paid'){res();return success();}
                if(r.status==='pending'||r.status==='processing'){res();say('Pagamento em análise. Avisamos aqui assim que for confirmado.','wait');return startPoll();}
                say(r.mensagem||r.erro||'Pagamento não aprovado. Tente outro cartão ou use o Pix.','bad');rej();
              },function(){say('Não foi possível concluir. Tente novamente.','bad');rej();});
            });
          },
        },
      });
    }).then(function(b){brick=b;},function(){brickStarted=false;say('Não foi possível carregar o formulário do cartão. Use o Pix ou combine pelo WhatsApp.','bad');});
  }

  function sel(card){
    tabPix.setAttribute('aria-selected',card?'false':'true');tabCard.setAttribute('aria-selected',card?'true':'false');
    panePix.hidden=card;paneCard.hidden=!card;say('');if(card)iniciarBrick();
  }
  tabPix.addEventListener('click',function(){sel(false);});tabCard.addEventListener('click',function(){sel(true);});

  box.appendChild(h('h3',{text:'PAGAMENTO · PEDIDO Nº '+o.numero}));
  box.appendChild(h('p',{class:'adp-tot',text:brl(o.totalCents)}));
  box.appendChild(h('div',{class:'adp-tabs',role:'tablist'},[tabPix,tabCard]));
  box.appendChild(panePix);box.appendChild(paneCard);box.appendChild(msg);box.appendChild(manual);
  try{host.scrollIntoView({block:'nearest'});}catch(e){}
  return {close:function(){stop();host.hidden=true;}};
}
window.ADPag={ready:ready,active:function(){return !!cfg;},open:open};
})();
