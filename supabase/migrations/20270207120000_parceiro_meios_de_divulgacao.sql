-- "Seja um parceiro": o pedido passa a dizer onde a pessoa vai divulgar, o perfil ou site, o que ela
-- faz, quantos lojistas já atende e o aceite das regras de divulgação. Depende da migration
-- 20270113120000_pedidos_de_parceria. Os parâmetros novos são opcionais no banco para o formulário
-- antigo continuar funcionando até o site novo entrar no ar.
begin;

alter table public.partner_applications
  add column channels text[] not null default '{}'
    constraint partner_applications_channels check (channels <@ array[
      'instagram', 'tiktok', 'youtube', 'facebook', 'whatsapp', 'site', 'anuncios',
      'eventos', 'visitas', 'clientes', 'outro']::text[]),
  add column channel_other text
    constraint partner_applications_channel_other check (channel_other is null or length(channel_other) <= 120),
  add column profile text
    constraint partner_applications_profile check (profile is null or length(profile) <= 300),
  add column occupation text
    constraint partner_applications_occupation check (occupation is null or occupation in (
      'agencia', 'designer_dev', 'criador', 'consultor_vendedor', 'contador', 'lojista', 'outro')),
  add column clients_range text
    constraint partner_applications_clients_range check (clients_range is null or clients_range in (
      'nenhum', '1a5', '6a20', 'mais20')),
  add column rules_accepted_at timestamptz;

drop function public.submit_partner_application(text, text, text, text, text);
create function public.submit_partner_application(
  p_name text, p_email text, p_phone text, p_city text default null, p_about text default null,
  p_channels text[] default null, p_channel_other text default null, p_profile text default null,
  p_occupation text default null, p_clients_range text default null, p_rules boolean default null
) returns boolean
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_channels text[] := '{}';
  v_other text := nullif(left(btrim(coalesce(p_channel_other, '')), 120), '');
  v_profile text := nullif(left(btrim(coalesce(p_profile, '')), 300), '');
begin
  if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'Informe seu nome.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Informe um e-mail válido.'; end if;
  if v_phone !~ '^[0-9]{10,13}$' then raise exception 'Informe um WhatsApp com DDD.'; end if;
  -- Formulário novo: sempre manda os meios de divulgação.
  if p_channels is not null then
    select coalesce(array_agg(distinct c), '{}') into v_channels from unnest(p_channels) c where c is not null;
    if cardinality(v_channels) = 0 then raise exception 'Marque onde você pretende divulgar.'; end if;
    if not v_channels <@ array['instagram', 'tiktok', 'youtube', 'facebook', 'whatsapp', 'site',
                               'anuncios', 'eventos', 'visitas', 'clientes', 'outro']::text[] then
      raise exception 'Meio de divulgação inválido.';
    end if;
    if 'outro' = any(v_channels) and v_other is null then
      raise exception 'Escreva qual é o outro meio de divulgação.';
    end if;
    if v_channels && array['instagram', 'tiktok', 'youtube', 'facebook', 'site']::text[] and v_profile is null then
      raise exception 'Informe seu perfil ou site.';
    end if;
    if p_occupation is null or p_occupation not in (
      'agencia', 'designer_dev', 'criador', 'consultor_vendedor', 'contador', 'lojista', 'outro') then
      raise exception 'Escolha o que melhor descreve você.';
    end if;
    if p_clients_range is null or p_clients_range not in ('nenhum', '1a5', '6a20', 'mais20') then
      raise exception 'Escolha quantos lojistas você atende.';
    end if;
    if p_rules is not true then raise exception 'Aceite as regras de divulgação.'; end if;
  end if;
  if exists (select 1 from public.partners where lower(email) = v_email) then
    raise exception 'Este e-mail já é de um parceiro. Entre em /parceiro.';
  end if;
  if exists (select 1 from public.partner_applications where lower(email) = v_email and status = 'pending') then
    return true;
  end if;
  if (select count(*) from public.partner_applications where created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos pedidos agora. Tente de novo em alguns minutos.';
  end if;
  insert into public.partner_applications (name, email, phone, city, about, channels, channel_other,
                                           profile, occupation, clients_range, rules_accepted_at)
  values (left(btrim(p_name), 120), v_email, v_phone,
          nullif(left(btrim(coalesce(p_city, '')), 120), ''),
          nullif(left(btrim(coalesce(p_about, '')), 1000), ''),
          v_channels,
          case when 'outro' = any(v_channels) then v_other end,
          case when p_channels is not null then v_profile end,
          case when p_channels is not null then p_occupation end,
          case when p_channels is not null then p_clients_range end,
          case when p_channels is not null then now() end);
  return true;
end;
$$;
revoke all on function public.submit_partner_application(
  text, text, text, text, text, text[], text, text, text, text, boolean) from public;
grant execute on function public.submit_partner_application(
  text, text, text, text, text, text[], text, text, text, text, boolean)
  to anon, authenticated, service_role;

commit;
