-- Financeiro (etapa 1): preço de custo dos produtos, margem e importação por planilha.
-- Não vem em nenhum plano: o Super admin libera por loja (store_feature_grants, 'finance').
-- O custo fica numa tabela própria, que só o lojista da loja (com o Financeiro liberado) lê;
-- visitante, cliente e outras lojas nunca veem. Sem a liberação, os dados ficam guardados.
begin;

alter table public.store_feature_grants drop constraint store_feature_grants_feature_check;
alter table public.store_feature_grants add constraint store_feature_grants_feature_check
  check (feature in ('comparison', 'loyalty', 'templates', 'support_human_chat', 'finance'));

create function public.can_manage_finance(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select public.is_store_admin(p_store) and public.store_feature_granted(p_store, 'finance') $$;
revoke all on function public.can_manage_finance(uuid) from public;
grant execute on function public.can_manage_finance(uuid) to authenticated, service_role;

create table public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost numeric(12,2) not null constraint product_costs_cost check (cost >= 0 and cost <= 1000000),
  updated_at timestamptz not null default now()
);
comment on table public.product_costs is 'Preço de custo do produto (Financeiro). Só o lojista da loja lê.';
alter table public.product_costs enable row level security;
create policy "finance admins manage costs" on public.product_costs to authenticated
  using (public.can_manage_finance(public.product_store_id(product_id)))
  with check (public.can_manage_finance(public.product_store_id(product_id)));
revoke all on table public.product_costs from public, anon, authenticated;
grant select, insert, update, delete on table public.product_costs to authenticated;
grant all on table public.product_costs to service_role;

-- Planilha: linhas {line, sku, cost, price}. SKU da loja obrigatório; custo vazio não mexe;
-- preço só muda com p_update_price. Tudo ou nada: um erro desfaz a importação inteira.
create function public.admin_import_costs(p_rows jsonb, p_update_price boolean default false)
    returns integer
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid := public.acting_store_id();
  v_product uuid;
  v_count integer := 0;
  v_cost numeric;
  v_price numeric;
  r jsonb;
begin
  if auth.uid() is null or v_store is null or not public.can_manage_finance(v_store) then
    raise exception 'O Financeiro não está liberado para esta loja.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
    raise exception 'A planilha precisa ter de 1 a 5000 linhas.' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select id into v_product from public.products
     where store_id = v_store and upper(btrim(sku)) = upper(btrim(r->>'sku'));
    if v_product is null then
      raise exception 'Linha %: SKU "%" não encontrado na loja.', r->>'line', r->>'sku' using errcode = 'P0002';
    end if;
    v_cost := nullif(r->>'cost', '')::numeric;
    v_price := nullif(r->>'price', '')::numeric;
    if v_cost is not null then
      if v_cost < 0 or v_cost > 1000000 then
        raise exception 'Linha %: custo inválido.', r->>'line' using errcode = '22023';
      end if;
      insert into public.product_costs (product_id, cost, updated_at) values (v_product, round(v_cost, 2), now())
      on conflict (product_id) do update set cost = excluded.cost, updated_at = now();
    end if;
    if p_update_price and v_price is not null then
      if v_price <= 0 then
        raise exception 'Linha %: preço de venda inválido.', r->>'line' using errcode = '22023';
      end if;
      update public.product_prices set customer_price = round(v_price, 2), updated_at = now()
       where product_id = v_product;
    end if;
    v_count := v_count + 1;
    v_product := null;
  end loop;
  return v_count;
end $$;
revoke all on function public.admin_import_costs(jsonb, boolean) from public, anon;
grant execute on function public.admin_import_costs(jsonb, boolean) to authenticated, service_role;

commit;
