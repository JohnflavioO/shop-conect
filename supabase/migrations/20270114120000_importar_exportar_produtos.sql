-- Integrações > Planilha: o lojista exporta os produtos da loja e importa uma planilha (a da
-- Shopconect ou a exportada do ERP). SKU igual atualiza; SKU novo (ou sem SKU) cria como rascunho.
-- Célula vazia não apaga nada: mantém o que a loja já tinha. Tudo ou nada: um erro desfaz a importação.
begin;

create function public.admin_export_products()
    returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'sku', p.sku, 'name', p.name, 'price', pr.customer_price, 'stock', p.stock_quantity,
      'category', p.category, 'brand', p.brand, 'description', p.description,
      'weight_kg', p.weight_kg, 'height_cm', p.height_cm, 'width_cm', p.width_cm,
      'length_cm', p.length_cm, 'status', p.status,
      'image_url', (select i.url from public.product_images i where i.product_id = p.id
                    order by i.position, i.id limit 1)
    ) order by p.name)
    from public.products p
    left join public.product_prices pr on pr.product_id = p.id
    where p.store_id = v_store
  ), '[]'::jsonb);
end $$;
revoke all on function public.admin_export_products() from public, anon;
grant execute on function public.admin_export_products() to authenticated, service_role;

-- p_rows: [{line, sku, name, price, stock, category, brand, description, weight_kg, height_cm,
--           width_cm, length_cm, image_url}] — chave ausente ou null = manter o atual.
create function public.admin_import_products(p_rows jsonb)
    returns jsonb
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid := public.acting_store_id();
  r jsonb; v_line text; v_id uuid; v_sku text; v_name text; v_category text; v_image text;
  v_price numeric; v_stock integer; v_w numeric; v_h numeric; v_wd numeric; v_l numeric;
  v_created integer := 0; v_updated integer := 0;
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Acesso administrativo obrigatório' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Planilha inválida' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Importe no máximo 2.000 produtos por vez.' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_line := coalesce(r->>'line', '?');
    begin
      v_sku := nullif(upper(btrim(coalesce(r->>'sku', ''))), '');
      v_name := nullif(btrim(coalesce(r->>'name', '')), '');
      v_category := nullif(btrim(coalesce(r->>'category', '')), '');
      v_image := nullif(btrim(coalesce(r->>'image_url', '')), '');
      v_price := (r->>'price')::numeric;
      v_stock := (r->>'stock')::integer;
      v_w := (r->>'weight_kg')::numeric; v_h := (r->>'height_cm')::numeric;
      v_wd := (r->>'width_cm')::numeric; v_l := (r->>'length_cm')::numeric;
      if v_name is not null and length(v_name) > 200 then raise exception 'nome com mais de 200 letras'; end if;
      if v_sku is not null and length(v_sku) > 60 then raise exception 'SKU com mais de 60 caracteres'; end if;
      if v_price < 0 then raise exception 'preço negativo'; end if;
      if v_stock < 0 then raise exception 'estoque negativo'; end if;
      if v_w <= 0 or v_h <= 0 or v_wd <= 0 or v_l <= 0 then raise exception 'peso e medidas devem ser maiores que zero'; end if;
      if v_image is not null and v_image !~ '^https://' then raise exception 'a imagem precisa começar com https://'; end if;

      v_id := null;
      if v_sku is not null then
        select id into v_id from public.products
         where store_id = v_store and upper(btrim(sku)) = v_sku;
      end if;

      if v_category is not null then
        insert into public.product_categories(store_id, name) values (v_store, v_category)
        on conflict (store_id, (lower(btrim(name)))) do nothing;
      end if;

      if v_id is null then
        if v_name is null then raise exception 'produto novo precisa de nome'; end if;
        insert into public.products(store_id, name, brand, sku, category, description, status,
                                    stock_quantity, weight_kg, height_cm, width_cm, length_cm)
        values (v_store, v_name, left(coalesce(btrim(r->>'brand'), ''), 100),
                coalesce(v_sku, public.generate_product_sku(v_category, v_store)), v_category,
                nullif(btrim(coalesce(r->>'description', '')), ''), 'draft',
                v_stock, v_w, v_h, v_wd, v_l)
        returning id into v_id;
        insert into public.product_prices(product_id, currency, customer_price, updated_at)
        values (v_id, 'BRL', v_price, now());
        v_created := v_created + 1;
      else
        update public.products set
          name = coalesce(v_name, name),
          brand = coalesce(left(nullif(btrim(r->>'brand'), ''), 100), brand),
          category = coalesce(v_category, category),
          description = coalesce(nullif(btrim(coalesce(r->>'description', '')), ''), description),
          stock_quantity = coalesce(v_stock, stock_quantity),
          stock_confirmed = case when coalesce(v_stock, stock_quantity, 0) > 0 then stock_confirmed else false end,
          weight_kg = coalesce(v_w, weight_kg), height_cm = coalesce(v_h, height_cm),
          width_cm = coalesce(v_wd, width_cm), length_cm = coalesce(v_l, length_cm),
          row_version = row_version + 1, updated_at = now()
        where id = v_id;
        if v_price is not null then
          insert into public.product_prices(product_id, currency, customer_price, updated_at)
          values (v_id, 'BRL', v_price, now())
          on conflict (product_id) do update set customer_price = excluded.customer_price, updated_at = now();
        end if;
        v_updated := v_updated + 1;
      end if;

      if v_image is not null then
        delete from public.product_images where product_id = v_id and position = 0;
        insert into public.product_images(product_id, url, position) values (v_id, v_image, 0);
      end if;
    exception
      when sqlstate '23514' then
        raise exception 'Linha %: %', v_line, sqlerrm using errcode = '23514';
      when others then
        raise exception 'Linha %: %', v_line, sqlerrm using errcode = '22023';
    end;
  end loop;
  return jsonb_build_object('created', v_created, 'updated', v_updated);
end $$;
revoke all on function public.admin_import_products(jsonb) from public, anon;
grant execute on function public.admin_import_products(jsonb) to authenticated, service_role;

commit;
