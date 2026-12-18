-- Clientes do site no Financeiro e na lista de contas da loja.
-- - O cadastro do site passa a guardar a loja (raw_user_meta_data.signup_store_id).
-- - Cadastros antigos de cliente, sem loja, contam como da loja padrão (Bewê), a única loja
--   com vitrine antes desta mudança.
-- - store_accounts: além de equipe, pedidos e pontos, inclui quem se cadastrou na loja.
-- - admin_finance_site_customers: clientes do site com os dados do cadastro (só com o
--   Financeiro liberado). admin_finance_link_site_customer: copia o cliente do site para o
--   cadastro do Financeiro (uma vez por loja) para usar na venda.
begin;

create or replace function public.store_accounts(p_store uuid)
    returns table(user_id uuid, email text, full_name text, created_at timestamptz,
      last_sign_in_at timestamptz, email_confirmed_at timestamptz, banned_until timestamptz,
      team_role text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  with ids as (
    select m.user_id from public.store_members m where m.store_id = p_store
    union
    select o.user_id from public.orders o where o.store_id = p_store and o.user_id is not null
    union
    select l.user_id from public.loyalty_points_ledger l where l.store_id = p_store
    union
    select u.id from auth.users u
     where u.raw_user_meta_data->>'signup_store_id' = p_store::text
        or (p_store = public.default_store_id()
            and u.raw_user_meta_data->>'registration_type' = 'cliente'
            and coalesce(u.raw_user_meta_data->>'signup_store_id', '') = '')
  )
  select u.id, u.email::text,
         nullif(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), '')::text,
         u.created_at, u.last_sign_in_at, u.email_confirmed_at, u.banned_until,
         (select m.role from public.store_members m where m.store_id = p_store and m.user_id = u.id)
    from ids join auth.users u on u.id = ids.user_id
   order by u.created_at desc
$$;

alter table public.finance_customers add column user_id uuid references auth.users(id) on delete set null;
create unique index finance_customers_user_uq on public.finance_customers (store_id, user_id)
  where user_id is not null;

-- Dados do cadastro do site já no formato do Financeiro (inválidos viram nulo).
create function public.site_customer_fields(p_user uuid)
    returns table(name text, email text, document text, phone text, address text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select left(coalesce(nullif(btrim(m->>'full_name'), ''), nullif(btrim(m->>'name'), ''),
                       split_part(u.email::text, '@', 1)), 120),
         lower(u.email::text),
         (select d from (select regexp_replace(coalesce(nullif(m->>'cpf', ''), m->>'cnpj', ''), '\D', '', 'g') d) x
           where d ~ '^([0-9]{11}|[0-9]{14})$'),
         (select d from (select regexp_replace(coalesce(m->>'phone', ''), '\D', '', 'g') d) x
           where d ~ '^[0-9]{10,13}$'),
         nullif(left(concat_ws(', ',
           nullif(btrim(concat_ws(' ', nullif(m->>'shipping_street', ''), nullif(m->>'shipping_number', ''))), ''),
           nullif(m->>'shipping_complement', ''), nullif(m->>'shipping_district', ''),
           nullif(concat_ws('/', nullif(m->>'shipping_city', ''), nullif(m->>'shipping_state', '')), ''),
           nullif(m->>'shipping_cep', '')), 300), '')
    from auth.users u, lateral (select coalesce(u.raw_user_meta_data, '{}'::jsonb) as m) x
   where u.id = p_user
$$;
revoke all on function public.site_customer_fields(uuid) from public, anon, authenticated;

create function public.admin_finance_site_customers()
    returns table(user_id uuid, name text, email text, document text, phone text, address text,
                  created_at timestamptz)
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.can_manage_finance(v_store) then
    raise exception 'O Financeiro não está liberado para esta loja.' using errcode = '42501';
  end if;
  return query
    select a.user_id, f.name, f.email, f.document, f.phone, f.address, a.created_at
      from public.store_accounts(v_store) a, lateral public.site_customer_fields(a.user_id) f
     where a.team_role is null
     order by f.name;
end $$;
revoke all on function public.admin_finance_site_customers() from public, anon;
grant execute on function public.admin_finance_site_customers() to authenticated, service_role;

create function public.admin_finance_link_site_customer(p_user uuid) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id(); v_id uuid; f record;
begin
  if auth.uid() is null or v_store is null or not public.can_manage_finance(v_store) then
    raise exception 'O Financeiro não está liberado para esta loja.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.store_accounts(v_store) a
                  where a.user_id = p_user and a.team_role is null) then
    raise exception 'Cliente não encontrado nesta loja.' using errcode = 'P0002';
  end if;
  select id into v_id from public.finance_customers where store_id = v_store and user_id = p_user;
  if v_id is not null then return v_id; end if;
  select * into f from public.site_customer_fields(p_user);
  -- Mesmo CPF/CNPJ já cadastrado no balcão: liga a esse cadastro em vez de duplicar.
  if f.document is not null then
    update public.finance_customers set user_id = p_user, updated_at = now()
     where store_id = v_store and document = f.document and user_id is null
     returning id into v_id;
    if v_id is not null then return v_id; end if;
  end if;
  insert into public.finance_customers (store_id, user_id, name, document, phone, email, address)
  values (v_store, p_user, case when length(btrim(f.name)) >= 2 then f.name else 'Cliente do site' end,
          f.document, f.phone, f.email, f.address)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.admin_finance_link_site_customer(uuid) from public, anon;
grant execute on function public.admin_finance_link_site_customer(uuid) to authenticated, service_role;

commit;
