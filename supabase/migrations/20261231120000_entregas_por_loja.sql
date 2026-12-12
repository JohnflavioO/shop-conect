-- Entregas por loja (PR Entregas 1).
-- Cada loja configura sozinha: retirada na loja e entrega própria (motoboy) por zonas de CEP.
-- Nada global: loja sem método ativo não finaliza venda. Transportadoras por loja (Melhor Envio
-- do próprio lojista) entram no PR Entregas 2; até lá só a Bewê cota pela conta antiga.
--
-- Acesso: só o servidor (service_role). O painel fala com estas tabelas por /api/admin/entregas,
-- que confere se quem pede é dono/admin da loja. Cliente e visitante não leem nem gravam.
begin;

-- Configuração da loja: origem, fuso, preparo, pacote padrão e exigências da retirada.
create table public.store_shipping_settings (
  store_id uuid primary key references public.stores(id) on delete cascade,
  origin_cep text check (origin_cep ~ '^[0-9]{8}$'),
  timezone text not null default 'America/Sao_Paulo' check (length(timezone) between 3 and 64),
  prep_days integer not null default 0 check (prep_days between 0 and 60),
  pkg_weight_kg numeric(8,3) check (pkg_weight_kg > 0 and pkg_weight_kg <= 100),
  pkg_height_cm numeric(6,1) check (pkg_height_cm > 0 and pkg_height_cm <= 200),
  pkg_width_cm numeric(6,1) check (pkg_width_cm > 0 and pkg_width_cm <= 200),
  pkg_length_cm numeric(6,1) check (pkg_length_cm > 0 and pkg_length_cm <= 200),
  pickup_require_cpf boolean not null default false,
  pickup_require_plate boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Métodos da loja (um de cada tipo). Transportadoras entram no PR Entregas 2.
create table public.store_shipping_methods (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('pickup', 'local_delivery')),
  enabled boolean not null default false,
  name text not null check (length(btrim(name)) between 1 and 60),
  extra_prep_days integer not null default 0 check (extra_prep_days between 0 and 60),
  price_adjust_pct numeric(5,2) not null default 0 check (price_adjust_pct between -100 and 300),
  free_above numeric(12,2) check (free_above > 0),
  pickup_address text check (length(pickup_address) <= 300),
  pickup_hours text check (length(pickup_hours) <= 200),
  pickup_instructions text check (length(pickup_instructions) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint store_shipping_methods_one_per_kind unique (store_id, kind),
  -- Endereço da retirada é exigido pelo painel ao ativar (a semente da Bewê pode nascer sem ele).
  constraint store_shipping_methods_id_store unique (id, store_id)
);

-- Zonas da entrega própria. A FK composta garante que a zona é de um método da MESMA loja.
create table public.store_delivery_zones (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  method_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 60),
  cep_start text not null check (cep_start ~ '^[0-9]{8}$'),
  cep_end text not null check (cep_end ~ '^[0-9]{8}$'),
  price numeric(12,2) not null check (price >= 0),
  delivery_mode text not null check (delivery_mode in ('same_day', 'next_day', 'days')),
  delivery_days integer check (delivery_days between 1 and 60),
  min_order numeric(12,2) check (min_order > 0),
  free_above numeric(12,2) check (free_above > 0),
  -- 0 = domingo ... 6 = sábado (fuso da loja).
  weekdays smallint[] not null default '{1,2,3,4,5}',
  cutoff time,
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint store_delivery_zones_method_same_store foreign key (method_id, store_id)
    references public.store_shipping_methods(id, store_id) on delete cascade,
  constraint store_delivery_zones_range check (cep_start <= cep_end),
  constraint store_delivery_zones_days check ((delivery_mode = 'days') = (delivery_days is not null)),
  constraint store_delivery_zones_weekdays check (
    cardinality(weekdays) between 1 and 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[])
);
create index store_delivery_zones_store_idx on public.store_delivery_zones (store_id, cep_start);

-- Zonas ativas da mesma loja não se sobrepõem (sem regra escondida na cotação).
create function public.store_delivery_zones_no_overlap() returns trigger
    language plpgsql
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not new.active then return new; end if;
  perform pg_advisory_xact_lock(hashtext('delivery_zones:' || new.store_id::text));
  if exists (
    select 1 from public.store_delivery_zones z
     where z.store_id = new.store_id and z.active and z.id <> new.id
       and z.cep_start <= new.cep_end and new.cep_start <= z.cep_end
  ) then
    raise exception 'DELIVERY_ZONE_OVERLAP' using errcode = '23P01';
  end if;
  return new;
end;
$$;
create trigger store_delivery_zones_no_overlap
  before insert or update on public.store_delivery_zones
  for each row execute function public.store_delivery_zones_no_overlap();

-- Histórico de quem mudou entregas (sem dados de cliente).
create table public.store_shipping_audit (
  id bigserial primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('settings_saved', 'pickup_saved', 'local_saved', 'seeded')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Salva a entrega própria e TODAS as zonas de uma vez (troca a lista inteira). Se alguma zona
-- se sobrepõe a outra, nada é gravado.
create function public.store_shipping_save_local(
  p_store uuid, p_enabled boolean, p_name text, p_extra_prep_days integer, p_free_above numeric,
  p_zones jsonb, p_actor uuid
) returns uuid
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_method uuid;
  v_zone jsonb;
  v_pos integer := 0;
begin
  insert into public.store_shipping_methods (store_id, kind, enabled, name, extra_prep_days,
    free_above, updated_by)
  values (p_store, 'local_delivery', p_enabled, p_name, p_extra_prep_days, p_free_above, p_actor)
  on conflict (store_id, kind) do update
     set enabled = excluded.enabled, name = excluded.name,
         extra_prep_days = excluded.extra_prep_days, free_above = excluded.free_above,
         updated_by = p_actor, updated_at = now()
  returning id into v_method;
  delete from public.store_delivery_zones where store_id = p_store and method_id = v_method;
  for v_zone in select * from jsonb_array_elements(coalesce(p_zones, '[]'::jsonb)) loop
    insert into public.store_delivery_zones (store_id, method_id, name, cep_start, cep_end, price,
      delivery_mode, delivery_days, min_order, free_above, weekdays, cutoff, active, position)
    values (p_store, v_method, v_zone->>'name', v_zone->>'cep_start', v_zone->>'cep_end',
      (v_zone->>'price')::numeric, v_zone->>'delivery_mode',
      nullif(v_zone->>'delivery_days', '')::integer,
      nullif(v_zone->>'min_order', '')::numeric, nullif(v_zone->>'free_above', '')::numeric,
      array(select jsonb_array_elements_text(v_zone->'weekdays')::smallint),
      nullif(v_zone->>'cutoff', '')::time, coalesce((v_zone->>'active')::boolean, true), v_pos);
    v_pos := v_pos + 1;
  end loop;
  insert into public.store_shipping_audit (store_id, actor_id, action, detail)
  values (p_store, p_actor, 'local_saved',
    jsonb_build_object('enabled', p_enabled, 'zones', jsonb_array_length(coalesce(p_zones, '[]'::jsonb))));
  return v_method;
end;
$$;

-- Pedido: cópia congelada do frete escolhido (mudar a configuração depois não muda o pedido).
alter table public.orders
  add column shipping_snapshot jsonb,
  add column shipping_method_id uuid references public.store_shipping_methods(id) on delete set null;

-- Retirada: o nome continua obrigatório; CPF e placa passam a depender da loja. Se vierem,
-- precisam ser válidos. Pedidos antigos (com os três preenchidos) continuam válidos.
alter table public.orders drop constraint orders_pickup_authorization_complete;
alter table public.orders add constraint orders_pickup_authorization_complete check (
  shipping_provider is distinct from 'pickup'
  or (
    nullif(btrim(pickup_contact_name), '') is not null
    and (pickup_contact_cpf is null or pickup_contact_cpf ~ '^[0-9]{11}$')
    and (pickup_vehicle_plate is null
      or pickup_vehicle_plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$|^[A-Z]{3}[0-9]{4}$')
  )
);

-- Cotação: reaproveita resultado igual por 10 min e limita chamadas por loja/cliente, para
-- ninguém esgotar a conta da transportadora cotando sem parar.
create table public.shipping_quote_cache (
  key text primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  payload jsonb not null,
  expires_at timestamptz not null
);
create table public.shipping_quote_hits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
create function public.shipping_quote_allow(p_key text, p_limit integer, p_window_seconds integer)
    returns boolean
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare
  v_hits integer;
begin
  insert into public.shipping_quote_hits as h (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
     set hits = case when h.window_start < now() - make_interval(secs => p_window_seconds)
                     then 1 else h.hits + 1 end,
         window_start = case when h.window_start < now() - make_interval(secs => p_window_seconds)
                     then now() else h.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

-- Acesso: ninguém além do servidor.
alter table public.store_shipping_settings enable row level security;
alter table public.store_shipping_methods enable row level security;
alter table public.store_delivery_zones enable row level security;
alter table public.store_shipping_audit enable row level security;
alter table public.shipping_quote_cache enable row level security;
alter table public.shipping_quote_hits enable row level security;
revoke all on public.store_shipping_settings, public.store_shipping_methods,
  public.store_delivery_zones, public.store_shipping_audit, public.shipping_quote_cache,
  public.shipping_quote_hits from public, anon, authenticated;
grant all on public.store_shipping_settings, public.store_shipping_methods,
  public.store_delivery_zones, public.store_shipping_audit, public.shipping_quote_cache,
  public.shipping_quote_hits to service_role;
grant usage on sequence public.store_shipping_audit_id_seq to service_role;
revoke all on function public.store_shipping_save_local(uuid, boolean, text, integer, numeric, jsonb, uuid)
  from public, anon, authenticated;
revoke all on function public.shipping_quote_allow(text, integer, integer) from public, anon, authenticated;
grant execute on function public.store_shipping_save_local(uuid, boolean, text, integer, numeric, jsonb, uuid)
  to service_role;
grant execute on function public.shipping_quote_allow(text, integer, integer) to service_role;

commit;
