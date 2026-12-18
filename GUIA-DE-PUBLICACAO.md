# AD IMPORTS — o que você precisa fazer (Supabase + Netlify)

Seu projeto Supabase: https://vzawwpivqpnmsrqplzjo.supabase.co (já está configurado no site).
Nada de senha ou chave secreta fica no código. A única chave usada é a **Publishable**, que vai em variável de ambiente no Netlify.

## A) No Supabase (5 passos)

1. **Criar tabelas, segurança (RLS), regras de estoque, pasta de fotos e os 9 produtos**
   SQL Editor → New query → abra `supabase/00-INSTALAR-TUDO.sql`, copie tudo, cole e **Run**. Deve dar "Success".
2. **Criar seu usuário administrador**
   Authentication → Users → Add user → Create new user: seu e-mail + senha forte, marque *Auto Confirm User*.
3. **Dar a ele o papel de admin** (SQL Editor, troque o e-mail pelo mesmo do passo 2):
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'SEU-EMAIL@exemplo.com';
   ```
   Confirme que apareceu "Success. 1 row affected" (se for 0, o e-mail está diferente).
4. **Fechar o cadastro público**: Authentication → Sign In / Providers (ou Settings) → desligue **Allow new users to sign up**.
5. **Copiar a Publishable key**: Project Settings → API Keys → *Publishable key* (`sb_publishable_...`). Não use a *secret*.

## B) No Netlify

O Netlify precisa "construir" o site para ler suas variáveis, então o caminho é pelo GitHub
(arrastar a pasta não lê variáveis):

1. Crie um repositório **privado** no GitHub e envie o conteúdo da pasta do projeto (botão *Add file → Upload files*, arraste tudo do ZIP já descompactado).
2. Netlify → **Add new site → Import an existing project → GitHub** → escolha o repositório.
   As configurações de build já vêm do arquivo `netlify.toml` (comando `node scripts/build.js`, pasta `dist`). Não mude nada.
3. Antes de publicar (ou depois em *Site configuration → Environment variables*), crie:

   | Variável | Valor |
   |---|---|
   | `SUPABASE_PUBLISHABLE_KEY` | a chave `sb_publishable_...` |
   | `WHATSAPP_NUMBER` | opcional: já vem 5541987748879; só preencha para trocar o número |
   | `SUPABASE_URL` | opcional (já é o seu projeto) |

4. **Deploy**. Se faltar a chave ou ela for a errada (secret/service_role), o deploy **falha de propósito** com uma mensagem clara — assim a loja nunca sobe quebrada ou com chave perigosa.
5. Ao mudar uma variável: *Deploys → Trigger deploy → Clear cache and deploy site*.

## C) Usar

- Loja: `https://SEU-SITE.netlify.app/` — Painel: `https://SEU-SITE.netlify.app/admin/`
- **Primeiro acesso no painel:** abra cada um dos 9 produtos → EDITAR → informe o **estoque real** (os iniciais vêm *sem controle de estoque*, porque não inventei quantidades). Confirme também preços e textos.
- Estoque: 3+ disponível · 2 "Últimas unidades" · 1 "Última unidade" · 0 "Esgotado".
- O estoque só baixa quando você abre o pedido e clica **CONFIRMAR PAGAMENTO** (enviar pelo WhatsApp não baixa). Cancelar pedido pago devolve.
- Chegou mercadoria nova: **+ ESTOQUE** no produto.

## D) Teste rápido (faça logo após publicar)
1. Abra a loja: os 9 perfumes aparecem? 2. Faça um pedido de teste pelo carrinho (abre o WhatsApp).
3. Entre no `/admin/`: o pedido aparece em Pedidos? 4. Cadastre um perfume com foto: ele aparece na loja?
5. Cancele o pedido de teste e exclua o perfume de teste.

## Problemas comuns
- **Loja com "tentar novamente"**: o SQL do passo A1 não rodou, ou a variável da chave está errada.
- **Painel diz "sem permissão"**: passo A3 não foi feito (ou e-mail diferente).
- **Erro ao subir foto**: use JPG/PNG/WebP (o painel reduz automaticamente; limite 5 MB).
- Projeto gratuito do Supabase pausa após ~1 semana sem uso: clique em *Restore project*.

## Página individual do perfume e avaliações (branch `feature/pagina-produto`)

1. No Supabase → **SQL Editor**, rode `supabase/06-clientes-avaliacoes.sql` (pode rodar mais de uma vez). Ele liga os pedidos à conta do cliente e cria as avaliações (só quem comprou com pagamento confirmado avalia, uma vez por compra).
2. **Authentication → Providers → Email**: mantenha o cadastro (sign-ups) ligado.
3. **Authentication → URL Configuration**: inclua em *Redirect URLs* `https://SEU-SITE/conta/` e a URL da prévia (`https://deploy-preview-N--ad-imports.netlify.app/conta/`).
4. Login com Google: crie um *OAuth Client (Web)* no Google Cloud, com redirect `https://vzawwpivqpnmsrqplzjo.supabase.co/auth/v1/callback`, e cole Client ID/Secret em **Providers → Google**.
5. Para esconder uma avaliação indevida: Table Editor → `reviews` → `visible = false`.

Sem rodar o passo 1 a página do perfume funciona normalmente, só sem avaliações.

## Contas de clientes, Minha Conta e compra com login (atualização)

**Ordem dos SQLs no Supabase (SQL Editor):** `06-clientes-avaliacoes.sql` e depois `07-minha-conta-compra-com-login.sql`. Os dois podem ser rodados mais de uma vez e não apagam dados.

- O **07** cria a tabela `profiles` (cada cliente só lê e altera o próprio perfil) e passa a **exigir login** em `create_order`: pedido sem conta é recusado pelo próprio banco.
- **Pedidos antigos** (feitos antes das contas) ficam sem dono. Para listar: `select number, customer_name, phone, status, created_at from public.orders where user_id is null order by number;`. Não são ligados automaticamente a nenhuma conta.
- Atenção: depois de rodar o **07**, o site publicado ANTES desta versão deixa de conseguir registrar pedidos (ele chama a função sem login). Rode o 07 somente quando esta versão estiver publicada, ou publique e rode em seguida.
- Telas novas: `/minha-conta/` (dados + histórico de pedidos). Avaliar: botão "Avaliar produto" na página do perfume.

## Menu de usuário, Favoritos e Minhas Avaliações

Ordem dos SQLs no Supabase: `06` → `07` (ou `07a` se só quiser o perfil) → `08-favoritos-e-minhas-avaliacoes.sql`.

- O **08** cria só a tabela `favorites` (RLS: cada cliente lê, cria e apaga apenas os próprios) e, se a tabela `reviews` já existir (SQL 06), deixa o cliente **ler** as próprias avaliações. Não altera pedidos, produtos, checkout, pagamento nem estoque.
- Sem o 08: o botão Favoritar e as abas Favoritos/Minhas Avaliações mostram um aviso claro de que o recurso ainda não foi ativado. O restante do site continua funcionando.
- Meus Pedidos depende do `06` (política que deixa o cliente ver os próprios pedidos).


---

## Pagamento online (Mercado Pago · Pix e cartão) — DESLIGADO por padrão

Com `PAGAMENTO_ATIVO` ausente ou diferente de `true`, o site funciona exatamente como antes (pedido pelo WhatsApp, PIX manual).

**Como funciona quando ligado:** o cliente (logado) preenche o endereço, o pedido é registrado e a própria tela do checkout mostra
Pix (QR Code + Copia e Cola) ou cartão (Card Payment Brick do Mercado Pago, com parcelas). O pedido só vira "Pago" depois que o servidor
consulta o Mercado Pago e o banco confere valor, moeda, pedido e conta recebedora; o estoque baixa uma única vez. O WhatsApp só abre se
o cliente clicar ("Falar com a AD Imports" ou "Prefiro combinar o pagamento pelo WhatsApp").

**Arquivos:** `netlify/functions/pagar.js`, `pagamento-status.js`, `mp-webhook.js`, `pagamento-config.js`, `netlify/lib/pagamento.js`,
`js/pagamento.js`, `supabase/pag-01…`, `pag-02…`, `pag-03…`, `.env.example` (nomes das variáveis).

**Ordem para ativar (só depois de testar):**
1. SQL `pag-01-…-rev2` e `pag-02-…-rev2` no SQL Editor do Supabase. 2. Gere o segredo do servidor e rode o `pag-03-…-rev2` (passo a passo dentro do arquivo).
3. No Netlify, crie as variáveis do `.env.example` (credenciais de TESTE primeiro; marque as secretas como "Contains secret values").
4. No Mercado Pago (Suas integrações > Webhooks): URL `https://SEU-SITE/.netlify/functions/mp-webhook`, tópico **Orders**, e copie a assinatura secreta.
5. Faça um novo deploy (variáveis só valem em deploys novos), teste na prévia com as contas/cartões de teste e só então `PAGAMENTO_ATIVO=true`.
