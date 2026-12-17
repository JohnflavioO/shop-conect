-- Foto do círculo da categoria na página inicial, escolhida pelo lojista em Categorias.
-- Vazio = automática (foto do primeiro produto da categoria, como antes).
alter table public.product_categories
  add column cover_image_url text
    constraint product_categories_cover_check
    check (cover_image_url is null or (cover_image_url ~ '^https://' and char_length(cover_image_url) <= 600));
