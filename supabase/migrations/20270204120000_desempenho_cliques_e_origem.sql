-- Desempenho da loja, etapa 2: cliques em banner e WhatsApp, categorias, buscas, e mais detalhe
-- da origem (campanha do link, site anterior, cidade aproximada). Continua anônimo: sem nome,
-- e-mail, IP ou id de usuário.
begin;

alter table public.store_events
  add column banner_id uuid references public.homepage_hero_slides(id) on delete cascade,
  add column label text check (length(label) between 1 and 60),
  add column found boolean,
  add column campaign text check (length(campaign) between 1 and 60),
  add column referrer text check (length(referrer) between 1 and 80),
  add column city text check (length(city) between 1 and 80),
  add column region text check (region ~ '^[A-Z]{2}$' or region = 'Exterior');
comment on column public.store_events.label is 'Categoria aberta ou texto buscado.';
comment on column public.store_events.found is 'Na busca: se algum produto apareceu.';
comment on column public.store_events.city is 'Cidade aproximada da conexão; o IP não é guardado.';

alter table public.store_events drop constraint store_events_type_check;
alter table public.store_events add constraint store_events_type_check check (type in
  ('visit', 'product_view', 'add_to_cart', 'checkout', 'payment', 'banner', 'category', 'search', 'whatsapp'));
alter table public.store_events
  add constraint store_events_banner check ((type = 'banner') = (banner_id is not null)),
  add constraint store_events_label check ((type in ('category', 'search')) = (label is not null)),
  add constraint store_events_found check ((type = 'search') = (found is not null)),
  add constraint store_events_origin check
    (type = 'visit' or (campaign is null and referrer is null and city is null and region is null));

drop index public.store_events_once;
create unique index store_events_once on public.store_events
  (store_id, session_id, type,
   coalesce(product_id, banner_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(label, ''));
create index store_events_banner_idx on public.store_events (banner_id) where banner_id is not null;

-- Os parâmetros novos são opcionais: a versão da loja já aberta no navegador continua contando.
drop function public.record_store_event(uuid, uuid, text, uuid, text, text);
create function public.record_store_event(
  p_store uuid, p_session uuid, p_type text, p_product uuid default null,
  p_source text default null, p_device text default null,
  p_banner uuid default null, p_label text default null, p_found boolean default null,
  p_campaign text default null, p_referrer text default null,
  p_city text default null, p_region text default null
) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_label text := nullif(btrim(left(regexp_replace(btrim(coalesce(p_label, '')), '\s+', ' ', 'g'), 60)), '');
  v_visit boolean := p_type = 'visit';
begin
  if p_store is null or p_session is null
     or p_type is null or p_type not in ('visit', 'product_view', 'add_to_cart', 'checkout', 'payment',
                                         'banner', 'category', 'search', 'whatsapp')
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
  elsif p_type = 'banner' then
    if not exists (select 1 from public.homepage_hero_slides h
                    where h.id = p_banner and h.store_id = p_store) then
      return;
    end if;
  elsif p_type = 'category' then
    if v_label is null or not exists (select 1 from public.products p
         where p.store_id = p_store and p.status = 'published' and left(btrim(p.category), 60) = v_label) then
      return;
    end if;
  elsif p_type = 'search' then
    v_label := lower(v_label);
    -- Busca com cara de dado pessoal (e-mail, telefone, CPF) não é guardada.
    if v_label is null or length(v_label) < 2 or v_label like '%@%'
       or length(regexp_replace(v_label, '\D', '', 'g')) >= 8 then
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
  insert into public.store_events (store_id, session_id, type, product_id, source, device,
                                   banner_id, label, found, campaign, referrer, city, region)
  values (
    p_store, p_session, p_type,
    case when p_type in ('product_view', 'add_to_cart') then p_product end,
    case when v_visit then
      case when p_source in ('instagram', 'facebook', 'whatsapp', 'google', 'tiktok', 'direto')
           then p_source else 'outro' end end,
    case when v_visit then
      case when p_device = 'celular' then 'celular' else 'computador' end end,
    case when p_type = 'banner' then p_banner end,
    case when p_type in ('category', 'search') then v_label end,
    case when p_type = 'search' then coalesce(p_found, false) end,
    case when v_visit then nullif(btrim(left(lower(btrim(p_campaign)), 60)), '') end,
    case when v_visit then nullif(btrim(left(lower(btrim(p_referrer)), 80)), '') end,
    case when v_visit then nullif(btrim(left(btrim(p_city), 80)), '') end,
    case when v_visit and (p_region ~ '^[A-Z]{2}$' or p_region = 'Exterior') then p_region end
  )
  on conflict do nothing;
end $$;
revoke all on function public.record_store_event(uuid, uuid, text, uuid, text, text, uuid, text, boolean, text, text, text, text)
  from public;
grant execute on function public.record_store_event(uuid, uuid, text, uuid, text, text, uuid, text, boolean, text, text, text, text)
  to anon, authenticated, service_role;

-- Cliques, buscas, origem detalhada e visitas recentes da loja do lojista.
create function public.admin_store_insights(p_days integer) returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid := public.my_admin_store_id();
  v_from timestamptz;
begin
  if auth.uid() is null or v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Sem permissão para esta loja.' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'Período inválido.' using errcode = '22023';
  end if;
  v_from := (date_trunc('day', now() at time zone 'America/Sao_Paulo')
             - make_interval(days => p_days - 1)) at time zone 'America/Sao_Paulo';
  return (
    with ev as materialized (
      select * from public.store_events e where e.store_id = v_store and e.created_at >= v_from
    ), visits as (
      select v.*, exists (select 1 from ev c where c.session_id = v.session_id and c.type = 'add_to_cart') as cart
        from ev v where v.type = 'visit'
    )
    select jsonb_build_object(
      'whatsapp', (select count(*) from ev where type = 'whatsapp'),
      'origins', coalesce((select jsonb_agg(to_jsonb(x) order by x.visits desc, x.name) from (
        select case when source = 'outro' then coalesce(referrer, 'outro') else source end as name,
               count(*) as visits, count(*) filter (where cart) as carts
          from visits group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb),
      'campaigns', coalesce((select jsonb_agg(to_jsonb(x) order by x.visits desc, x.name) from (
        select campaign as name, source, count(*) as visits, count(*) filter (where cart) as carts
          from visits where campaign is not null group by 1, 2 order by 3 desc, 1 limit 10) x), '[]'::jsonb),
      'places', coalesce((select jsonb_agg(to_jsonb(x) order by x.visits desc, x.name) from (
        select concat_ws(', ', city, region) as name, count(*) as visits, count(*) filter (where cart) as carts
          from visits where region is not null group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb),
      'banners', coalesce((select jsonb_agg(to_jsonb(x) order by x.clicks desc, x.name) from (
        select h.title as name, count(*) as clicks
          from ev join public.homepage_hero_slides h on h.id = ev.banner_id
         group by h.id, h.title order by 2 desc, 1 limit 10) x), '[]'::jsonb),
      'categories', coalesce((select jsonb_agg(to_jsonb(x) order by x.clicks desc, x.name) from (
        select label as name, count(*) as clicks
          from ev where type = 'category' group by 1 order by 2 desc, 1 limit 10) x), '[]'::jsonb),
      'searches', coalesce((select jsonb_agg(to_jsonb(x) order by x.clicks desc, x.name) from (
        select label as name, count(*) as clicks, bool_or(ev.found) as found
          from ev where type = 'search' group by 1 order by 2 desc, 1 limit 15) x), '[]'::jsonb),
      'recent', coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
        select v.created_at as at, v.source, v.referrer, v.campaign, v.device,
               nullif(concat_ws(', ', v.city, v.region), '') as place,
               coalesce((select jsonb_agg(p.name order by e.created_at)
                  from ev e join public.products p on p.id = e.product_id
                 where e.session_id = v.session_id and e.type = 'product_view'), '[]'::jsonb) as products,
               coalesce((select jsonb_agg(e.label order by e.created_at)
                  from ev e where e.session_id = v.session_id and e.type = 'search'), '[]'::jsonb) as searches,
               coalesce((select jsonb_agg(distinct e.type) from ev e
                 where e.session_id = v.session_id
                   and e.type in ('add_to_cart', 'checkout', 'payment', 'whatsapp')), '[]'::jsonb) as steps
          from visits v order by v.created_at desc limit 20) x), '[]'::jsonb)));
end $$;
revoke all on function public.admin_store_insights(integer) from public, anon;
grant execute on function public.admin_store_insights(integer) to authenticated, service_role;

commit;
