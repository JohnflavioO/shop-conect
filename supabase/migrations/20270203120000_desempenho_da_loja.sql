-- Desempenho da loja: visitas, funil, produtos e origem, por loja, para o painel do lojista.
-- Medição anônima: sem nome, e-mail, IP ou id de usuário. session_id é um código aleatório que
-- existe só enquanto a aba está aberta. Compra paga vem dos pedidos, nunca do navegador.
begin;

create table public.store_events (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  session_id uuid not null,
  type text not null check (type in ('visit', 'product_view', 'add_to_cart', 'checkout', 'payment')),
  product_id uuid references public.products(id) on delete cascade,
  source text check (source in ('instagram', 'facebook', 'whatsapp', 'google', 'tiktok', 'direto', 'outro')),
  device text check (device in ('celular', 'computador')),
  created_at timestamptz not null default now(),
  check ((type in ('product_view', 'add_to_cart')) = (product_id is not null)),
  check ((type = 'visit') = (source is not null and device is not null))
);
comment on table public.store_events is 'Eventos anônimos da vitrine, por loja. Guardados por 180 dias.';
create index store_events_store_created_idx on public.store_events (store_id, created_at);
create index store_events_created_idx on public.store_events (created_at);
create index store_events_product_idx on public.store_events (product_id) where product_id is not null;
-- Cada visita conta uma vez por etapa e por produto: recarregar a página não infla os números.
create unique index store_events_once on public.store_events
  (store_id, session_id, type, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table public.store_events enable row level security;
alter table public.store_events force row level security;
revoke all on public.store_events from public, anon, authenticated;

create function public.record_store_event(
  p_store uuid, p_session uuid, p_type text, p_product uuid default null,
  p_source text default null, p_device text default null
) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if p_store is null or p_session is null
     or p_type is null or p_type not in ('visit', 'product_view', 'add_to_cart', 'checkout', 'payment')
     or not public.store_is_active(p_store) then
    return;
  end if;
  -- O lojista olhando a própria loja não conta.
  if auth.uid() is not null and public.is_store_admin(p_store) then return; end if;
  if p_type in ('product_view', 'add_to_cart') then
    if not exists (select 1 from public.products p
                    where p.id = p_product and p.store_id = p_store and p.status = 'published') then
      return;
    end if;
  end if;
  -- Contra abuso: limite por visita e por loja a cada minuto.
  if (select count(*) from (select 1 from public.store_events e
        where e.store_id = p_store and e.session_id = p_session limit 300) x) >= 300
     or (select count(*) from (select 1 from public.store_events e
        where e.store_id = p_store and e.created_at > now() - interval '1 minute' limit 2000) x) >= 2000 then
    return;
  end if;
  insert into public.store_events (store_id, session_id, type, product_id, source, device)
  values (
    p_store, p_session, p_type,
    case when p_type in ('product_view', 'add_to_cart') then p_product end,
    case when p_type = 'visit' then
      case when p_source in ('instagram', 'facebook', 'whatsapp', 'google', 'tiktok', 'direto')
           then p_source else 'outro' end end,
    case when p_type = 'visit' then
      case when p_device = 'celular' then 'celular' else 'computador' end end
  )
  on conflict do nothing;
end $$;
revoke all on function public.record_store_event(uuid, uuid, text, uuid, text, text) from public;
grant execute on function public.record_store_event(uuid, uuid, text, uuid, text, text)
  to anon, authenticated, service_role;

-- Totais de um intervalo. Uso interno do relatório.
create function public.store_performance_totals(p_store uuid, p_from timestamptz, p_to timestamptz)
    returns jsonb
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select jsonb_build_object(
    'visits', count(distinct e.session_id) filter (where e.type = 'visit'),
    'product_views', count(distinct e.session_id) filter (where e.type = 'product_view'),
    'carts', count(distinct e.session_id) filter (where e.type = 'add_to_cart'),
    'checkouts', count(distinct e.session_id) filter (where e.type = 'checkout'),
    'payments', count(distinct e.session_id) filter (where e.type = 'payment'),
    'paid', (select count(*) from public.orders o
              where o.store_id = p_store and o.status = 'paid'
                and o.created_at >= p_from and o.created_at < p_to))
    from public.store_events e
   where e.store_id = p_store and e.created_at >= p_from and e.created_at < p_to
$$;
revoke all on function public.store_performance_totals(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;

create function public.admin_store_performance(p_days integer) returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid := public.my_admin_store_id();
  v_from timestamptz;
  v_gap interval;
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;
  v_gap := make_interval(days => p_days);
  v_from := (date_trunc('day', now() at time zone 'America/Sao_Paulo')
             - make_interval(days => p_days - 1)) at time zone 'America/Sao_Paulo';
  return jsonb_build_object(
    'since', (select min(e.created_at) from public.store_events e where e.store_id = v_store),
    'previous_from', v_from - v_gap,
    'current', public.store_performance_totals(v_store, v_from, now()),
    -- Mesmo trecho do período anterior (hoje até agora x ontem até esta hora).
    'previous', public.store_performance_totals(v_store, v_from - v_gap, now() - v_gap),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.source, 'visits', x.n) order by x.n desc, x.source)
        from (select e.source, count(*) as n from public.store_events e
               where e.store_id = v_store and e.type = 'visit' and e.created_at >= v_from
               group by e.source) x), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('key', x.device, 'visits', x.n) order by x.n desc, x.device)
        from (select e.device, count(*) as n from public.store_events e
               where e.store_id = v_store and e.type = 'visit' and e.created_at >= v_from
               group by e.device) x), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'views', x.views,
                                          'carts', x.carts, 'sold', x.sold)
                       order by x.views desc, x.carts desc, x.name)
        from (
          select p.id, p.name, coalesce(ev.views, 0) as views, coalesce(ev.carts, 0) as carts,
                 coalesce(sales.sold, 0) as sold
            from public.products p
            left join (
              select e.product_id, count(*) filter (where e.type = 'product_view') as views,
                     count(*) filter (where e.type = 'add_to_cart') as carts
                from public.store_events e
               where e.store_id = v_store and e.product_id is not null and e.created_at >= v_from
               group by e.product_id) ev on ev.product_id = p.id
            left join (
              select i.product_id, sum(i.qty) as sold
                from public.order_items i join public.orders o on o.id = i.order_id
               where o.store_id = v_store and o.status = 'paid' and o.created_at >= v_from
               group by i.product_id) sales on sales.product_id = p.id
           where p.store_id = v_store and (ev.product_id is not null or sales.product_id is not null)
           order by views desc, carts desc, p.name
           limit 20) x), '[]'::jsonb));
end $$;
revoke all on function public.admin_store_performance(integer) from public, anon;
grant execute on function public.admin_store_performance(integer) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('limpar-eventos-da-loja', '30 6 * * *',
      $job$delete from public.store_events where created_at < now() - interval '180 days'$job$);
  end if;
end $$;

commit;
