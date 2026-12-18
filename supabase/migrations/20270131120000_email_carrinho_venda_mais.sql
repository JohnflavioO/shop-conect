-- E-mail automático de carrinho abandonado vira recurso do Venda+.
-- - plans.allow_cart_email: o plano inclui (Venda+ marcado).
-- - store_feature_grants 'cart_email': o Super admin libera ou revoga por loja na Central.
-- - store_has_cart_email: plano ou liberação. Sem isso, a loja não liga e nada é enviado.
-- A tela Carrinhos abandonados (WhatsApp em 1 clique) continua em todos os planos.
begin;

alter table public.store_feature_grants drop constraint store_feature_grants_feature_check;
alter table public.store_feature_grants add constraint store_feature_grants_feature_check
  check (feature in ('comparison', 'loyalty', 'templates', 'support_human_chat', 'finance', 'cart_email'));

alter table public.plans add column allow_cart_email boolean not null default false;
comment on column public.plans.allow_cart_email is 'O plano inclui o e-mail automático de carrinho abandonado.';
update public.plans set allow_cart_email = true where lower(btrim(name)) = 'venda+';

create function public.store_has_cart_email(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select public.store_feature_granted(p_store, 'cart_email')
      or exists (select 1 from public.store_subscriptions s join public.plans p on p.id = s.plan_id
                  where s.store_id = p_store and p.allow_cart_email)
$$;
revoke all on function public.store_has_cart_email(uuid) from public, anon;
grant execute on function public.store_has_cart_email(uuid) to authenticated, service_role;

-- Painel: o recurso está no plano (ou liberado)?
create function public.admin_cart_email_available() returns boolean
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  return public.store_has_cart_email(v_store);
end $$;
revoke all on function public.admin_cart_email_available() from public, anon;
grant execute on function public.admin_cart_email_available() to authenticated, service_role;

create or replace function public.admin_set_abandoned_cart_email(p_on boolean) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  if coalesce(p_on, false) and not public.store_has_cart_email(v_store) then
    raise exception 'O e-mail automático faz parte do plano Venda+.' using errcode = '42501';
  end if;
  update public.stores set abandoned_cart_email = coalesce(p_on, false), updated_at = now()
   where id = v_store;
end $$;

-- Mesma seleção de antes, agora só nas lojas com o recurso (plano ou liberação).
create or replace function public.abandoned_cart_email_batch(p_limit int default 100)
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
     and public.store_has_cart_email(c.store_id)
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

commit;
