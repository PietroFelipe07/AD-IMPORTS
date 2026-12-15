-- AD IMPORTS — liga cada produto à foto que você enviou ao bucket "produtos".
-- Lê os nomes REAIS dos arquivos em storage.objects (nada é adivinhado) e grava a URL pública em products.images.
-- Como usar: rode o PASSO 1 e confira; depois rode o PASSO 2. Pode repetir sem problema.

-- ===== PASSO 1: conferência (não altera nada) =====
with f as (
  select name as arquivo,
         regexp_replace(lower(regexp_replace(name, '^.*/', '')), '\.[a-z0-9]+$', '') as base
  from storage.objects
  where bucket_id = 'produtos'
), f2 as (select arquivo, regexp_replace(base, '[^a-z0-9]', '', 'g') as k from f),
p as (select id, name, regexp_replace(lower(name), '[^a-z0-9]', '', 'g') as k from public.products)
select p.name as produto,
       coalesce(string_agg(f2.arquivo, ' , '), '⚠ NENHUM ARQUIVO ENCONTRADO') as arquivo_encontrado,
       count(f2.arquivo) as qtd
from p left join f2 on length(f2.k) >= 5 and (f2.k = p.k or f2.k like p.k || '%' or p.k like '%' || f2.k || '%')
group by p.id, p.name order by p.name;

-- ===== PASSO 2: gravar (só produtos com exatamente 1 arquivo correspondente) =====
with f as (
  select name as arquivo,
         regexp_replace(regexp_replace(lower(regexp_replace(name, '^.*/', '')), '\.[a-z0-9]+$', ''), '[^a-z0-9]', '', 'g') as k
  from storage.objects where bucket_id = 'produtos'
), m as (
  select p.id, min(f.arquivo) as arquivo, count(*) as n
  from public.products p
  join f on length(f.k) >= 5
        and (f.k = regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g')
          or f.k like regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g') || '%'
          or regexp_replace(lower(p.name), '[^a-z0-9]', '', 'g') like '%' || f.k || '%')
  group by p.id
)
update public.products p
set images = array['https://vzawwpivqpnmsrqplzjo.supabase.co/storage/v1/object/public/produtos/'
                   || replace(replace(m.arquivo, '%', '%25'), ' ', '%20')]
from m
where m.id = p.id and m.n = 1
returning p.name, p.images[1] as foto;
