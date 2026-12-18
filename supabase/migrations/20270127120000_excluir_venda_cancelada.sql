-- Financeiro: excluir de vez uma venda ou orçamento já cancelado (o estoque já foi devolvido
-- no cancelamento). Venda concluída ou orçamento em aberto precisa ser cancelado antes.
begin;

create function public.admin_delete_manual_sale(p_id uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_store uuid := public.acting_store_id();
begin
  if auth.uid() is null or v_store is null or not public.can_manage_finance(v_store) then
    raise exception 'O Financeiro não está liberado para esta loja.' using errcode = '42501';
  end if;
  delete from public.manual_sales where id = p_id and store_id = v_store and status = 'cancelled';
  if not found then
    raise exception 'Só dá para excluir venda ou orçamento cancelado.' using errcode = '22023';
  end if;
end $$;
revoke all on function public.admin_delete_manual_sale(uuid) from public, anon;
grant execute on function public.admin_delete_manual_sale(uuid) to authenticated, service_role;

commit;
