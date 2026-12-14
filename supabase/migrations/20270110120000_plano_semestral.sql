-- Assinatura semestral com desconto.
-- - plans.semiannual_discount_pct: desconto do semestral (0 = o plano não oferece semestral).
-- - plans.pagarme_plan_semiannual_id: plano semestral publicado na Stone (cobra 6 meses de uma vez).
-- - store_subscriptions.billing_cycle: mensal ou semestral, conforme o plano assinado na Stone.
-- - billing_checkouts.billing_cycle: para reaproveitar só o link do mesmo ciclo.
begin;

alter table public.plans
  add column semiannual_discount_pct integer not null default 0
    constraint plans_semiannual_discount check (semiannual_discount_pct between 0 and 90),
  add column pagarme_plan_semiannual_id text;
comment on column public.plans.semiannual_discount_pct is
  'Desconto (%) da assinatura semestral. 0 = sem opção semestral.';

alter table public.store_subscriptions
  add column billing_cycle text not null default 'monthly'
    constraint store_subscriptions_billing_cycle check (billing_cycle in ('monthly', 'semiannual'));

alter table public.billing_checkouts
  add column billing_cycle text not null default 'monthly'
    constraint billing_checkouts_billing_cycle check (billing_cycle in ('monthly', 'semiannual'));

-- Oferta de lançamento: Venda+ com 25% no semestral.
update public.plans set semiannual_discount_pct = 25 where lower(btrim(name)) = 'venda+';

commit;
