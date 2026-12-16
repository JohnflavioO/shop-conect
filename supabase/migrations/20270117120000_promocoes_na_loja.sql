-- Promoções da Central passam a valer na loja: preço com desconto na vitrine, no menu
-- "Promoção" e no pedido. Vale a promoção ligada e dentro das datas que der o menor preço;
-- uma promoção que zeraria o preço é ignorada.
begin;

create function public.promotion_price(p_product uuid, p_price numeric) returns numeric
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(min(v.price), round(p_price, 2))
  from public.products p
  join public.marketing_promotions m on m.store_id = p.store_id
   and m.is_active
   and (m.starts_at is null or m.starts_at <= now())
   and (m.ends_at is null or m.ends_at > now())
   and (m.target_mode = 'all'
     or (m.target_mode = 'products' and exists (
           select 1 from public.marketing_promotion_products x
            where x.promotion_id = m.id and x.product_id = p.id))
     or (m.target_mode = 'categories' and exists (
           select 1 from public.marketing_promotion_categories c
            where c.promotion_id = m.id and c.category = p.category)))
  cross join lateral (
    select round(case when m.discount_type = 'percentage'
                      then p_price * (1 - m.discount_value / 100)
                      else p_price - m.discount_value end, 2) as price
  ) v
  where p.id = p_product and v.price > 0
$$;
revoke all on function public.promotion_price(uuid, numeric) from public;
grant execute on function public.promotion_price(uuid, numeric) to service_role;

-- Vitrine: só os produtos publicados da loja que estão com preço de promoção agora.
create function public.storefront_promotion_prices(p_store uuid)
    returns table (product_id uuid, promo_price numeric)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select p.id, x.price
  from public.products p
  join public.product_prices pr on pr.product_id = p.id and pr.customer_price > 0
  cross join lateral (select public.promotion_price(p.id, pr.customer_price) as price) x
  where p.store_id = p_store and p.status = 'published' and x.price < pr.customer_price
$$;
revoke all on function public.storefront_promotion_prices(uuid) from public;
grant execute on function public.storefront_promotion_prices(uuid) to anon, authenticated, service_role;

create or replace function public.create_order(p_user_id uuid, p_idempotency_key uuid, p_items jsonb) returns uuid
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_id uuid;
  v_store uuid;
  v_stores uuid[];
  v_total numeric(12,2) := 0;
  v_base_price numeric(12,2);
  v_line_total numeric(12,2);
  v_color text;
  v_product_qty integer;
  r record;
begin
  select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then return v_id; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'itens inválidos' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    group by e->>'product_id', nullif(btrim(e->>'color'), '') having count(*) > 1
  ) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  select array_agg(distinct p.store_id) into v_stores
    from jsonb_array_elements(p_items) e join public.products p on p.id = (e->>'product_id')::uuid;
  if cardinality(v_stores) > 1 then
    raise exception 'Os produtos do carrinho são de lojas diferentes' using errcode = '23514';
  end if;
  v_store := v_stores[1];
  if v_store is null or not public.store_is_active(v_store) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  insert into public.orders (store_id, user_id, idempotency_key, total)
    values (v_store, p_user_id, p_idempotency_key, 0.01)
    on conflict (user_id, idempotency_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.orders where user_id = p_user_id and idempotency_key = p_idempotency_key;
    return v_id;
  end if;

  for r in
    select p.id, p.name, pr.customer_price, p.stock_quantity, p.colors_enabled, p.color_options,
      (e->>'qty')::integer as qty, nullif(btrim(e->>'color'), '') as color
    from jsonb_array_elements(p_items) e
    join public.products p on p.id = (e->>'product_id')::uuid and p.status = 'published' and p.store_id = v_store
    join public.product_prices pr on pr.product_id = p.id
    order by p.id, 8
  loop
    if r.qty is null or r.qty < 1 then raise exception 'quantidade inválida' using errcode = '22023'; end if;
    if r.colors_enabled then
      if r.color is null then
        raise exception 'escolha a cor de %', r.name using errcode = '22023';
      end if;
      select c->>'name' into v_color from jsonb_array_elements(r.color_options) c
       where c->>'name' = r.color and coalesce((c->>'available')::boolean, true);
      if v_color is null then
        raise exception 'cor indisponível para %', r.name using errcode = '23514';
      end if;
    else
      v_color := null;  -- produto sem escolha de cor: ignora o que vier
    end if;
    select sum((x->>'qty')::integer) into v_product_qty
      from jsonb_array_elements(p_items) x where (x->>'product_id')::uuid = r.id;
    if r.stock_quantity is null or r.stock_quantity < v_product_qty then
      raise exception 'estoque insuficiente para %', r.id using errcode = '23514';
    end if;
    v_base_price := public.promotion_price(r.id, r.customer_price);
    if v_base_price is null or v_base_price <= 0 then raise exception 'produto sem preço válido' using errcode = '23514'; end if;
    v_line_total := round(v_base_price * r.qty, 2);

    if v_line_total <= 0 then raise exception 'O desconto aplicado deixou o produto sem valor de cobrança.' using errcode = '23514'; end if;
    insert into public.order_items (order_id, product_id, name_snapshot, unit_price, qty, line_total, color)
      values (v_id, r.id, r.name, round(v_line_total / r.qty, 2), r.qty, v_line_total, v_color);
    v_total := v_total + v_line_total;
    v_color := null;
  end loop;

  if (select count(*) from public.order_items where order_id = v_id) <> jsonb_array_length(p_items) then
    raise exception 'produto indisponível ou duplicado' using errcode = '23514';
  end if;
  update public.orders set total = v_total + coalesce(shipping_amount, 0), updated_at = now() where id = v_id;
  return v_id;
end $$;

commit;
