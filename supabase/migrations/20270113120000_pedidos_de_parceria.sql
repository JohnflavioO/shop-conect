-- "Seja um parceiro": formulário público no site. O pedido fica na fila da Central, onde o super
-- admin aprova (vira parceiro, com convite por e-mail) ou recusa. Quem envia não lê nada de volta.
begin;

create table public.partner_applications (
  id uuid primary key default gen_random_uuid(),
  name text not null constraint partner_applications_name check (length(btrim(name)) between 2 and 120),
  email text not null constraint partner_applications_email check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text not null constraint partner_applications_phone check (phone ~ '^[0-9]{10,13}$'),
  city text constraint partner_applications_city check (city is null or length(city) <= 120),
  about text constraint partner_applications_about check (about is null or length(about) <= 1000),
  status text not null default 'pending'
    constraint partner_applications_status check (status in ('pending', 'approved', 'rejected')),
  partner_id uuid references public.partners(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
-- Um pedido em aberto por e-mail.
create unique index partner_applications_pending_email
  on public.partner_applications (lower(email)) where status = 'pending';
create index partner_applications_created_idx on public.partner_applications (created_at desc);

alter table public.partner_applications enable row level security;
create policy "Super admin lê pedidos de parceria" on public.partner_applications for select
  to authenticated using (public.is_platform_admin());
revoke all on table public.partner_applications from anon, authenticated;
grant select on table public.partner_applications to authenticated;
grant all on table public.partner_applications to service_role;

-- Envio do formulário (visitante sem login). Pedido repetido do mesmo e-mail em aberto não duplica.
-- Trava contra abuso: no máximo 30 pedidos novos por hora em toda a plataforma.
create function public.submit_partner_application(
  p_name text, p_email text, p_phone text, p_city text default null, p_about text default null
) returns boolean
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Informe seu nome.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Informe um e-mail válido.'; end if;
  if v_phone !~ '^[0-9]{10,13}$' then raise exception 'Informe um WhatsApp com DDD.'; end if;
  if exists (select 1 from public.partners where lower(email) = v_email) then
    raise exception 'Este e-mail já é de um parceiro. Entre em /parceiro.';
  end if;
  if exists (select 1 from public.partner_applications where lower(email) = v_email and status = 'pending') then
    return true;
  end if;
  if (select count(*) from public.partner_applications where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos pedidos agora. Tente de novo em alguns minutos.';
  end if;
  insert into public.partner_applications (name, email, phone, city, about)
  values (left(btrim(p_name), 120), v_email, v_phone,
          nullif(left(btrim(coalesce(p_city, '')), 120), ''),
          nullif(left(btrim(coalesce(p_about, '')), 1000), ''));
  return true;
end;
$$;
revoke all on function public.submit_partner_application(text, text, text, text, text) from public;
grant execute on function public.submit_partner_application(text, text, text, text, text)
  to anon, authenticated, service_role;

commit;
