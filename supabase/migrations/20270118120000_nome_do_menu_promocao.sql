-- Nome do item de promoções no menu da loja (padrão "Promoção"), escolhido na Central.
-- Fica em platform_settings ('promotion_menu_label'); o visitante lê só essa chave.
begin;

alter table public.platform_settings add constraint platform_settings_promotion_menu_label check (
  setting_key <> 'promotion_menu_label'
  or (jsonb_typeof(setting_value -> 'label') = 'string'
      and length(btrim(setting_value ->> 'label')) between 1 and 30)
);

create policy "public reads promotion menu label" on public.platform_settings for select to anon, authenticated
  using (setting_key = 'promotion_menu_label' and public.store_is_active(store_id));

commit;
