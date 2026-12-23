-- Desempenho em duas partes: o básico (visitas, funil, origem, aparelho e produtos mais vistos) em
-- todos os planos; o completo (campanhas, cidades, cliques, buscas e últimas visitas) no Venda+.
-- - plans.allow_full_performance: o plano inclui (Venda+ marcado).
-- - store_feature_grants 'full_performance': o Super admin libera ou revoga por loja na Central.
-- - admin_store_insights: sem o recurso, responde com o código SC001 e nenhum dado.
-- A medição continua em toda loja: quem muda para o Venda+ já encontra o histórico.
begin;

alter table public.store_feature_grants drop constraint store_feature_grants_feature_check;
alter table public.store_feature_grants add constraint store_feature_grants_feature_check
  check (feature in ('comparison', 'loyalty', 'templates', 'support_human_chat', 'finance', 'cart_email', 'full_performance'));

alter table public.plans add column allow_full_performance boolean not null default false;
comment on column public.plans.allow_full_performance is 'O plano inclui o Desempenho completo.';
update public.plans set allow_full_performance = true where lower(btrim(name)) = 'venda+';

create function public.store_has_full_performance(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select public.store_feature_granted(p_store, 'full_performance')
      or exists (select 1 from public.store_subscriptions s join public.plans p on p.id = s.plan_id
                  where s.store_id = p_store and p.allow_full_performance)
$$;
revoke all on function public.store_has_full_performance(uuid) from public, anon, authenticated;
grant execute on function public.store_has_full_performance(uuid) to service_role;

create or replace function public.admin_store_insights(p_days integer) returns jsonb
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
  if not public.store_has_full_performance(v_store) then
    raise exception 'O Desempenho completo faz parte do plano Venda+.' using errcode = 'SC001';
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

commit;
