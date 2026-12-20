-- Teste grátis vencido: a loja sai do ar com o motivo gravado e volta sozinha quando o
-- pagamento é confirmado. Suspensão feita pela Central (manual) nunca é desfeita aqui.

-- 1) Suspende quem passou do prazo do teste sem assinatura no cartão. Loja interna e
--    cortesia ficam de fora. Também grava o motivo nas suspensas antigas sem motivo.
create function public.suspend_expired_trials() returns integer
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_count integer;
begin
  update public.stores s
     set status = 'suspended',
         suspension_reason = 'trial_ended',
         suspension_source = 'system',
         suspension_note = null,
         suspended_at = coalesce(s.suspended_at, sub.trial_ends_at, now()),
         suspended_by = null,
         updated_at = now()
    from public.store_subscriptions sub
   where sub.store_id = s.id
     and not s.internal
     and sub.status = 'trialing'
     and sub.trial_ends_at <= now()
     and sub.pagarme_subscription_id is null
     and ((s.status = 'active') or (s.status = 'suspended' and s.suspension_reason is null));
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.suspend_expired_trials() from public, anon, authenticated;
grant execute on function public.suspend_expired_trials() to service_role;

-- 2) Pagamento confirmado (assinatura ativa, cortesia ou período renovado): a loja volta ao
--    ar se estava fora por teste vencido ou pagamento atrasado.
create function public.reactivate_store_on_payment() returns trigger
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if new.status in ('active', 'courtesy')
     and (old.status is distinct from new.status
          or new.current_period_end is distinct from old.current_period_end
          or new.pagarme_subscription_id is distinct from old.pagarme_subscription_id) then
    update public.stores
       set status = 'active',
           suspension_reason = null,
           suspension_note = null,
           suspension_source = null,
           suspended_at = null,
           suspended_by = null,
           updated_at = now()
     where id = new.store_id
       and status = 'suspended'
       and suspension_reason in ('trial_ended', 'past_due');
  end if;
  return new;
end $$;
create trigger reactivate_store_on_payment
  after update on public.store_subscriptions
  for each row execute function public.reactivate_store_on_payment();

-- 3) O painel do lojista sabe se a loja está fora do ar e por quê.
create function public.my_store_block()
    returns table(store_status text, suspension_reason text)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select s.status, s.suspension_reason
    from public.stores s
   where s.id = public.my_admin_store_id()
     and public.is_store_admin(s.id)
$$;
revoke all on function public.my_store_block() from public;
grant execute on function public.my_store_block() to authenticated, service_role;

-- 4) Roda a cada 15 minutos quando o pg_cron está ligado (e já acerta as lojas antigas).
select public.suspend_expired_trials();
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('suspender-testes-vencidos', '*/15 * * * *',
                          'select public.suspend_expired_trials()');
  end if;
end $$;
