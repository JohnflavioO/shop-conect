-- Área do parceiro: Minha conta (telefone, foto, conta para receber) e agenda de pagamento das
-- comissões na Central. O pagamento é feito fora do sistema; aqui a Central vê o que vence e
-- registra o que pagou. Também: capa (miniatura) dos materiais do kit.
begin;

alter table public.partners
  add column phone text constraint partners_phone check (phone is null or phone ~ '^[0-9]{10,13}$'),
  add column avatar_path text;
comment on column public.partners.avatar_path is 'Foto no bucket partner-avatars (<conta>/<arquivo>).';

update public.partners p set phone = a.phone
  from public.partner_applications a
 where a.partner_id = p.id and a.phone ~ '^[0-9]{10,13}$';

-- Conta para receber: só o próprio parceiro e o super admin leem; gravação só pela função abaixo.
create table public.partner_payout_accounts (
  partner_id uuid primary key references public.partners(id) on delete cascade,
  holder_name text not null constraint payout_holder check (length(btrim(holder_name)) between 3 and 120),
  holder_document text not null constraint payout_document check (holder_document ~ '^([0-9]{11}|[0-9]{14})$'),
  bank_name text not null constraint payout_bank check (length(btrim(bank_name)) between 2 and 80),
  branch text constraint payout_branch check (branch is null or branch ~ '^[0-9]{1,6}(-[0-9Xx])?$'),
  account_number text constraint payout_account check (account_number is null or account_number ~ '^[0-9]{1,15}(-[0-9Xx])?$'),
  account_type text not null default 'checking' constraint payout_type check (account_type in ('checking', 'savings', 'payment')),
  pix_key_type text not null constraint payout_pix_type check (pix_key_type in ('cpf', 'cnpj', 'email', 'phone', 'random')),
  pix_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payout_pix_key check (case pix_key_type
    when 'cpf' then pix_key ~ '^[0-9]{11}$'
    when 'cnpj' then pix_key ~ '^[0-9]{14}$'
    when 'phone' then pix_key ~ '^\+55[0-9]{10,11}$'
    when 'email' then pix_key ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(pix_key) <= 77
    else pix_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' end)
);

create table public.partner_payouts (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete cascade,
  month text not null constraint payout_month check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount_cents bigint not null check (amount_cents > 0),
  paid_on date not null,
  -- Chave usada no dia do pagamento (a do cadastro pode mudar depois).
  pix_key text,
  note text constraint payout_note check (note is null or length(note) <= 300),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  -- Registro desfeito continua no histórico.
  canceled_at timestamptz,
  canceled_by uuid references auth.users(id) on delete set null
);
create index partner_payouts_partner_idx on public.partner_payouts (partner_id, month);

alter table public.partner_commissions
  add column payout_id uuid references public.partner_payouts(id) on delete set null;
create index partner_commissions_open_idx on public.partner_commissions (partner_id, paid_at)
  where payout_id is null;

-- Dia do mês seguinte em que a Shopconect paga as comissões do mês fechado.
create table public.partner_program_settings (
  id boolean primary key default true check (id),
  pay_day integer not null default 10 constraint partner_pay_day check (pay_day between 1 and 28)
);
insert into public.partner_program_settings default values;

alter table public.partner_payout_accounts enable row level security;
alter table public.partner_payouts enable row level security;
alter table public.partner_program_settings enable row level security;
create policy "Super admin lê contas dos parceiros" on public.partner_payout_accounts for select
  to authenticated using (public.is_platform_admin());
create policy "Parceiro lê a própria conta" on public.partner_payout_accounts for select
  to authenticated using (partner_id in (select id from public.partners where user_id = auth.uid() and active));
create policy "Super admin lê pagamentos de comissão" on public.partner_payouts for select
  to authenticated using (public.is_platform_admin());
create policy "Parceiro lê os próprios pagamentos" on public.partner_payouts for select
  to authenticated using (partner_id in (select id from public.partners where user_id = auth.uid() and active));
revoke all on table public.partner_payout_accounts, public.partner_payouts, public.partner_program_settings
  from anon, authenticated;
grant select on table public.partner_payout_accounts, public.partner_payouts to authenticated;
grant all on table public.partner_payout_accounts, public.partner_payouts, public.partner_program_settings
  to service_role;

-- Data combinada para pagar as comissões de um mês: dia pay_day do mês seguinte.
create function public.partner_due_on(p_month text) returns date
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select ((p_month || '-01')::date + interval '1 month')::date + (pay_day - 1)
    from public.partner_program_settings
$$;
revoke all on function public.partner_due_on(text) from public, anon, authenticated;

-- Minha conta. null = a conta não é parceiro ativo.
create function public.my_partner_account() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v public.partners;
begin
  select * into v from public.partners where user_id = auth.uid() and active;
  if not found then return null; end if;
  return jsonb_build_object(
    'name', v.name, 'email', v.email, 'phone', v.phone, 'avatar_path', v.avatar_path,
    'pay_day', (select pay_day from public.partner_program_settings),
    'account', (select jsonb_build_object(
        'holder_name', a.holder_name, 'holder_document', a.holder_document, 'bank_name', a.bank_name,
        'branch', a.branch, 'account_number', a.account_number, 'account_type', a.account_type,
        'pix_key_type', a.pix_key_type, 'pix_key', a.pix_key, 'updated_at', a.updated_at)
      from public.partner_payout_accounts a where a.partner_id = v.id),
    'months', coalesce((
      select jsonb_agg(jsonb_build_object(
          'month', m.month, 'open_cents', m.open_cents, 'paid_cents', m.paid_cents,
          'due_on', public.partner_due_on(m.month), 'paid_on', m.paid_on,
          'closed', m.month < public.br_month(now())
        ) order by m.month desc)
      from (select public.br_month(c.paid_at) as month,
                   coalesce(sum(c.commission_cents) filter (where c.payout_id is null), 0) as open_cents,
                   coalesce(sum(c.commission_cents) filter (where c.payout_id is not null), 0) as paid_cents,
                   max(p.paid_on) as paid_on
              from public.partner_commissions c
              left join public.partner_payouts p on p.id = c.payout_id
             where c.partner_id = v.id group by 1) m), '[]'::jsonb)
  );
end $$;

create function public.save_my_partner_profile(p_name text, p_phone text) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'Informe seu nome.' using errcode = '22023';
  end if;
  if coalesce(p_phone, '') <> '' and p_phone !~ '^[0-9]{10,13}$' then
    raise exception 'Informe o telefone com DDD.' using errcode = '22023';
  end if;
  update public.partners set name = btrim(p_name), phone = nullif(p_phone, ''), updated_at = now()
   where user_id = auth.uid() and active;
  if not found then raise exception 'Esta conta não é de parceiro ativo.' using errcode = '42501'; end if;
end $$;

-- Troca a foto (null remove). O arquivo precisa estar na pasta da própria conta.
create function public.set_my_partner_avatar(p_path text) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if p_path is not null and p_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$') then
    raise exception 'Foto inválida.' using errcode = '22023';
  end if;
  update public.partners set avatar_path = p_path, updated_at = now()
   where user_id = auth.uid() and active;
  if not found then raise exception 'Esta conta não é de parceiro ativo.' using errcode = '42501'; end if;
end $$;

create function public.save_my_partner_payout_account(
    p_holder_name text, p_holder_document text, p_bank_name text, p_branch text,
    p_account_number text, p_account_type text, p_pix_key_type text, p_pix_key text) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_partner uuid;
begin
  select id into v_partner from public.partners where user_id = auth.uid() and active;
  if v_partner is null then
    raise exception 'Esta conta não é de parceiro ativo.' using errcode = '42501';
  end if;
  insert into public.partner_payout_accounts as a (partner_id, holder_name, holder_document, bank_name,
      branch, account_number, account_type, pix_key_type, pix_key)
  values (v_partner, btrim(p_holder_name), p_holder_document, btrim(p_bank_name), nullif(p_branch, ''),
      nullif(p_account_number, ''), p_account_type, p_pix_key_type, p_pix_key)
  on conflict (partner_id) do update set holder_name = excluded.holder_name,
    holder_document = excluded.holder_document, bank_name = excluded.bank_name, branch = excluded.branch,
    account_number = excluded.account_number, account_type = excluded.account_type,
    pix_key_type = excluded.pix_key_type, pix_key = excluded.pix_key, updated_at = now();
exception when check_violation or not_null_violation then
  raise exception 'Confira os dados da conta e a chave Pix.' using errcode = '22023';
end $$;

-- Central: o que está em aberto por parceiro e mês (com o vencimento) e os últimos pagamentos.
create function public.platform_partner_payouts() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'pay_day', (select pay_day from public.partner_program_settings),
    'today', (now() at time zone 'America/Sao_Paulo')::date,
    'open', coalesce((
      select jsonb_agg(jsonb_build_object(
          'partner_id', p.id, 'name', p.name, 'email', p.email, 'phone', p.phone,
          'avatar_path', p.avatar_path, 'active', p.active, 'month', m.month,
          'amount_cents', m.amount, 'due_on', public.partner_due_on(m.month),
          'closed', m.month < public.br_month(now()), 'commissions', m.items,
          'account', (select to_jsonb(a) - 'partner_id' from public.partner_payout_accounts a
                       where a.partner_id = p.id)
        ) order by m.month, p.name)
      from (select partner_id, public.br_month(paid_at) as month, sum(commission_cents) as amount,
                   jsonb_agg(jsonb_build_object('store', store_name, 'plan', plan_name, 'pct', pct,
                     'billing_cycle', billing_cycle, 'paid_at', paid_at, 'paid_cents', paid_cents,
                     'commission_cents', commission_cents) order by paid_at) as items
              from public.partner_commissions where payout_id is null
             group by 1, 2 having sum(commission_cents) > 0) m
      join public.partners p on p.id = m.partner_id), '[]'::jsonb),
    'paid', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'month', x.month,
          'amount_cents', x.amount_cents, 'paid_on', x.paid_on, 'pix_key', x.pix_key, 'note', x.note)
          order by x.paid_on desc, x.created_at desc)
      from (select o.*, p.name from public.partner_payouts o join public.partners p on p.id = o.partner_id
             where o.canceled_at is null order by o.paid_on desc, o.created_at desc limit 50) x), '[]'::jsonb)
  );
end $$;

-- Registra que a Shopconect pagou as comissões de um mês fechado. O valor conferido na tela precisa
-- bater com o do banco; a trava no parceiro evita registrar duas vezes.
create function public.platform_register_partner_payout(p_partner uuid, p_month text, p_amount_cents bigint,
                                                        p_paid_on date, p_note text default null) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_id uuid; v_sum bigint;
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  if p_month >= public.br_month(now()) then
    raise exception 'O mês ainda não fechou.' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do pagamento não pode ser no futuro.' using errcode = '22023';
  end if;
  perform 1 from public.partners where id = p_partner for update;
  select coalesce(sum(commission_cents), 0) into v_sum from public.partner_commissions
   where partner_id = p_partner and payout_id is null and public.br_month(paid_at) = p_month;
  if v_sum = 0 then
    raise exception 'Não há comissão em aberto neste mês.' using errcode = '22023';
  end if;
  if v_sum is distinct from p_amount_cents then
    raise exception 'O valor em aberto mudou. Atualize a tela e confira.' using errcode = '22023';
  end if;
  insert into public.partner_payouts (partner_id, month, amount_cents, paid_on, pix_key, note, created_by)
  values (p_partner, p_month, v_sum, p_paid_on,
          (select pix_key from public.partner_payout_accounts where partner_id = p_partner),
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  update public.partner_commissions set payout_id = v_id
   where partner_id = p_partner and payout_id is null and public.br_month(paid_at) = p_month;
  return v_id;
end $$;

-- Desfaz um registro feito por engano: as comissões voltam a ficar em aberto.
create function public.platform_undo_partner_payout(p_payout uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  update public.partner_payouts set canceled_at = now(), canceled_by = auth.uid()
   where id = p_payout and canceled_at is null;
  if not found then raise exception 'Pagamento não encontrado.' using errcode = '22023'; end if;
  update public.partner_commissions set payout_id = null where payout_id = p_payout;
end $$;

create function public.platform_set_partner_pay_day(p_day integer) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  if p_day is null or p_day not between 1 and 28 then
    raise exception 'Escolha um dia de 1 a 28.' using errcode = '22023';
  end if;
  update public.partner_program_settings set pay_day = p_day where id;
end $$;

revoke all on function public.my_partner_account(), public.save_my_partner_profile(text, text),
  public.set_my_partner_avatar(text),
  public.save_my_partner_payout_account(text, text, text, text, text, text, text, text),
  public.platform_partner_payouts(),
  public.platform_register_partner_payout(uuid, text, bigint, date, text),
  public.platform_undo_partner_payout(uuid), public.platform_set_partner_pay_day(integer)
  from public, anon;
grant execute on function public.my_partner_account(), public.save_my_partner_profile(text, text),
  public.set_my_partner_avatar(text),
  public.save_my_partner_payout_account(text, text, text, text, text, text, text, text),
  public.platform_partner_payouts(),
  public.platform_register_partner_payout(uuid, text, bigint, date, text),
  public.platform_undo_partner_payout(uuid), public.platform_set_partner_pay_day(integer)
  to authenticated, service_role;

-- Fotos dos parceiros: a tela envia já recortada em 400 x 400. Cada um grava só na própria pasta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-avatars', 'partner-avatars', true, 1048576, '{image/jpeg}')
on conflict (id) do nothing;
create policy "Parceiro vê os arquivos da própria foto" on storage.objects for select to authenticated
  using (bucket_id = 'partner-avatars' and split_part(name, '/', 1) = auth.uid()::text);
create policy "Parceiro ativo envia a própria foto" on storage.objects for insert to authenticated
  with check (bucket_id = 'partner-avatars' and split_part(name, '/', 1) = auth.uid()::text
    and exists (select 1 from public.partners p where p.user_id = auth.uid() and p.active));
create policy "Parceiro apaga a própria foto" on storage.objects for delete to authenticated
  using (bucket_id = 'partner-avatars' and split_part(name, '/', 1) = auth.uid()::text);

-- Capa dos materiais que não são imagem (PDF, link).
alter table public.partner_kit_items
  add column cover_url text constraint partner_kit_cover
    check (cover_url is null or (cover_url ~ '^https://' and length(cover_url) <= 2048));
update public.partner_kit_items
   set cover_url = 'https://www.shopconect.com.br/shopconect/kit/capa-apresentacao.png'
 where kind = 'material' and title ilike 'Apresentação Shopconect%';
update public.partner_kit_items
   set cover_url = 'https://www.shopconect.com.br/shopconect/kit/capa-simulador.png'
 where kind = 'material' and title ilike 'Simulador de plano%';

commit;
