-- =====================================================================
-- AD IMPORTS — produtos iniciais (os mesmos que já estão no site)
-- Rode UMA vez, depois do arquivo 01. Só insere se a tabela estiver vazia.
-- Estoque começa SEM controle (em branco): defina as quantidades reais no painel.
-- =====================================================================
insert into public.products
  (name, brand, category, kind_label, volume_ml, concentration, description, notes, reference, price_cents, sort_order, images)
select * from (values
  ($q$Liberal L'Eau Nue$q$, $q$Yves Saint Laurent$q$, $q$arabe$q$, $q$Perfume importado$q$, 100, $q$Eau de Parfum$q$, $q$Perfume importado Eau de Parfum, na apresentação comercial de 100 ml, inspirado em Libre L'Absolu Platine.$q$, null, $q$Inspiração: Libre L'Absolu Platine, Yves Saint Laurent$q$, 29990, 1, array['/img/produtos/liberal-l-eau-nue.webp']::text[]),
  ($q$Scuderia Ferrari Black$q$, null, $q$arabe$q$, $q$Perfume importado masculino$q$, 125, $q$Eau de Toilette$q$, $q$Perfume importado masculino Eau de Toilette.$q$, $q$Bergamota, limão, hortelã, lavanda, rosa, especiarias, âmbar, cedro, baunilha e musk.$q$, null, 27500, 2, array['/img/produtos/scuderia-ferrari-black.webp']::text[]),
  ($q$Arabia The Beauty$q$, $q$Le Chameau$q$, $q$arabe$q$, $q$Perfume árabe$q$, 25, $q$Eau de Parfum$q$, $q$Uma fragrância sofisticada e envolvente, com personalidade marcante e apresentação luxuosa. Uma excelente opção para quem aprecia perfumes orientais.$q$, null, null, 32499, 3, array['/img/produtos/arabia-the-beauty.webp']::text[]),
  ($q$Smoky Coffee$q$, $q$Almas$q$, $q$arabe$q$, $q$Perfume árabe$q$, 100, $q$Eau de Parfum$q$, $q$Perfume árabe Eau de Parfum inspirado em Tom Ford Café Rose.$q$, $q$Ameixa, davana, rum, jasmim, flores brancas, âmbar, musk, baunilha e patchouli.$q$, $q$Inspiração: Tom Ford Café Rose$q$, 27500, 4, array['/img/produtos/smoky-coffee.webp']::text[]),
  ($q$Smoky Mango$q$, $q$Almas$q$, $q$arabe$q$, $q$Perfume árabe$q$, 100, $q$Eau de Parfum$q$, $q$Fragrância oriental frutada.$q$, $q$Manga, gengibre, limão, frutas vermelhas, cumarina, jasmim, cedro, musk, âmbar e cypriol.$q$, null, 27500, 5, array['/img/produtos/smoky-mango.webp']::text[]),
  ($q$Delilah Viola$q$, $q$Maison Alhambra$q$, $q$feminino$q$, $q$Perfume árabe feminino$q$, 100, $q$Eau de Parfum$q$, $q$Perfume árabe feminino Eau de Parfum, com referência olfativa em Palatine, da Parfums de Marly.$q$, null, $q$Referência olfativa: Palatine, Parfums de Marly$q$, 29990, 6, array['/img/produtos/delilah-viola.webp']::text[]),
  ($q$Reyna Pour Femme$q$, null, $q$feminino$q$, $q$Perfume árabe feminino$q$, 100, $q$Eau de Parfum$q$, $q$Perfume árabe feminino Eau de Parfum, com referência olfativa em Oriana, da Parfums de Marly.$q$, null, $q$Referência olfativa: Oriana, Parfums de Marly$q$, 29990, 7, array['/img/produtos/reyna-pour-femme.webp']::text[]),
  ($q$Vanilla Voyage$q$, $q$Maison Asrar$q$, $q$feminino$q$, $q$Perfume feminino$q$, 100, $q$Eau de Parfum$q$, $q$Fragrância envolvente e sofisticada, combinando baunilha, notas cremosas e amadeiradas.$q$, $q$Baunilha, caramelo e notas amadeiradas.$q$, null, 43000, 8, array['/img/produtos/vanilla-voyage.webp']::text[]),
  ($q$Dream Jasmine$q$, $q$Brand Collection Nº 362$q$, $q$feminino$q$, $q$Perfume feminino$q$, 25, $q$Eau de Parfum$q$, $q$Perfume feminino Eau de Parfum inspirado em J'adore, da Dior.$q$, null, $q$Inspiração: J'adore, Dior$q$, 9000, 9, array['/img/produtos/dream-jasmine.webp']::text[])
) as v(name, brand, category, kind_label, volume_ml, concentration, description, notes, reference, price_cents, sort_order, images)
where not exists (select 1 from public.products);
