-- Kit do parceiro: um material pode ter várias artes (galeria de posts). file_url segue como a
-- primeira arte (ou o link/PDF); gallery guarda as demais, na ordem em que o parceiro vê.
begin;

alter table public.partner_kit_items
  add column gallery text[] not null default '{}'
    constraint partner_kit_gallery check (
      cardinality(gallery) <= 30
      and array_to_string(gallery, ' ') !~ '(^| )(?!https://)\S'
    );
comment on column public.partner_kit_items.gallery is
  'Artes adicionais do material (até 30, https). A primeira arte fica em file_url.';

commit;
