-- Central 1: fila de atenção, motivo da suspensão gravado, histórico de situação,
-- eventos da Stone append-only, loja interna e valor contratado da assinatura.
begin;

-- Loja interna (ex.: a Bewê): fora da receita e das métricas externas. Visível e editável na Central.
alter table public.stores
  add column internal boolean not null default false,
  -- Motivo principal da suspensão: gravado por quem suspendeu, nunca deduzido na tela.
  add column suspension_reason text
    constraint stores_suspension_reason check (suspension_reason in
      ('trial_ended', 'past_due', 'setup_fee_pending', 'manual')),
  add column suspension_note text constraint stores_suspension_note check (length(suspension_note) <= 300),
  add column suspended_at timestamptz,
  add column suspension_source text
    constraint stores_suspension_source check (suspension_source in ('system', 'webhook', 'manual')),
  add column suspended_by uuid references auth.users(id) on delete set null;
update public.stores set internal = true where id = '00000000-0000-4000-8000-000000000001';

-- Valor contratado: quem já assinou mantém o valor, mesmo se o preço do plano mudar.
alter table public.store_subscriptions
  add column contracted_price numeric(10,2) constraint store_subscriptions_contracted_price check (contracted_price >= 0),
  -- Quem mudou a situação por último (o histórico lê daqui): sistema, aviso da Stone ou Central.
  add column last_change_source text
    constraint store_subscriptions_change_source check (last_change_source in ('system', 'webhook', 'manual'));
-- Ponto de partida: o preço do plano hoje é o único valor conhecido das assinaturas existentes.
update public.store_subscriptions sub
   set contracted_price = p.price_monthly
  from public.plans p
 where p.id = sub.plan_id and sub.contracted_price is null;

-- Plano novo = contrato novo pelo preço do plano (se não vier valor explícito).
create function public.store_subscriptions_contract() returns trigger
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if new.plan_id is not null and (
       (tg_op = 'INSERT' and new.contracted_price is null)
    or (tg_op = 'UPDATE' and new.plan_id is distinct from old.plan_id
        and new.contracted_price is not distinct from old.contracted_price)) then
    select price_monthly into new.contracted_price from public.plans where id = new.plan_id;
  end if;
  return new;
end $$;
create trigger store_subscriptions_contract
  before insert or update of plan_id on public.store_subscriptions
  for each row execute function public.store_subscriptions_contract();

-- Histórico de situação (loja e assinatura): de, para, motivo, origem, quem e quando.
create table public.store_status_history (
  id bigserial primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  scope text not null check (scope in ('store', 'subscription')),
  from_status text,
  to_status text not null,
  reason text,
  source text not null check (source in ('system', 'webhook', 'manual', 'baseline')),
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index store_status_history_store on public.store_status_history (store_id, created_at desc);

create function public.store_status_history_store() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  insert into public.store_status_history (store_id, scope, from_status, to_status, reason, source, actor_id)
  values (new.id, 'store', case when tg_op = 'UPDATE' then old.status end, new.status,
          case when new.status = 'suspended' then new.suspension_reason end,
          coalesce(case when new.status = 'suspended' then new.suspension_source end,
                   case when auth.uid() is not null then 'manual' else 'system' end),
          auth.uid());
  return new;
end $$;
create trigger store_status_history_store
  after insert or update of status on public.stores
  for each row execute function public.store_status_history_store();

create function public.store_status_history_subscription() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  insert into public.store_status_history (store_id, scope, from_status, to_status, source, actor_id)
  values (new.store_id, 'subscription', case when tg_op = 'UPDATE' then old.status end, new.status,
          coalesce(new.last_change_source, case when auth.uid() is not null then 'manual' else 'system' end),
          auth.uid());
  return new;
end $$;
create trigger store_status_history_subscription
  after insert or update of status on public.store_subscriptions
  for each row execute function public.store_status_history_subscription();

-- Estado atual como ponto de partida (sem inventar passado).
insert into public.store_status_history (store_id, scope, to_status, source)
select id, 'store', status, 'baseline' from public.stores;
insert into public.store_status_history (store_id, scope, to_status, source)
select store_id, 'subscription', status, 'baseline' from public.store_subscriptions;

-- Suspender/reativar pela Central, com motivo gravado.
create function public.platform_set_store_status(
  p_store uuid, p_status text, p_reason text default null, p_note text default null
) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma.' using errcode = '42501';
  end if;
  if p_status = 'suspended' and p_reason is null then
    raise exception 'Informe o motivo da suspensão.' using errcode = '22023';
  end if;
  update public.stores
     set status = p_status,
         suspension_reason = case when p_status = 'suspended' then p_reason end,
         suspension_note = case when p_status = 'suspended' then nullif(btrim(p_note), '') end,
         suspended_at = case when p_status = 'suspended' then now() end,
         suspension_source = case when p_status = 'suspended' then 'manual' end,
         suspended_by = case when p_status = 'suspended' then auth.uid() end,
         updated_at = now()
   where id = p_store;
  if not found then raise exception 'Loja não encontrada.' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.platform_set_store_status(uuid, text, text, text) from public, anon;
grant execute on function public.platform_set_store_status(uuid, text, text, text) to authenticated, service_role;

-- Eventos da Stone: registro próprio e append-only. Cada aviso é guardado uma vez por etapa
-- (recebido, processado, falhou); nada é alterado nem apagado depois.
create table public.billing_event_log (
  id bigserial primary key,
  event_id text not null,
  stage text not null check (stage in ('received', 'processed', 'failed')),
  type text not null,
  store_id uuid references public.stores(id) on delete set null,
  subscription_id text,
  amount_cents bigint check (amount_cents >= 0),
  detail text check (length(detail) <= 500),
  recorded_at timestamptz not null default now(),
  unique (event_id, stage)
);
create function public.billing_event_log_immutable() returns trigger
    language plpgsql as $$
begin
  raise exception 'billing_event_log é somente inclusão.' using errcode = '42501';
end $$;
create trigger billing_event_log_immutable
  before update or delete on public.billing_event_log
  for each row execute function public.billing_event_log_immutable();

-- Adiar um item da fila da Central, com motivo e data de retorno.
create table public.central_attention_snoozes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (length(kind) between 2 and 40),
  reason text not null check (length(btrim(reason)) between 3 and 300),
  until timestamptz not null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index central_attention_snoozes_store on public.central_attention_snoozes (store_id, kind, until desc);

-- Acesso: Central lê; servidor grava eventos; Central grava adiamentos.
alter table public.store_status_history enable row level security;
alter table public.billing_event_log enable row level security;
alter table public.central_attention_snoozes enable row level security;
create policy "platform admins read history" on public.store_status_history
  for select to authenticated using (public.is_platform_admin());
create policy "platform admins read billing log" on public.billing_event_log
  for select to authenticated using (public.is_platform_admin());
create policy "platform admins manage snoozes" on public.central_attention_snoozes
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
revoke all on public.store_status_history, public.billing_event_log, public.central_attention_snoozes
  from public, anon, authenticated;
grant select on public.store_status_history, public.billing_event_log to authenticated;
grant select, insert, delete on public.central_attention_snoozes to authenticated;
grant all on public.store_status_history, public.billing_event_log, public.central_attention_snoozes
  to service_role;
grant usage on sequence public.store_status_history_id_seq, public.billing_event_log_id_seq to service_role;

-- Visão da Central: campos novos para situação, fila e métricas.
drop function public.platform_stores_overview();
create function public.platform_stores_overview()
    returns table(id uuid, slug text, name text, status text, created_at timestamptz,
                  products integer, published_products integer, paid_orders integer,
                  paid_total numeric, members jsonb, domains text[],
                  plan_id uuid, plan_name text, subscription_status text,
                  trial_ends_at timestamptz, current_period_end timestamptz,
                  pending_domains text[], setup_fee_status text, subscribed boolean,
                  internal boolean, suspension_reason text, suspension_note text,
                  suspended_at timestamptz, suspension_source text,
                  contracted_price numeric, setup_fee_amount numeric, next_billing_at timestamptz,
                  max_products integer, has_payment boolean, has_shipping boolean)
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  return query
  select s.id, s.slug, s.name, s.status, s.created_at,
    (select count(*)::int from public.products p where p.store_id = s.id),
    (select count(*)::int from public.products p where p.store_id = s.id and p.status = 'published'),
    (select count(*)::int from public.orders o where o.store_id = s.id and o.status = 'paid'),
    (select coalesce(sum(o.total), 0) from public.orders o where o.store_id = s.id and o.status = 'paid'),
    coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email::text, 'role', m.role)
                               order by m.role desc, u.email)
              from public.store_members m join auth.users u on u.id = m.user_id
              where m.store_id = s.id), '[]'::jsonb),
    coalesce((select array_agg(d.hostname order by d.is_primary desc, d.hostname)
              from public.store_domains d where d.store_id = s.id and d.verified_at is not null), '{}'),
    sub.plan_id, pl.name, sub.status, sub.trial_ends_at, sub.current_period_end,
    coalesce((select array_agg(d.hostname order by d.hostname)
              from public.store_domains d where d.store_id = s.id and d.verified_at is null), '{}'),
    coalesce(sub.setup_fee_status, 'none'),
    coalesce(sub.pagarme_subscription_id is not null, false),
    s.internal, s.suspension_reason, s.suspension_note, s.suspended_at, s.suspension_source,
    sub.contracted_price, sub.setup_fee_amount, sub.next_billing_at, pl.max_products,
    exists (select 1 from public.store_payment_connections c
             where c.store_id = s.id and c.status = 'active' and c.environment = 'production'),
    exists (select 1 from public.store_shipping_methods m where m.store_id = s.id and m.enabled)
  from public.stores s
  left join public.store_subscriptions sub on sub.store_id = s.id
  left join public.plans pl on pl.id = sub.plan_id
  order by s.created_at;
end $$;
revoke all on function public.platform_stores_overview() from public;
grant execute on function public.platform_stores_overview() to authenticated, service_role;

-- Descrições dos planos sem número digitado (o limite vem do campo do plano) e sem prometer
-- recurso que ainda não funciona para qualquer loja do plano.
update public.plans
   set description = 'Para começar a vender com loja própria: catálogo, cupons, retirada na loja e domínio próprio.'
 where lower(btrim(name)) = 'essencial';
update public.plans
   set description = 'Para quem já vende e quer crescer: mais produtos e escolha do template da vitrine.'
 where lower(btrim(name)) = 'venda+';

commit;
