-- AD IMPORTS — grava a foto de cada perfume (só a coluna de imagens). Copie TUDO e clique Run.
-- Não altera preço, estoque, nome nem nenhum outro dado.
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
