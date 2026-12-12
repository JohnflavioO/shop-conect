-- Recursos por plano e liberações por loja.
-- - plans.allow_comparison: "Comparação de produtos" na matriz de recursos dos planos.
--   Nasce ligada só no Venda+.
-- - store_feature_grants: liberação explícita de um recurso para uma loja, com motivo, quem
--   liberou, quando e validade. Vale para comparação, Clube e templates. Fica visível na ficha
--   da loja na Central e pode ser revogada (a linha não é apagada: fica o histórico).
-- - store_features(loja): plano OU liberação ativa. Sem nenhuma condição por nome ou ID de loja.
-- - Bewê (no Essencial): recebe liberação explícita de comparação e Clube como loja vitrine.
begin;

alter table public.plans add column allow_comparison boolean not null default false;
comment on column public.plans.allow_comparison is 'O plano inclui a comparação de produtos na vitrine.';
update public.plans set allow_comparison = true where lower(btrim(name)) = 'venda+';

create table public.store_feature_grants (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  feature text not null check (feature in ('comparison', 'loyalty', 'templates')),
  reason text not null check (length(btrim(reason)) between 3 and 300),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  constraint store_feature_grants_expiry check (expires_at is null or expires_at > granted_at)
);
-- Uma liberação ativa (não revogada) por loja e recurso.
create unique index store_feature_grants_active
  on public.store_feature_grants (store_id, feature) where revoked_at is null;

alter table public.store_feature_grants enable row level security;
create policy "platform admins read grants" on public.store_feature_grants
  for select to authenticated using (public.is_platform_admin());
revoke all on public.store_feature_grants from public, anon, authenticated;
grant select on public.store_feature_grants to authenticated;
grant all on public.store_feature_grants to service_role;

create function public.store_feature_granted(p_store uuid, p_feature text) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select exists (
    select 1 from public.store_feature_grants g
     where g.store_id = p_store and g.feature = p_feature and g.revoked_at is null
       and (g.expires_at is null or g.expires_at > now())
  )
$$;
revoke all on function public.store_feature_granted(uuid, text) from public;
grant execute on function public.store_feature_granted(uuid, text) to anon, authenticated, service_role;

-- Muda o formato do retorno (nova coluna): recria a função.
drop function public.store_features(uuid);
create function public.store_features(p_store uuid)
    returns table(templates boolean, loyalty boolean, template text, comparison boolean)
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  with f as (
    select s.id, s.template,
           coalesce(p.allow_templates, false) or public.store_feature_granted(s.id, 'templates') as templates,
           coalesce(p.allow_loyalty, false) or public.store_feature_granted(s.id, 'loyalty') as loyalty,
           coalesce(p.allow_comparison, false) or public.store_feature_granted(s.id, 'comparison') as comparison
      from public.stores s
      left join public.store_subscriptions sub on sub.store_id = s.id
      left join public.plans p on p.id = sub.plan_id
     where s.id = p_store
  )
  select templates, loyalty, case when templates then template else 'classico' end, comparison from f
$$;
revoke all on function public.store_features(uuid) from public;
grant execute on function public.store_features(uuid) to anon, authenticated, service_role;

-- Clube continua lendo de store_features (agora com as liberações).
create or replace function public.store_has_loyalty(p_store uuid) returns boolean
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$ select coalesce((select f.loyalty from public.store_features(p_store) f), false) $$;
revoke all on function public.store_has_loyalty(uuid) from public;
grant execute on function public.store_has_loyalty(uuid) to anon, authenticated, service_role;

-- Central: liberar e revogar (só administrador da plataforma; quem fez fica registrado).
create function public.platform_grant_feature(
  p_store uuid, p_feature text, p_reason text, p_expires_at timestamptz default null
) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_id uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma.' using errcode = '42501';
  end if;
  update public.store_feature_grants
     set revoked_at = now(), revoked_by = auth.uid()
   where store_id = p_store and feature = p_feature and revoked_at is null;
  insert into public.store_feature_grants (store_id, feature, reason, granted_by, expires_at)
  values (p_store, p_feature, btrim(p_reason), auth.uid(), p_expires_at)
  returning id into v_id;
  return v_id;
end $$;

create function public.platform_revoke_feature(p_grant uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma.' using errcode = '42501';
  end if;
  update public.store_feature_grants
     set revoked_at = now(), revoked_by = auth.uid()
   where id = p_grant and revoked_at is null;
end $$;
revoke all on function public.platform_grant_feature(uuid, text, text, timestamptz) from public, anon;
revoke all on function public.platform_revoke_feature(uuid) from public, anon;
grant execute on function public.platform_grant_feature(uuid, text, text, timestamptz) to authenticated, service_role;
grant execute on function public.platform_revoke_feature(uuid) to authenticated, service_role;

-- Bewê: liberação explícita e visível (loja vitrine da plataforma), não exceção no código.
insert into public.store_feature_grants (store_id, feature, reason)
select '00000000-0000-4000-8000-000000000001', f, 'Loja vitrine da plataforma (liberação inicial)'
  from unnest(array['comparison', 'loyalty']) f
 where exists (select 1 from public.stores where id = '00000000-0000-4000-8000-000000000001')
on conflict do nothing;

commit;
