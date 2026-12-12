-- Loja Modelo: loja interna de demonstração (demo.shopconect.com.br), recriável por seed.
-- Não vende: pedido real é recusado no banco; só o seed grava pedidos de exemplo.
begin;

alter table public.stores add column demo boolean not null default false;
comment on column public.stores.demo is
  'Loja de demonstração da plataforma: não vende, aviso na vitrine, fora dos buscadores.';

-- Pedido em loja de demonstração: recusado, exceto pelo seed (variável local da transação).
create function public.orders_refuse_demo() returns trigger
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if exists (select 1 from public.stores where id = new.store_id and demo)
     and coalesce(current_setting('app.demo_seed', true), '') <> 'on' then
    raise exception 'Esta é uma loja de demonstração e não vende.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger orders_refuse_demo before insert on public.orders
  for each row execute function public.orders_refuse_demo();

/**
 * Cria ou recria a Loja Modelo sempre igual. Só o servidor (chave de serviço) chama.
 * p_owner: usuário de teste da Loja Modelo (dono do painel, usado nas capturas).
 * p_catalog: {categories: [..], products: [{name, sku, category, description, price, stock,
 *            image, colors: [{name, hex}]}], orders: [{customer, status, items: [{sku, qty, color}]}]}
 */
create function public.platform_seed_demo_store(p_owner uuid, p_catalog jsonb) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid;
  v_plan uuid;
  v_product uuid;
  v_order uuid;
  v_total numeric(12,2);
  p jsonb;
  o jsonb;
  i jsonb;
  n integer := 0;
begin
  perform set_config('app.demo_seed', 'on', true);

  insert into public.stores (slug, name, status, internal, demo)
  values ('demo', 'Loja Modelo', 'active', true, true)
  on conflict (slug) do update set name = 'Loja Modelo', status = 'active', internal = true,
    demo = true, suspension_reason = null, suspended_at = null, suspension_source = null
  returning id into v_store;

  -- Venda+ em cortesia: recursos pelo plano, visível na Central, sem exceção no código.
  select id into v_plan from public.plans where lower(btrim(name)) = 'venda+' order by sort_order limit 1;
  insert into public.store_subscriptions (store_id, plan_id, status, trial_ends_at)
  values (v_store, v_plan, 'courtesy', null)
  on conflict (store_id) do update set plan_id = excluded.plan_id, status = 'courtesy',
    trial_ends_at = null;

  insert into public.store_members (store_id, user_id, role) values (v_store, p_owner, 'owner')
  on conflict do nothing;

  -- Recria o catálogo e os pedidos de exemplo.
  delete from public.order_items where order_id in (select id from public.orders where store_id = v_store);
  delete from public.orders where store_id = v_store;
  delete from public.product_images where product_id in (select id from public.products where store_id = v_store);
  delete from public.product_prices where product_id in (select id from public.products where store_id = v_store);
  delete from public.products where store_id = v_store;
  delete from public.product_categories where store_id = v_store;

  for p in select * from jsonb_array_elements(p_catalog->'categories') loop
    n := n + 1;
    insert into public.product_categories (store_id, name, position) values (v_store, p #>> '{}', n);
  end loop;

  for p in select * from jsonb_array_elements(p_catalog->'products') loop
    insert into public.products (store_id, name, sku, category, description, status, stock_quantity,
                                 stock_confirmed, colors_enabled, color_options)
    values (v_store, p->>'name', p->>'sku', p->>'category', p->>'description', 'published',
            (p->>'stock')::int, true, jsonb_array_length(coalesce(p->'colors', '[]')) > 0,
            coalesce(p->'colors', '[]'))
    returning id into v_product;
    insert into public.product_prices (product_id, customer_price) values (v_product, (p->>'price')::numeric);
    insert into public.product_images (product_id, url, position) values (v_product, p->>'image', 0);
  end loop;

  for o in select * from jsonb_array_elements(coalesce(p_catalog->'orders', '[]')) loop
    v_total := 0;
    insert into public.orders (store_id, user_id, idempotency_key, status, total, customer_name,
                               customer_email, created_at)
    values (v_store, p_owner, gen_random_uuid(), (o->>'status')::public.order_status, 1,
            o->>'customer', null, now() - make_interval(hours => coalesce((o->>'hours_ago')::int, 1)))
    returning id into v_order;
    for i in select * from jsonb_array_elements(o->'items') loop
      insert into public.order_items (order_id, product_id, name_snapshot, unit_price, qty, line_total, color)
      select v_order, pr.id, pr.name, pp.customer_price, (i->>'qty')::int,
             pp.customer_price * (i->>'qty')::int, i->>'color'
        from public.products pr join public.product_prices pp on pp.product_id = pr.id
       where pr.store_id = v_store and pr.sku = i->>'sku';
      v_total := v_total + (select pp.customer_price * (i->>'qty')::int
                              from public.products pr join public.product_prices pp on pp.product_id = pr.id
                             where pr.store_id = v_store and pr.sku = i->>'sku');
    end loop;
    update public.orders set total = v_total where id = v_order;
  end loop;

  return v_store;
end $$;
revoke all on function public.platform_seed_demo_store(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.platform_seed_demo_store(uuid, jsonb) to service_role;

commit;
