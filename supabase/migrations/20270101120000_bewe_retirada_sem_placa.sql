-- Bewê: retirada não exige mais placa do veículo (CPF continua exigido).
update public.store_shipping_settings
   set pickup_require_plate = false, updated_at = now()
 where store_id = '00000000-0000-4000-8000-000000000001';
insert into public.store_shipping_audit (store_id, action, detail)
select '00000000-0000-4000-8000-000000000001', 'settings_saved', '{"pickup_require_plate": false}'::jsonb
 where exists (select 1 from public.stores where id = '00000000-0000-4000-8000-000000000001');
