-- Endereço desconhecido não é loja nenhuma: a função que acha a loja pelo endereço deixa de
-- cair na Bewê (default_store_id) e devolve null. O app mostra a plataforma nesses casos.
-- A Bewê continua por bewe.shopconect.com.br (endereço automático pelo slug).
begin;

create or replace function public.storefront_store_id(p_host text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  with h as (select rtrim(lower(split_part(btrim(coalesce(p_host, '')), ':', 1)), '.') as host)
  select coalesce(
    (select d.store_id from public.store_domains d, h where d.hostname = h.host),
    (select s.id from public.stores s, h
      where h.host ~ '^[a-z0-9-]+\.shopconect\.com\.br$'
        and s.slug = split_part(h.host, '.', 1)))
$$;

-- Vendas recentes: sem loja informada, nenhuma (antes: as da Bewê).
create or replace function public.get_storefront_recent_sales(p_store uuid default null)
    returns table(product_name text, city text, state text, purchased_at timestamp with time zone)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select oi.name_snapshot, nullif(btrim(o.shipping_city), ''),
         nullif(upper(btrim(o.shipping_state::text)), ''), o.created_at
  from public.orders o join public.order_items oi on oi.order_id = o.id
  where p_store is not null and o.store_id = p_store
    and o.status = 'paid' and o.created_at >= now() - interval '48 hours'
    and length(btrim(oi.name_snapshot)) > 0
  order by o.created_at desc limit 5;
$$;

commit;
