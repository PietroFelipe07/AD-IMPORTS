-- =====================================================================
-- AD IMPORTS · PAGAMENTOS · Parte 3 de 3 · Registrar o segredo do servidor (REVISÃO 2 — conteúdo igual ao da revisão 1)
-- MODELO: NÃO rode como está. Siga o passo a passo.
--
-- O segredo é uma senha longa que só o servidor do Netlify (e mais ninguém) conhece.
-- O banco guarda apenas o "hash" dele; o segredo em si NUNCA entra no SQL, no GitHub ou no histórico do Supabase.
--
-- 1) No seu computador, gere o segredo e o hash (terminal; mantenha o segredo só para você):
--        SEGREDO=$(openssl rand -hex 32); echo "$SEGREDO"; printf %s "$SEGREDO" | sha256sum
--    A 1ª linha é o SEGREDO  -> vai para a variável PAGAMENTO_DB_SEGREDO no Netlify (marcar como secreta).
--    A 2ª linha (64 caracteres, antes do "-") é o HASH -> é o que entra aqui.
-- 2) Troque COLE_AQUI_O_HASH_DE_64_CARACTERES abaixo pelo hash e rode no SQL Editor.
-- Para trocar o segredo no futuro, repita os passos (o comando abaixo substitui o anterior).
-- =====================================================================
insert into public.payment_server_secret (id, secret_sha256)
values (true, 'COLE_AQUI_O_HASH_DE_64_CARACTERES')
on conflict (id) do update set secret_sha256 = excluded.secret_sha256, updated_at = now();
