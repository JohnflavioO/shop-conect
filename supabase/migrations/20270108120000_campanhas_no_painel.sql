-- Campanhas no painel do lojista: banner cadastrado na Central pelo super admin.
-- O servidor escolhe a campanha pela loja da sessão (plano e situação atuais); o navegador não
-- manda nada disso. Impressões, cliques e fechamentos ficam registrados por campanha, loja e plano.
-- Só o super admin lê a configuração; o lojista nunca lê estas tabelas direto (só pela rota).
begin;

create table public.panel_campaigns (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'draft'
    constraint panel_campaigns_status check (status in ('draft', 'published', 'paused')),
  title text not null default ''
    constraint panel_campaigns_title check (length(title) <= 60),
  body text not null default ''
    constraint panel_campaigns_body check (length(body) <= 140),
  cta_label text not null default ''
    constraint panel_campaigns_cta check (length(cta_label) <= 24),
  link text not null default ''
    constraint panel_campaigns_link check (length(link) <= 300),
  image_url text,
  image_alt text not null default ''
    constraint panel_campaigns_alt check (length(image_alt) <= 140),
  plan_ids uuid[] not null default '{}',
  store_statuses text[] not null default '{}'
    constraint panel_campaigns_statuses check (store_statuses <@ array['teste', 'ativa', 'suspensa']),
  starts_at timestamptz,
  ends_at timestamptz,
  priority integer not null default 0 constraint panel_campaigns_priority check (priority between 0 and 1000),
  dismissible boolean not null default true,
  max_impressions_per_store integer
    constraint panel_campaigns_max check (max_impressions_per_store is null or max_impressions_per_store between 1 and 10000),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Publicada só completa: o banco recusa mesmo se a rota falhar em validar.
  constraint panel_campaigns_complete check (
    status <> 'published' or (
      length(btrim(title)) > 0 and length(btrim(body)) > 0 and length(btrim(cta_label)) > 0
      and length(btrim(link)) > 0 and image_url is not null and length(btrim(image_alt)) > 0
      and cardinality(plan_ids) > 0 and cardinality(store_statuses) > 0
      and starts_at is not null and ends_at is not null and ends_at > starts_at
    )
  )
);
create index panel_campaigns_live_idx on public.panel_campaigns (status, ends_at);

alter table public.panel_campaigns enable row level security;
create policy "Super admin lê campanhas" on public.panel_campaigns for select to authenticated
  using (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));
revoke all on public.panel_campaigns from anon;
revoke insert, update, delete on public.panel_campaigns from authenticated;
grant select on public.panel_campaigns to authenticated;
grant all on public.panel_campaigns to service_role;

create table public.panel_campaign_events (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.panel_campaigns(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  plan_id uuid,
  kind text not null constraint panel_campaign_events_kind check (kind in ('impression', 'click', 'dismiss')),
  created_at timestamptz not null default now()
);
create index panel_campaign_events_lookup_idx on public.panel_campaign_events (campaign_id, store_id, kind);
-- Um fechamento por loja e campanha: depois disso ela não volta.
create unique index panel_campaign_events_one_dismiss on public.panel_campaign_events (campaign_id, store_id)
  where kind = 'dismiss';

alter table public.panel_campaign_events enable row level security;
create policy "Super admin lê eventos de campanha" on public.panel_campaign_events for select to authenticated
  using (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));
revoke all on public.panel_campaign_events from anon;
revoke insert, update, delete on public.panel_campaign_events from authenticated;
grant select on public.panel_campaign_events to authenticated;
grant all on public.panel_campaign_events to service_role;

-- Imagens das campanhas: públicas para leitura, gravadas só pelo servidor (chave de serviço).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('panel-campaigns', 'panel-campaigns', true, 512000, '{image/jpeg,image/png,image/webp}')
on conflict (id) do nothing;
create policy "Público vê imagens de campanha" on storage.objects for select to anon, authenticated
  using (bucket_id = 'panel-campaigns');

commit;
