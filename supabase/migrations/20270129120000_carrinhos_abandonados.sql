-- Carrinhos abandonados.
-- - saved_carts: o carrinho do cliente logado, por loja (o visitante sem login fica só no navegador).
-- - save_my_cart: o cliente grava o próprio carrinho; vazio apaga. A data só muda quando os itens mudam.
-- - Pagou: o carrinho salvo daquela loja é apagado.
-- - admin_abandoned_carts: o lojista vê quem deixou itens há mais de 1 hora (até 30 dias) e não
--   foi ao pagamento depois disso, com nome, e-mail e telefone do cadastro.
begin;

create table public.saved_carts (
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  items jsonb not null check (
    jsonb_typeof(items) = 'array'
    and jsonb_array_length(items) between 1 and 50
    and pg_column_size(items) <= 32000
  ),
  updated_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
comment on table public.saved_carts is 'Carrinho do cliente logado, por loja, para lembrar quem não finalizou.';
create index saved_carts_store_updated_idx on public.saved_carts (store_id, updated_at desc);

alter table public.saved_carts enable row level security;
alter table public.saved_carts force row level security;
revoke all on public.saved_carts from public, anon, authenticated;
grant select on public.saved_carts to authenticated;
create policy "cliente le o proprio carrinho" on public.saved_carts for select to authenticated
  using (user_id = auth.uid());

create function public.save_my_cart(p_store uuid, p_items jsonb) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_user uuid := auth.uid(); v_items jsonb;
begin
  if v_user is null then
    raise exception 'Entre na sua conta.' using errcode = '42501';
  end if;
  if p_store is null or not exists (select 1 from public.stores s where s.id = p_store) then
    raise exception 'Loja não encontrada.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    delete from public.saved_carts where user_id = v_user and store_id = p_store;
    return;
  end if;
  -- Guarda só os campos conhecidos, com tamanho limitado.
  select jsonb_agg(jsonb_build_object(
           'slug', left(e->>'slug', 200),
           'name', left(coalesce(e->>'name', ''), 200),
           'qty', case when (e->>'qty') ~ '^[0-9]{1,4}$' then greatest(1, (e->>'qty')::int) else 1 end,
           'color', nullif(left(coalesce(e->>'color', ''), 60), ''),
           'image', case when (e->>'image') ~ '^(https://|/)' then left(e->>'image', 500) end
         ) order by n)
    into v_items
    from jsonb_array_elements(p_items) with ordinality as t(e, n)
   where n <= 50 and jsonb_typeof(e) = 'object' and coalesce(e->>'slug', '') <> '';
  if v_items is null then
    delete from public.saved_carts where user_id = v_user and store_id = p_store;
    return;
  end if;
  insert into public.saved_carts (user_id, store_id, items, updated_at)
  values (v_user, p_store, v_items, now())
  on conflict (user_id, store_id) do update
    set updated_at = case when public.saved_carts.items = excluded.items
                          then public.saved_carts.updated_at else now() end,
        items = excluded.items;
end $$;
revoke all on function public.save_my_cart(uuid, jsonb) from public, anon;
grant execute on function public.save_my_cart(uuid, jsonb) to authenticated, service_role;

-- Pagou: o carrinho daquela loja já virou pedido.
create function public.clear_saved_cart_on_paid() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.user_id is not null then
    delete from public.saved_carts where user_id = new.user_id and store_id = new.store_id;
  end if;
  return new;
end $$;
revoke all on function public.clear_saved_cart_on_paid() from public, anon, authenticated;
create trigger orders_clear_saved_cart after update of status on public.orders
  for each row execute function public.clear_saved_cart_on_paid();

create function public.admin_abandoned_carts()
    returns table(user_id uuid, name text, email text, phone text, items jsonb, updated_at timestamptz)
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  return query
    select c.user_id, f.name, f.email, f.phone, c.items, c.updated_at
      from public.saved_carts c, lateral public.site_customer_fields(c.user_id) f
     where c.store_id = v_store
       and c.updated_at <= now() - interval '1 hour'
       and c.updated_at >= now() - interval '30 days'
       -- Quem foi ao pagamento depois aparece em "Checkout não concluído" (ou já é pedido).
       and not exists (select 1 from public.orders o
                        where o.store_id = v_store and o.user_id = c.user_id
                          and o.created_at >= c.updated_at)
     order by c.updated_at desc
     limit 200;
end $$;
revoke all on function public.admin_abandoned_carts() from public, anon;
grant execute on function public.admin_abandoned_carts() to authenticated, service_role;

commit;
