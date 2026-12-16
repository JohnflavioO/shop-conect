-- Ordem das vitrines da página inicial (promoções e categorias), escolhida em Aparência.
-- Fica em platform_settings ('home_shelf_order' = {"order": [...]}); o visitante lê só essa chave.
begin;

alter table public.platform_settings add constraint platform_settings_home_shelf_order check (
  setting_key <> 'home_shelf_order'
  or (jsonb_typeof(setting_value -> 'order') = 'array'
      and jsonb_array_length(setting_value -> 'order') <= 60)
);

create policy "public reads home shelf order" on public.platform_settings for select to anon, authenticated
  using (setting_key = 'home_shelf_order' and public.store_is_active(store_id));

commit;
