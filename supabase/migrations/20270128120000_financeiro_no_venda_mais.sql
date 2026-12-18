-- Financeiro passa a ser recurso de plano: plans.allow_finance (nasce ligado só no Venda+).
-- Loja sem o recurso no plano continua podendo receber a liberação 'finance' na Central.
begin;

alter table public.plans add column allow_finance boolean not null default false;
comment on column public.plans.allow_finance is 'O plano inclui o Financeiro (balcão, clientes, custo e margem).';
update public.plans set allow_finance = true where lower(btrim(name)) = 'venda+';

-- Plano OU liberação ativa, para o administrador da loja.
create or replace function public.can_manage_finance(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select public.is_store_admin(p_store) and (
    public.store_feature_granted(p_store, 'finance')
    or exists (select 1 from public.store_subscriptions s join public.plans p on p.id = s.plan_id
                where s.store_id = p_store and p.allow_finance)
  )
$$;

commit;
