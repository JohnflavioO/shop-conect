-- Suporte por webchat no painel do lojista (atendido pela Shopconect no TendiDesk).
--
-- 1) Liberação explícita de "Suporte humano no chat" por loja, no mesmo registro das outras
--    liberações (quem, quando, motivo, validade, revogação).
-- 2) Configuração do chat na Central (uma linha só): ligado, modo de teste, chave pública do
--    widget do TendiDesk validada, estado da conexão e o canal assíncrono.
--    Sem campo de script: o script vem sempre de https://tendidesk.com.br/webchat.js.
--    O segredo de assinatura fica só na variável TENDIDESK_WEBCHAT_SECRET da Vercel.

alter table public.store_feature_grants drop constraint store_feature_grants_feature_check;
alter table public.store_feature_grants add constraint store_feature_grants_feature_check
  check (feature in ('comparison', 'loyalty', 'templates', 'support_human_chat'));

create table public.support_chat_settings (
  id boolean primary key default true constraint support_chat_settings_single check (id),
  enabled boolean not null default false,
  -- Modo de teste: o chat só aparece para lojas internas (stores.internal).
  test_mode boolean not null default true,
  widget_public_key text constraint support_chat_settings_key check (widget_public_key ~ '^[0-9a-f]{32}$'),
  connection_status text not null default 'unverified'
    constraint support_chat_settings_status check (connection_status in ('unverified', 'ok', 'error')),
  connection_checked_at timestamptz,
  connection_error text constraint support_chat_settings_error check (length(connection_error) <= 300),
  async_channel text not null default 'Registramos a sua dúvida. A equipe da Shopconect responde por e-mail em suporte@shopconect.com.br, em até 1 dia útil.'
    constraint support_chat_settings_async check (length(btrim(async_channel)) between 10 and 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.support_chat_settings (id) values (true);

alter table public.support_chat_settings enable row level security;
create policy "platform admins read support chat" on public.support_chat_settings
  for select to authenticated using (public.is_platform_admin());
revoke all on public.support_chat_settings from public, anon, authenticated;
grant select on public.support_chat_settings to authenticated;
grant all on public.support_chat_settings to service_role;
