-- Campanhas no painel: formato banner (4:1, na Visão geral) ou popup (4:5, ex.: 1080×1350).
-- O popup aparece no máximo 1 vez por dia (dia de Brasília) por loja, só na Visão geral; a regra do
-- dia fica no servidor, contada pelas impressões já registradas em panel_campaign_events.
begin;

alter table public.panel_campaigns
  add column if not exists format text not null default 'banner';

alter table public.panel_campaigns drop constraint if exists panel_campaigns_format;
alter table public.panel_campaigns
  add constraint panel_campaigns_format check (format in ('banner', 'popup'));

-- Consulta da última exibição do dia por loja e campanha.
create index if not exists panel_campaign_events_recent_idx
  on public.panel_campaign_events (store_id, campaign_id, created_at desc)
  where kind = 'impression';

commit;
