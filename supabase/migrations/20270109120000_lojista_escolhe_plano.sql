-- O lojista escolhe o plano da Shopconect no próprio painel (Planos e assinatura).
-- Só antes de ter assinatura no cartão: com assinatura ativa, a troca passa pela Shopconect
-- (a cobrança na Stone é do plano antigo). Loja cortesia também não troca sozinha.
begin;

create function public.choose_my_store_plan(p_plan uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_store uuid := public.my_admin_store_id();
  v_sub public.store_subscriptions%rowtype;
  v_max integer;
  v_count integer;
begin
  if v_store is null or not public.is_store_admin(v_store) then
    raise exception 'Acesso restrito à equipe da loja.' using errcode = '42501';
  end if;
  select * into v_sub from public.store_subscriptions where store_id = v_store;
  if not found then
    raise exception 'Loja sem assinatura cadastrada. Fale com a Shopconect.';
  end if;
  if v_sub.status = 'courtesy' then
    raise exception 'Sua loja é cortesia. Fale com a Shopconect para mudar de plano.';
  end if;
  if v_sub.pagarme_subscription_id is not null and v_sub.status in ('active', 'past_due', 'trialing') then
    raise exception 'Sua assinatura já está ativa no cartão. Fale com a Shopconect para trocar de plano.';
  end if;
  select max_products into v_max from public.plans where id = p_plan and is_active;
  if not found then
    raise exception 'Plano não encontrado.';
  end if;
  select count(*) into v_count from public.products where store_id = v_store;
  if v_max is not null and v_count > v_max then
    raise exception 'Sua loja tem % produtos e este plano permite até %. Remova produtos antes de trocar.', v_count, v_max;
  end if;
  update public.store_subscriptions set plan_id = p_plan where store_id = v_store;
end $$;

revoke all on function public.choose_my_store_plan(uuid) from public;
grant execute on function public.choose_my_store_plan(uuid) to authenticated;

commit;
