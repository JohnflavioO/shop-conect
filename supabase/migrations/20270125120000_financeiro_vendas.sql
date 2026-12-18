-- Financeiro (etapa 2): clientes e venda manual (balcão), dentro da liberação 'finance'.
-- - finance_customers: cadastro do cliente da loja (nome obrigatório; CPF/CNPJ único na loja).
-- - manual_sales: orçamento (não mexe no estoque) → venda concluída (baixa o estoque) → cancelada
--   (venda concluída devolve o estoque). Número sequencial por loja.
-- - manual_sale_items: preço da loja (com promoção ativa) e custo guardados no momento.
-- - O estoque é o mesmo do site. Sem estoque suficiente, a venda não conclui (nada é gravado).
-- - Escrita das vendas só pelas funções; leitura só para quem gerencia o Financeiro da loja.
begin;

create table public.finance_customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 120),
  document text check (document is null or document ~ '^([0-9]{11}|[0-9]{14})$'),
  phone text check (phone is null or phone ~ '^[0-9]{10,13}$'),
  email text check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  address text check (address is null or length(address) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index finance_customers_document_uq on public.finance_customers (store_id, document)
  where document is not null;
create index finance_customers_store_idx on public.finance_customers (store_id, lower(name));
comment on table public.finance_customers is 'Clientes da venda manual (Financeiro). Só o lojista da loja vê.';
alter table public.finance_customers enable row level security;
create policy "finance admins manage customers" on public.finance_customers to authenticated
  using (public.can_manage_finance(store_id)) with check (public.can_manage_finance(store_id));
revoke all on table public.finance_customers from public, anon, authenticated;
grant select, insert, update, delete on table public.finance_customers to authenticated;
grant all on table public.finance_customers to service_role;

create table public.manual_sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  number integer not null,
  status text not null check (status in ('quote', 'completed', 'cancelled')),
  customer_id uuid references public.finance_customers(id) on delete set null,
  customer_name text not null,
  customer_document text,
  customer_phone text,
  customer_email text,
  customer_address text,
  payment_method text check (payment_method in ('dinheiro', 'pix', 'debito', 'credito', 'outro')),
  installments integer not null default 1 check (installments between 1 and 12),
  subtotal numeric(12,2) not null,
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) not null check (total >= 0),
  notes text check (notes is null or length(notes) <= 500),
  was_completed boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  unique (store_id, number),
  constraint manual_sales_completed_has_payment check (status <> 'completed' or payment_method is not null)
);
create index manual_sales_store_created_idx on public.manual_sales (store_id, created_at desc);
alter table public.manual_sales enable row level security;
create policy "finance admins read sales" on public.manual_sales for select to authenticated
  using (public.can_manage_finance(store_id));
revoke all on table public.manual_sales from public, anon, authenticated;
grant select on table public.manual_sales to authenticated;
grant all on table public.manual_sales to service_role;

create table public.manual_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.manual_sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  sku text,
  color text,
  qty integer not null check (qty between 1 and 9999),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost numeric(12,2),
  line_total numeric(12,2) not null
);
create index manual_sale_items_sale_idx on public.manual_sale_items (sale_id);
alter table public.manual_sale_items enable row level security;
create policy "finance admins read sale items" on public.manual_sale_items for select to authenticated
  using (exists (select 1 from public.manual_sales s
                  where s.id = sale_id and public.can_manage_finance(s.store_id)));
revoke all on table public.manual_sale_items from public, anon, authenticated;
grant select on table public.manual_sale_items to authenticated;
grant all on table public.manual_sale_items to service_role;

-- Baixa ou devolução do estoque de uma venda (soma as cores do mesmo produto).
-- p_sign = -1 baixa (falha se faltar), +1 devolve.
create function public.manual_sale_move_stock(p_sale uuid, p_sign integer) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare r record;
begin
  for r in
    select i.product_id, sum(i.qty)::integer as qty, min(i.name) as name
      from public.manual_sale_items i
     where i.sale_id = p_sale and i.product_id is not null
     group by i.product_id order by i.product_id
  loop
    if p_sign < 0 then
      update public.products set stock_quantity = stock_quantity - r.qty
       where id = r.product_id and stock_quantity >= r.qty;
      if not found then
        raise exception 'Estoque insuficiente para "%".', r.name using errcode = 'P0001';
      end if;
    else
      update public.products set stock_quantity = coalesce(stock_quantity, 0) + r.qty
       where id = r.product_id;
    end if;
  end loop;
end $$;
revoke all on function public.manual_sale_move_stock(uuid, integer) from public, anon, authenticated;

-- Salva orçamento (p_complete = false) ou conclui a venda (p_complete = true).
-- p_id nulo cria; p_id de um orçamento da loja o substitui. p_items: [{product_id, qty, color}].
create function public.admin_save_manual_sale(
  p_id uuid, p_customer uuid, p_items jsonb, p_discount numeric, p_payment text,
  p_installments integer, p_notes text, p_complete boolean
) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid := public.acting_store_id();
  v_id uuid := p_id;
  v_customer public.finance_customers;
  v_subtotal numeric(12,2);
  v_discount numeric(12,2) := round(coalesce(p_discount, 0), 2);
  v_payment text := nullif(btrim(coalesce(p_payment, '')), '');
  v_installments integer := coalesce(p_installments, 1);
  v_color text;
  r record;
begin
  if auth.uid() is null or v_store is null or not public.can_manage_finance(v_store) then
    raise exception 'O Financeiro não está liberado para esta loja.' using errcode = '42501';
  end if;
  select * into v_customer from public.finance_customers where id = p_customer and store_id = v_store;
  if v_customer.id is null then
    raise exception 'Escolha o cliente da venda.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'Adicione de 1 a 200 itens.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
     where jsonb_typeof(e->'qty') <> 'number' or (e->>'qty')::numeric <> trunc((e->>'qty')::numeric)
        or (e->>'qty')::integer not between 1 and 9999
  ) then
    raise exception 'Quantidade inválida.' using errcode = '22023';
  end if;
  if v_payment is not null and v_payment not in ('dinheiro', 'pix', 'debito', 'credito', 'outro') then
    raise exception 'Forma de pagamento inválida.' using errcode = '22023';
  end if;
  if p_complete and v_payment is null then
    raise exception 'Escolha a forma de pagamento para concluir a venda.' using errcode = '22023';
  end if;
  if v_payment is distinct from 'credito' then v_installments := 1; end if;
  if v_installments not between 1 and 12 then
    raise exception 'Parcelas: de 1 a 12.' using errcode = '22023';
  end if;
  if p_notes is not null and length(p_notes) > 500 then
    raise exception 'Observação com até 500 caracteres.' using errcode = '22023';
  end if;

  if v_id is null then
    perform pg_advisory_xact_lock(hashtext('manual_sales:' || v_store::text));
    insert into public.manual_sales (store_id, number, status, customer_name, subtotal, total, created_by)
    values (v_store,
            coalesce((select max(number) from public.manual_sales where store_id = v_store), 0) + 1,
            'quote', v_customer.name, 0, 0, auth.uid())
    returning id into v_id;
  else
    perform 1 from public.manual_sales where id = v_id and store_id = v_store and status = 'quote' for update;
    if not found then
      raise exception 'Só dá para alterar um orçamento em aberto.' using errcode = 'P0002';
    end if;
    delete from public.manual_sale_items where sale_id = v_id;
  end if;

  for r in
    select p.id, p.name, p.sku, p.colors_enabled, p.color_options, (e->>'qty')::integer as qty,
           nullif(btrim(e->>'color'), '') as color,
           public.promotion_price(p.id, pr.customer_price) as price,
           (select c.cost from public.product_costs c where c.product_id = p.id) as cost
      from jsonb_array_elements(p_items) e
      left join public.products p on p.id = (e->>'product_id')::uuid and p.store_id = v_store
      left join public.product_prices pr on pr.product_id = p.id
  loop
    if r.id is null or r.price is null then
      raise exception 'Produto não encontrado ou sem preço.' using errcode = 'P0002';
    end if;
    v_color := null;
    if r.colors_enabled then
      select c->>'name' into v_color from jsonb_array_elements(r.color_options) c where c->>'name' = r.color;
      if v_color is null then
        raise exception 'Escolha a cor de "%".', r.name using errcode = '22023';
      end if;
    end if;
    insert into public.manual_sale_items (sale_id, product_id, name, sku, color, qty, unit_price, unit_cost, line_total)
    values (v_id, r.id, r.name, r.sku, v_color, r.qty, r.price, r.cost, round(r.price * r.qty, 2));
  end loop;

  select sum(line_total) into v_subtotal from public.manual_sale_items where sale_id = v_id;
  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'Desconto inválido: de R$ 0 até o valor dos itens.' using errcode = '22023';
  end if;

  update public.manual_sales set
    customer_id = v_customer.id, customer_name = v_customer.name, customer_document = v_customer.document,
    customer_phone = v_customer.phone, customer_email = v_customer.email, customer_address = v_customer.address,
    payment_method = v_payment, installments = v_installments, subtotal = v_subtotal, discount = v_discount,
    total = v_subtotal - v_discount, notes = nullif(btrim(coalesce(p_notes, '')), ''), updated_at = now()
  where id = v_id;

  if p_complete then
    perform public.manual_sale_move_stock(v_id, -1);
    update public.manual_sales set status = 'completed', was_completed = true, completed_at = now()
     where id = v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.admin_save_manual_sale(uuid, uuid, jsonb, numeric, text, integer, text, boolean) from public, anon;
grant execute on function public.admin_save_manual_sale(uuid, uuid, jsonb, numeric, text, integer, text, boolean) to authenticated, service_role;

-- Cancela orçamento ou venda; a venda concluída devolve os itens ao estoque.
create function public.admin_cancel_manual_sale(p_id uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id(); v_status text;
begin
  if auth.uid() is null or v_store is null or not public.can_manage_finance(v_store) then
    raise exception 'O Financeiro não está liberado para esta loja.' using errcode = '42501';
  end if;
  select status into v_status from public.manual_sales where id = p_id and store_id = v_store for update;
  if v_status is null then raise exception 'Venda não encontrada.' using errcode = 'P0002'; end if;
  if v_status = 'cancelled' then return; end if;
  if v_status = 'completed' then perform public.manual_sale_move_stock(p_id, 1); end if;
  update public.manual_sales set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = p_id;
end $$;
revoke all on function public.admin_cancel_manual_sale(uuid) from public, anon;
grant execute on function public.admin_cancel_manual_sale(uuid) to authenticated, service_role;

commit;
