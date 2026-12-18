-- Central: o Super admin pode apagar do histórico uma liberação já revogada ou vencida.
-- Liberação ativa não se apaga (precisa revogar antes).
begin;

create function public.platform_delete_feature_grant(p_grant uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma.' using errcode = '42501';
  end if;
  delete from public.store_feature_grants
   where id = p_grant
     and (revoked_at is not null or (expires_at is not null and expires_at <= now()));
  if not found then
    raise exception 'Só dá para apagar liberação revogada ou vencida.' using errcode = '22023';
  end if;
end $$;
revoke all on function public.platform_delete_feature_grant(uuid) from public, anon;
grant execute on function public.platform_delete_feature_grant(uuid) to authenticated, service_role;

commit;
