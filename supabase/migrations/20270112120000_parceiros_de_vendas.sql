-- Parceiros de vendas: indicam lojas por um link (?ref=codigo) e ganham uma % recorrente de cada
-- mensalidade paga pelas lojas que trouxeram. O parceiro só VÊ as lojas dele (nome, plano, situação)
-- e as comissões; não entra no painel das lojas nem mexe em nada da plataforma.
-- O vínculo loja-parceiro fica numa tabela própria: public.stores é legível pela vitrine.
-- Escritas (cadastro de parceiro, ligar loja) só pelo servidor (chave de serviço), a partir da Central.
begin;

create table public.partners (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  name text not null constraint partners_name check (length(btrim(name)) between 2 and 120),
  email text not null unique constraint partners_email check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  code text not null unique constraint partners_code check (code ~ '^[a-z0-9][a-z0-9-]{2,30}$'),
  commission_pct numeric(5, 2) not null default 10
    constraint partners_pct check (commission_pct between 0 and 100),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.store_partner_links (
  store_id uuid primary key references public.stores(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  -- Comissão conta só pagamentos a partir daqui (loja antiga ligada hoje não gera retroativo).
  linked_at timestamptz not null default now(),
  -- null = veio pelo link de indicação; senão, quem ligou na Central.
  linked_by uuid references auth.users(id) on delete set null
);
create index store_partner_links_partner_idx on public.store_partner_links (partner_id);

alter table public.partners enable row level security;
alter table public.store_partner_links enable row level security;
create policy "Super admin lê parceiros" on public.partners for select to authenticated
  using (public.is_platform_admin());
create policy "Parceiro lê o próprio cadastro" on public.partners for select to authenticated
  using (user_id = auth.uid());
create policy "Super admin lê vínculos de parceiro" on public.store_partner_links for select
  to authenticated using (public.is_platform_admin());
revoke all on table public.partners, public.store_partner_links from anon, authenticated;
grant select on table public.partners, public.store_partner_links to authenticated;
grant all on table public.partners, public.store_partner_links to service_role;

-- Mensalidades pagas (invoice.paid processado) das lojas do parceiro, desde o vínculo.
-- Valor vem da etapa "received" do mesmo aviso. Uso interno das funções abaixo.
create function public.partner_payments(p_partner uuid)
    returns table (store_id uuid, paid_at timestamptz, amount_cents bigint)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select p.store_id, p.recorded_at, r.amount_cents
  from public.billing_event_log p
  join public.billing_event_log r on r.event_id = p.event_id and r.stage = 'received'
  join public.store_partner_links l on l.store_id = p.store_id and l.partner_id = p_partner
  where p.stage = 'processed' and p.type = 'invoice.paid'
    and r.amount_cents is not null and p.recorded_at >= l.linked_at
$$;
revoke all on function public.partner_payments(uuid) from public, anon, authenticated;
grant execute on function public.partner_payments(uuid) to service_role;

-- Mês (AAAA-MM) no horário de Brasília.
create function public.br_month(p_at timestamptz) returns text
    language sql immutable set search_path to 'pg_catalog'
    as $$ select to_char(p_at at time zone 'America/Sao_Paulo', 'YYYY-MM') $$;

-- Área do parceiro: tudo o que ele pode ver, só dele. null = a conta não é parceiro ativo.
create function public.my_partner_dashboard() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v public.partners;
begin
  select * into v from public.partners where user_id = auth.uid() and active;
  if not found then return null; end if;
  return jsonb_build_object(
    'name', v.name,
    'code', v.code,
    'commission_pct', v.commission_pct,
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
          'name', s.name,
          'slug', s.slug,
          'plan', pl.name,
          'store_status', s.status,
          'subscription_status', sub.status,
          'created_at', s.created_at,
          'linked_at', l.linked_at
        ) order by l.linked_at desc)
      from public.store_partner_links l
      join public.stores s on s.id = l.store_id
      left join public.store_subscriptions sub on sub.store_id = s.id
      left join public.plans pl on pl.id = sub.plan_id
      where l.partner_id = v.id), '[]'::jsonb),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
          'month', m.month,
          'paid_cents', m.paid,
          'commission_cents', round(m.paid * v.commission_pct / 100)
        ) order by m.month desc)
      from (select public.br_month(pp.paid_at) as month, sum(pp.amount_cents) as paid
            from public.partner_payments(v.id) pp group by 1) m), '[]'::jsonb)
  );
end $$;
revoke all on function public.my_partner_dashboard() from public, anon;
grant execute on function public.my_partner_dashboard() to authenticated, service_role;

-- Central: parceiros com lojas, lojas pagantes e comissões (mês atual e total).
create function public.platform_partners_overview() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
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
              'linked_at', l.linked_at, 'by_link', l.linked_by is null
            ) order by l.linked_at desc)
          from public.store_partner_links l
          join public.stores s on s.id = l.store_id
          left join public.store_subscriptions sub on sub.store_id = s.id
          left join public.plans pl on pl.id = sub.plan_id
          where l.partner_id = p.id), '[]'::jsonb),
        'month_commission_cents', coalesce((
          select round(sum(pp.amount_cents) * p.commission_pct / 100)
          from public.partner_payments(p.id) pp
          where public.br_month(pp.paid_at) = public.br_month(now())), 0),
        'total_commission_cents', coalesce((
          select round(sum(pp.amount_cents) * p.commission_pct / 100)
          from public.partner_payments(p.id) pp), 0)
      ) order by p.created_at desc)
    from public.partners p), '[]'::jsonb);
end $$;
revoke all on function public.platform_partners_overview() from public, anon;
grant execute on function public.platform_partners_overview() to authenticated, service_role;

-- Conta já existente pelo e-mail (para o servidor ligar o parceiro sem novo convite).
create function public.platform_user_id_by_email(p_email text) returns uuid
    language sql stable security definer
    set search_path to 'pg_catalog', 'public', 'auth'
    as $$ select id from auth.users where lower(email) = lower(btrim(p_email)) limit 1 $$;
revoke all on function public.platform_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.platform_user_id_by_email(text) to service_role;

-- Cadastro de loja: mesmo de antes + código do parceiro (do link ?ref=). Código inválido ou de
-- parceiro desativado é ignorado sem erro: a loja é criada do mesmo jeito.
drop function public.create_my_store(text, text, uuid, boolean, text);
create function public.create_my_store(p_name text, p_slug text, p_plan uuid,
                                       p_setup boolean default false, p_document text default null,
                                       p_partner_code text default null)
    returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid; v_trial integer; v_fee numeric(10,2); v_doc text; v_partner uuid;
begin
  if auth.uid() is null then
    raise exception 'Entre na sua conta para criar a loja.' using errcode = '42501';
  end if;
  -- Uma loja por conta no cadastro (mais lojas, só pela Central).
  if exists (select 1 from public.store_members where user_id = auth.uid()) then
    raise exception 'Esta conta já administra uma loja.' using errcode = '23505';
  end if;
  v_doc := nullif(regexp_replace(coalesce(p_document, ''), '[^0-9]', '', 'g'), '');
  if v_doc is not null and v_doc !~ '^([0-9]{11}|[0-9]{14})$' then
    raise exception 'Informe um CPF ou CNPJ válido.' using errcode = '22023';
  end if;
  select trial_days, setup_fee into v_trial, v_fee from public.plans where id = p_plan and is_active;
  if v_trial is null then
    raise exception 'Escolha um plano válido.' using errcode = '22023';
  end if;
  if not public.store_slug_available(p_slug) then
    raise exception 'Esse endereço não está disponível.' using errcode = '23505';
  end if;
  insert into public.stores (name, slug) values (btrim(p_name), p_slug) returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, auth.uid(), 'owner');
  insert into public.store_subscriptions (store_id, plan_id, status, trial_ends_at, setup_fee_status,
                                          setup_fee_amount, billing_document)
  values (v_store, p_plan, case when v_trial > 0 then 'trialing' else 'active' end,
          case when v_trial > 0 then now() + make_interval(days => v_trial) end,
          case when coalesce(p_setup, false) and v_fee > 0 then 'pending' else 'none' end,
          case when coalesce(p_setup, false) and v_fee > 0 then v_fee end,
          v_doc)
  on conflict (store_id) do update set plan_id = excluded.plan_id, status = excluded.status,
    trial_ends_at = excluded.trial_ends_at, setup_fee_status = excluded.setup_fee_status,
    setup_fee_amount = excluded.setup_fee_amount, billing_document = excluded.billing_document;
  if p_partner_code is not null then
    select id into v_partner from public.partners
    where code = lower(btrim(p_partner_code)) and active;
    if v_partner is not null then
      insert into public.store_partner_links (store_id, partner_id) values (v_store, v_partner)
      on conflict (store_id) do nothing;
    end if;
  end if;
  return v_store;
end $$;
revoke all on function public.create_my_store(text, text, uuid, boolean, text, text) from public;
grant execute on function public.create_my_store(text, text, uuid, boolean, text, text)
  to authenticated, service_role;

commit;
