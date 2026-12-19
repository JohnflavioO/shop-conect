-- Renovação do plano por Pix ou boleto, pela mesma conta Stone (Pagar.me) da Shopconect.
-- O lojista sem assinatura no cartão paga 1 ou 6 meses de uma vez por um link de pagamento
-- (pedido avulso com order_code SC-RENEW-<id da renovação>). Pago e conferido na API da Stone,
-- o "Pago até" (current_period_end) da loja avança e a loja fica em dia. A loja indicada por
-- parceiro gera a comissão do parceiro, como uma mensalidade paga no cartão.
begin;

alter table public.billing_checkouts drop constraint billing_checkouts_kind;
alter table public.billing_checkouts add constraint billing_checkouts_kind
  check (kind in ('setup', 'subscription', 'renewal'));

create table public.plan_renewals (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_id uuid references public.plans(id) on delete set null,
  months integer not null constraint plan_renewals_months check (months in (1, 6)),
  amount_cents bigint not null constraint plan_renewals_amount check (amount_cents > 0),
  status text not null default 'pending'
    constraint plan_renewals_status check (status in ('pending', 'paid', 'expired')),
  provider_link_id text,
  url text,
  order_id text,
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index plan_renewals_store_idx on public.plan_renewals (store_id, created_at desc);
comment on table public.plan_renewals is
  'Renovações do plano pagas por Pix ou boleto (pedido SC-RENEW-<id> na Stone).';

alter table public.plan_renewals enable row level security;
create policy "Super admin lê renovações" on public.plan_renewals for select to authenticated
  using (public.is_platform_admin());
create policy "Equipe da loja lê as renovações" on public.plan_renewals for select to authenticated
  using (store_id = public.my_admin_store_id());
revoke all on table public.plan_renewals from anon, authenticated;
grant select on table public.plan_renewals to authenticated;
grant all on table public.plan_renewals to service_role;

-- Confirma uma renovação paga (só o servidor chama, depois de conferir o pedido na Stone).
-- Idempotente: a segunda chamada não estende de novo. O período novo começa no fim do atual
-- (ou do teste grátis) se ainda não passou; senão, agora.
create function public.apply_plan_renewal(p_renewal uuid, p_order text, p_paid_cents bigint)
    returns jsonb
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  r public.plan_renewals; s public.store_subscriptions;
  v_start timestamptz; v_end timestamptz; v_partner uuid; v_pct numeric;
  v_store_name text; v_plan text;
begin
  select * into r from public.plan_renewals where id = p_renewal for update;
  if r.id is null then return jsonb_build_object('reason', 'renewal_not_found'); end if;
  if r.status = 'paid' then return jsonb_build_object('reason', 'already_paid', 'store_id', r.store_id); end if;
  if p_paid_cents is distinct from r.amount_cents then
    return jsonb_build_object('reason', 'amount_mismatch', 'store_id', r.store_id);
  end if;
  select * into s from public.store_subscriptions where store_id = r.store_id for update;
  if s.store_id is null then return jsonb_build_object('reason', 'store_not_found'); end if;

  v_start := greatest(now(), coalesce(s.current_period_end, now()),
                      case when s.status = 'trialing' then coalesce(s.trial_ends_at, now()) else now() end);
  v_end := v_start + make_interval(months => r.months);

  update public.plan_renewals
     set status = 'paid', order_id = p_order, paid_at = now(), period_start = v_start, period_end = v_end
   where id = r.id;
  update public.store_subscriptions
     set status = 'active', current_period_end = v_end,
         plan_id = coalesce(r.plan_id, plan_id),
         billing_cycle = case when r.months = 6 then 'semiannual' else 'monthly' end,
         billing_synced_at = now(), last_change_source = 'webhook'
   where store_id = r.store_id;

  -- Comissão do parceiro (nunca atrapalha a renovação).
  begin
    select l.partner_id, coalesce(pa.commission_pct, pl.partner_commission_pct, 0), st.name, pl.name
      into v_partner, v_pct, v_store_name, v_plan
      from public.store_partner_links l
      join public.partners pa on pa.id = l.partner_id and pa.active
      join public.stores st on st.id = l.store_id
      left join public.plans pl on pl.id = coalesce(r.plan_id, s.plan_id)
     where l.store_id = r.store_id and l.linked_at <= now();
    if v_partner is not null then
      insert into public.partner_commissions (event_id, partner_id, store_id, store_name, plan_name,
                                              billing_cycle, paid_cents, pct, commission_cents, paid_at)
      values ('renewal:' || r.id, v_partner, r.store_id, v_store_name, v_plan,
              case when r.months = 6 then 'semiannual' else 'monthly' end,
              r.amount_cents, v_pct, round(r.amount_cents * v_pct / 100), now())
      on conflict (event_id) do nothing;
    end if;
  exception when others then
    null;
  end;
  return jsonb_build_object('reason', null, 'store_id', r.store_id, 'period_end', v_end);
end $$;
revoke all on function public.apply_plan_renewal(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.apply_plan_renewal(uuid, text, bigint) to service_role;

commit;
