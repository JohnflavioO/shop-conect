-- E-mail automático de carrinho abandonado.
-- - stores.abandoned_cart_email: cada loja liga ou desliga (começa desligado).
-- - saved_carts.emailed_at: um e-mail por carrinho; se o cliente muda os itens, vale de novo.
-- - marketing_email_optouts: quem pediu para não receber mais (por loja).
-- - abandoned_cart_email_batch / mark_abandoned_cart_emailed / unsubscribe_marketing_email: só o
--   servidor (chave de serviço) chama, a partir da tarefa agendada e do link de descadastro.
begin;

alter table public.stores add column abandoned_cart_email boolean not null default false;
comment on column public.stores.abandoned_cart_email is 'Envia e-mail 3 horas depois para quem deixou itens no carrinho.';

alter table public.saved_carts add column emailed_at timestamptz;

create table public.marketing_email_optouts (
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, store_id)
);
comment on table public.marketing_email_optouts is 'Clientes que pediram para não receber e-mails de lembrete da loja.';
alter table public.marketing_email_optouts enable row level security;
alter table public.marketing_email_optouts force row level security;
revoke all on public.marketing_email_optouts from public, anon, authenticated;

-- Mesma gravação de antes; agora itens novos liberam um novo e-mail.
create or replace function public.save_my_cart(p_store uuid, p_items jsonb) returns void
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
        emailed_at = case when public.saved_carts.items = excluded.items
                          then public.saved_carts.emailed_at end,
        items = excluded.items;
end $$;

-- Painel: ler e mudar a opção da loja.
create function public.admin_abandoned_cart_email() returns boolean
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  return (select s.abandoned_cart_email from public.stores s where s.id = v_store);
end $$;
revoke all on function public.admin_abandoned_cart_email() from public, anon;
grant execute on function public.admin_abandoned_cart_email() to authenticated, service_role;

create function public.admin_set_abandoned_cart_email(p_on boolean) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  update public.stores set abandoned_cart_email = coalesce(p_on, false), updated_at = now()
   where id = v_store;
end $$;
revoke all on function public.admin_set_abandoned_cart_email(boolean) from public, anon;
grant execute on function public.admin_set_abandoned_cart_email(boolean) to authenticated, service_role;

-- Tarefa agendada: carrinhos parados há 3 horas (até 7 dias), loja com a opção ligada, cliente
-- com e-mail que não pediu para sair e não pagou nem está pagando depois de montar o carrinho.
create function public.abandoned_cart_email_batch(p_limit int default 100)
    returns table(user_id uuid, store_id uuid, email text, name text, items jsonb,
                  updated_at timestamptz, store_name text, store_slug text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select c.user_id, c.store_id, u.email::text,
         nullif(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), '')::text,
         c.items, c.updated_at, s.name, s.slug
    from public.saved_carts c
    join public.stores s on s.id = c.store_id and s.status = 'active' and s.abandoned_cart_email
    join auth.users u on u.id = c.user_id
   where c.emailed_at is null
     and c.updated_at <= now() - interval '3 hours'
     and c.updated_at >= now() - interval '7 days'
     and coalesce(u.email, '') like '%@%'
     and (u.banned_until is null or u.banned_until < now())
     and not exists (select 1 from public.marketing_email_optouts x
                      where x.user_id = c.user_id and x.store_id = c.store_id)
     and not exists (select 1 from public.orders o
                      where o.store_id = c.store_id and o.user_id = c.user_id
                        and o.created_at >= c.updated_at
                        and o.status in ('paid', 'pending_payment', 'refund_required', 'refunded'))
   order by c.updated_at
   limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;
revoke all on function public.abandoned_cart_email_batch(int) from public, anon, authenticated;
grant execute on function public.abandoned_cart_email_batch(int) to service_role;

-- Marca o envio só se o carrinho não mudou desde a leitura.
create function public.mark_abandoned_cart_emailed(p_user uuid, p_store uuid, p_updated_at timestamptz)
    returns void
    language sql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  update public.saved_carts set emailed_at = now()
   where user_id = p_user and store_id = p_store and updated_at = p_updated_at
$$;
revoke all on function public.mark_abandoned_cart_emailed(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.mark_abandoned_cart_emailed(uuid, uuid, timestamptz) to service_role;

create function public.unsubscribe_marketing_email(p_user uuid, p_store uuid) returns void
    language sql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  insert into public.marketing_email_optouts (user_id, store_id)
  select p_user, p_store
   where exists (select 1 from auth.users u where u.id = p_user)
     and exists (select 1 from public.stores s where s.id = p_store)
  on conflict do nothing
$$;
revoke all on function public.unsubscribe_marketing_email(uuid, uuid) from public, anon, authenticated;
grant execute on function public.unsubscribe_marketing_email(uuid, uuid) to service_role;

commit;
