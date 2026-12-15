-- Comissão de parceiro por plano, confirmada a cada pagamento.
-- - plans.partner_commission_pct: % que o parceiro ganha sobre cada pagamento do plano (tabela do
--   programa, igual para todos). partners.commission_pct vira "comissão especial" opcional
--   (null = segue a tabela por plano).
-- - partner_commissions: extrato. Cada mensalidade paga (aviso invoice.paid confirmado) de uma loja
--   indicada gera UMA comissão confirmada, com o plano, o valor e a % daquele dia. Mês sem pagamento
--   não gera comissão. Mudar a % depois não altera o que já foi confirmado.
begin;

alter table public.plans
  add column partner_commission_pct numeric(5, 2) not null default 0
    constraint plans_partner_commission check (partner_commission_pct between 0 and 100);
comment on column public.plans.partner_commission_pct is
  '% do parceiro de vendas sobre cada pagamento deste plano (mensal ou semestral).';

alter table public.partners alter column commission_pct drop not null,
                            alter column commission_pct drop default;
update public.partners set commission_pct = null;
comment on column public.partners.commission_pct is
  'Comissão especial deste parceiro (%). null = segue a tabela por plano.';

create table public.partner_commissions (
  id bigserial primary key,
  event_id text not null unique,
  partner_id uuid not null references public.partners(id) on delete cascade,
  store_id uuid references public.stores(id) on delete set null,
  store_name text not null,
  plan_name text,
  billing_cycle text not null default 'monthly',
  paid_cents bigint not null check (paid_cents >= 0),
  pct numeric(5, 2) not null check (pct between 0 and 100),
  commission_cents bigint not null check (commission_cents >= 0),
  paid_at timestamptz not null
);
create index partner_commissions_partner_idx on public.partner_commissions (partner_id, paid_at desc);

alter table public.partner_commissions enable row level security;
create policy "Super admin lê comissões" on public.partner_commissions for select
  to authenticated using (public.is_platform_admin());
create policy "Parceiro lê as próprias comissões" on public.partner_commissions for select
  to authenticated using (partner_id in (select id from public.partners where user_id = auth.uid() and active));
revoke all on table public.partner_commissions from anon, authenticated;
grant select on table public.partner_commissions to authenticated;
grant all on table public.partner_commissions to service_role;
grant usage on sequence public.partner_commissions_id_seq to service_role;

-- Gera a comissão de um pagamento confirmado. Nunca atrapalha a cobrança: qualquer falha aqui
-- é engolida (o pagamento da loja vale de qualquer jeito).
create function public.partner_commission_for_event(p_event text) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid; v_at timestamptz; v_amount bigint; v_partner uuid; v_pct numeric;
  v_store_name text; v_plan text; v_cycle text;
begin
  select p.store_id, p.recorded_at into v_store, v_at
    from public.billing_event_log p
   where p.event_id = p_event and p.stage = 'processed' and p.type = 'invoice.paid';
  if v_store is null then return; end if;
  select r.amount_cents into v_amount from public.billing_event_log r
   where r.event_id = p_event and r.stage = 'received';
  if v_amount is null then return; end if;
  select l.partner_id, coalesce(pa.commission_pct, pl.partner_commission_pct, 0),
         s.name, pl.name, coalesce(sub.billing_cycle, 'monthly')
    into v_partner, v_pct, v_store_name, v_plan, v_cycle
    from public.store_partner_links l
    join public.partners pa on pa.id = l.partner_id and pa.active
    join public.stores s on s.id = l.store_id
    left join public.store_subscriptions sub on sub.store_id = l.store_id
    left join public.plans pl on pl.id = sub.plan_id
   where l.store_id = v_store and l.linked_at <= v_at;
  if v_partner is null then return; end if;
  insert into public.partner_commissions (event_id, partner_id, store_id, store_name, plan_name,
                                          billing_cycle, paid_cents, pct, commission_cents, paid_at)
  values (p_event, v_partner, v_store, v_store_name, v_plan, v_cycle, v_amount, v_pct,
          round(v_amount * v_pct / 100), v_at)
  on conflict (event_id) do nothing;
end $$;
revoke all on function public.partner_commission_for_event(text) from public, anon, authenticated;

create function public.billing_event_partner_commission() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if new.stage = 'processed' and new.type = 'invoice.paid' and new.store_id is not null then
    begin
      perform public.partner_commission_for_event(new.event_id);
    exception when others then
      null;
    end;
  end if;
  return new;
end $$;
create trigger billing_event_partner_commission
  after insert on public.billing_event_log
  for each row execute function public.billing_event_partner_commission();

-- Pagamentos que já aconteceram desde o vínculo (com a % de hoje).
select public.partner_commission_for_event(p.event_id)
  from public.billing_event_log p
 where p.stage = 'processed' and p.type = 'invoice.paid' and p.store_id is not null;

drop function public.partner_payments(uuid);

-- Tabela do programa: planos ativos, preço e quanto o parceiro ganha em cada pagamento.
create function public.partner_plan_table(p_override numeric) returns jsonb
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'price_monthly', t.price_monthly,
      'semiannual_discount_pct', t.semiannual_discount_pct,
      'commission_pct', t.pct,
      'monthly_commission_cents', round(t.price_monthly * 100 * t.pct / 100),
      'semiannual_commission_cents', case when t.semiannual_discount_pct > 0 then
        round(t.price_monthly * 6 * (100 - t.semiannual_discount_pct) / 100 * 100 * t.pct / 100) end
    ) order by t.sort_order, t.price_monthly), '[]'::jsonb)
  from (select pl.*, coalesce(p_override, pl.partner_commission_pct) as pct
          from public.plans pl where pl.is_active and pl.price_monthly > 0) t
$$;
revoke all on function public.partner_plan_table(numeric) from public, anon, authenticated;

create or replace function public.my_partner_dashboard() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v public.partners; v_month text := public.br_month(now());
begin
  select * into v from public.partners where user_id = auth.uid() and active;
  if not found then return null; end if;
  return jsonb_build_object(
    'name', v.name,
    'code', v.code,
    'commission_pct', v.commission_pct,
    'plans', public.partner_plan_table(v.commission_pct),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
          'name', s.name,
          'slug', s.slug,
          'plan', pl.name,
          'billing_cycle', sub.billing_cycle,
          'store_status', s.status,
          'subscription_status', sub.status,
          'current_period_end', sub.current_period_end,
          'created_at', s.created_at,
          'linked_at', l.linked_at,
          'last_paid_at', c.last_paid_at,
          'paid_this_month', coalesce(c.last_month = v_month, false),
          'total_commission_cents', coalesce(c.total, 0)
        ) order by l.linked_at desc)
      from public.store_partner_links l
      join public.stores s on s.id = l.store_id
      left join public.store_subscriptions sub on sub.store_id = s.id
      left join public.plans pl on pl.id = sub.plan_id
      left join lateral (
        select max(pc.paid_at) as last_paid_at, public.br_month(max(pc.paid_at)) as last_month,
               sum(pc.commission_cents) as total
          from public.partner_commissions pc where pc.partner_id = v.id and pc.store_id = s.id
      ) c on true
      where l.partner_id = v.id), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
          'month', m.month, 'payments', m.n, 'paid_cents', m.paid, 'commission_cents', m.commission
        ) order by m.month desc)
      from (select public.br_month(paid_at) as month, count(*) as n, sum(paid_cents) as paid,
                   sum(commission_cents) as commission
              from public.partner_commissions where partner_id = v.id group by 1) m), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
          'store', x.store_name, 'plan', x.plan_name, 'billing_cycle', x.billing_cycle,
          'paid_at', x.paid_at, 'paid_cents', x.paid_cents, 'pct', x.pct,
          'commission_cents', x.commission_cents
        ) order by x.paid_at desc)
      from (select * from public.partner_commissions where partner_id = v.id
             order by paid_at desc limit 30) x), '[]'::jsonb)
  );
end $$;

create or replace function public.platform_partners_overview() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_month text := public.br_month(now());
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'email', p.email, 'code', p.code,
        'commission_pct', p.commission_pct, 'active', p.active,
        'has_account', p.user_id is not null, 'created_at', p.created_at,
        'stores', coalesce((
          select jsonb_agg(jsonb_build_object(
              'id', s.id, 'name', s.name, 'plan', pl.name,
              'subscription_status', sub.status, 'store_status', s.status,
              'linked_at', l.linked_at, 'by_link', l.linked_by is null,
              'paid_this_month', exists (select 1 from public.partner_commissions pc
                where pc.partner_id = p.id and pc.store_id = s.id and public.br_month(pc.paid_at) = v_month)
            ) order by l.linked_at desc)
          from public.store_partner_links l
          join public.stores s on s.id = l.store_id
          left join public.store_subscriptions sub on sub.store_id = s.id
          left join public.plans pl on pl.id = sub.plan_id
          where l.partner_id = p.id), '[]'::jsonb),
        'month_commission_cents', coalesce((
          select sum(commission_cents) from public.partner_commissions
           where partner_id = p.id and public.br_month(paid_at) = v_month), 0),
        'total_commission_cents', coalesce((
          select sum(commission_cents) from public.partner_commissions where partner_id = p.id), 0)
      ) order by p.created_at desc)
    from public.partners p), '[]'::jsonb);
end $$;

-- Central: tabela de comissão por plano (todos os planos, inclusive inativos).
create function public.platform_partner_plans() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'price_monthly', price_monthly, 'is_active', is_active,
        'semiannual_discount_pct', semiannual_discount_pct,
        'commission_pct', partner_commission_pct
      ) order by sort_order, price_monthly)
    from public.plans), '[]'::jsonb);
end $$;
revoke all on function public.platform_partner_plans() from public, anon;
grant execute on function public.platform_partner_plans() to authenticated, service_role;

commit;
