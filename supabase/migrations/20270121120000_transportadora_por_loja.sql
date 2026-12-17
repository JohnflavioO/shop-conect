-- Transportadora por loja: cada lojista conecta a PRÓPRIA conta (Melhor Envio agora; SuperFrete
-- depois). Sem conta global e sem reserva: loja sem conexão não cota transportadora.
-- Token só no servidor, criptografado (PAYMENT_CREDENTIALS_KEY, amarrado à conexão/loja/provedor);
-- a tela recebe só o final (…a3f9). Só dono/admin conecta, troca ou desconecta (rota do servidor).

create table public.store_carrier_connections (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  provider text not null check (provider in ('melhor_envio', 'superfrete')),
  environment text not null default 'production' check (environment in ('production', 'sandbox')),
  ciphertext text not null,
  iv text not null,
  tag text not null,
  key_version integer not null check (key_version >= 1),
  token_last4 text not null check (token_last4 ~ '^[A-Za-z0-9]{0,4}$'),
  account_label text check (char_length(account_label) <= 120),
  services text[] not null default '{}',
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (store_id, provider)
);

create table public.store_carrier_audit (
  id bigserial primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  provider text not null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('connected', 'replaced', 'disconnected', 'services_saved')),
  token_last4 text,
  created_at timestamptz not null default now()
);
create index store_carrier_audit_store on public.store_carrier_audit (store_id, created_at desc);

alter table public.store_carrier_connections enable row level security;
alter table public.store_carrier_audit enable row level security;
revoke all on public.store_carrier_connections, public.store_carrier_audit from public, anon, authenticated;
grant all on public.store_carrier_connections, public.store_carrier_audit to service_role;
grant usage on sequence public.store_carrier_audit_id_seq to service_role;
