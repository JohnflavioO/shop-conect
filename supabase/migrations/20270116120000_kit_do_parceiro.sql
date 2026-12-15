-- Kit do parceiro: a Shopconect publica na Central materiais (artes, apresentação), mensagens
-- prontas (com {link} e {parceiro}) e o roteiro de venda; o parceiro vê na aba Kit de vendas.
-- Funil do link: cliques no link e aberturas do cadastro (um por visitante), mais as lojas criadas.
begin;

create table public.partner_kit_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null constraint partner_kit_kind check (kind in ('material', 'message', 'pitch')),
  title text not null constraint partner_kit_title check (length(btrim(title)) between 2 and 120),
  body text not null default '' constraint partner_kit_body check (length(body) <= 4000),
  channel text constraint partner_kit_channel check (channel is null or channel in ('whatsapp', 'instagram', 'email')),
  file_url text constraint partner_kit_file check (file_url is null or (file_url ~ '^https://' and length(file_url) <= 2048)),
  sort_order integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_kit_items enable row level security;
create policy "Super admin lê o kit" on public.partner_kit_items for select to authenticated
  using (public.is_platform_admin());
create policy "Parceiro ativo lê o kit publicado" on public.partner_kit_items for select to authenticated
  using (published and exists (select 1 from public.partners p where p.user_id = auth.uid() and p.active));
revoke all on table public.partner_kit_items from anon, authenticated;
grant select on table public.partner_kit_items to authenticated;
grant all on table public.partner_kit_items to service_role;

-- Arquivos do kit (artes e PDF): públicos para baixar, gravados só pelo servidor.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-kit', 'partner-kit', true, 3145728, '{image/jpeg,image/png,image/webp,application/pdf}')
on conflict (id) do nothing;
create policy "Público baixa arquivos do kit do parceiro" on storage.objects for select to anon, authenticated
  using (bucket_id = 'partner-kit');

create table public.partner_referral_events (
  id bigserial primary key,
  partner_id uuid not null references public.partners(id) on delete cascade,
  kind text not null constraint partner_referral_kind check (kind in ('click', 'signup')),
  visitor uuid not null,
  created_at timestamptz not null default now(),
  unique (partner_id, kind, visitor)
);
create index partner_referral_events_created_idx on public.partner_referral_events (created_at);
alter table public.partner_referral_events enable row level security;
create policy "Super admin lê o funil" on public.partner_referral_events for select to authenticated
  using (public.is_platform_admin());
revoke all on table public.partner_referral_events from anon, authenticated;
grant select on table public.partner_referral_events to authenticated;
grant all on table public.partner_referral_events to service_role;

-- Registro do funil (visitante sem login). Código inválido é ignorado; o mesmo visitante conta uma
-- vez por etapa. Trava contra abuso: até 3.000 registros por hora na plataforma.
create function public.track_referral(p_code text, p_kind text, p_visitor uuid) returns void
    language plpgsql security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v_partner uuid;
begin
  if p_kind not in ('click', 'signup') or p_visitor is null then return; end if;
  select id into v_partner from public.partners where code = lower(btrim(coalesce(p_code, ''))) and active;
  if v_partner is null then return; end if;
  if (select count(*) from public.partner_referral_events where created_at > now() - interval '1 hour') >= 3000 then
    return;
  end if;
  insert into public.partner_referral_events (partner_id, kind, visitor)
  values (v_partner, p_kind, p_visitor)
  on conflict do nothing;
end $$;
revoke all on function public.track_referral(text, text, uuid) from public;
grant execute on function public.track_referral(text, text, uuid) to anon, authenticated, service_role;

-- Funil de um parceiro: desde p_since (null = desde sempre).
create function public.partner_funnel(p_partner uuid, p_since timestamptz) returns jsonb
    language sql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
  select jsonb_build_object(
    'clicks', (select count(*) from public.partner_referral_events
                where partner_id = p_partner and kind = 'click' and (p_since is null or created_at >= p_since)),
    'signups', (select count(*) from public.partner_referral_events
                 where partner_id = p_partner and kind = 'signup' and (p_since is null or created_at >= p_since)),
    'stores', (select count(*) from public.store_partner_links
                where partner_id = p_partner and linked_by is null and (p_since is null or linked_at >= p_since))
  )
$$;
revoke all on function public.partner_funnel(uuid, timestamptz) from public, anon, authenticated;

create function public.my_partner_funnel() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
declare v uuid;
begin
  select id into v from public.partners where user_id = auth.uid() and active;
  if v is null then return null; end if;
  return jsonb_build_object('last_30_days', public.partner_funnel(v, now() - interval '30 days'),
                            'total', public.partner_funnel(v, null));
end $$;
revoke all on function public.my_partner_funnel() from public, anon;
grant execute on function public.my_partner_funnel() to authenticated, service_role;

-- Central: funil de 30 dias de cada parceiro.
create function public.platform_partner_funnels() returns jsonb
    language plpgsql stable security definer
    set search_path to 'pg_catalog', 'public'
    as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Acesso restrito ao administrador da plataforma' using errcode = '42501';
  end if;
  return coalesce((select jsonb_object_agg(p.id, public.partner_funnel(p.id, now() - interval '30 days'))
                     from public.partners p), '{}'::jsonb);
end $$;
revoke all on function public.platform_partner_funnels() from public, anon;
grant execute on function public.platform_partner_funnels() to authenticated, service_role;

-- Conteúdo inicial (publicado). Edite ou despublique na Central > Kit do parceiro.
insert into public.partner_kit_items (kind, title, body, channel, sort_order, published) values
('message', 'Primeira abordagem', 'Oi! Tudo bem? Vi que você vende pelo Instagram/WhatsApp e queria te mostrar a Shopconect: com ela você tem uma loja virtual própria, com catálogo, carrinho e pedidos organizados num painel, sem pagar comissão por venda. Dá para testar grátis, sem cartão no cadastro:
{link}
Se quiser, te ajudo a montar. 😉', 'whatsapp', 10, true),
('message', 'Para quem já vende em marketplace', 'Oi! Você paga comissão em cada venda no marketplace, né? Na Shopconect você tem a sua loja própria e paga só o plano: as vendas são suas, sem taxa por venda. Teste grátis aqui:
{link}', 'whatsapp', 20, true),
('message', 'Retomar contato', 'Oi! Passando para saber se conseguiu olhar a Shopconect. Se tiver qualquer dúvida para montar sua loja, me chama que eu te ajudo. O link para começar o teste grátis é este:
{link}', 'whatsapp', 30, true),
('message', 'Legenda para post ou story', 'Quer vender além do direct? 🛍️ Com a Shopconect você tem sua loja virtual própria, com endereço, catálogo e pedidos organizados, sem comissão por venda. Teste grátis pelo link: {link}', 'instagram', 40, true),
('pitch', 'Por que a Shopconect', '• Loja própria, com endereço da marca (domínio próprio).
• Sem comissão por venda: o lojista paga só o plano.
• Catálogo com fotos, variações e estoque; pedidos organizados num painel.
• Teste grátis, sem cartão no cadastro, e sem fidelidade: cancela quando quiser.
• Ideal para quem hoje vende pelo Instagram e WhatsApp e perde pedidos no direct.', null, 10, true),
('pitch', 'Respostas para dúvidas comuns', '"Já vendo pelo Instagram, preciso de loja?" A loja organiza catálogo e pedidos e deixa o cliente comprar sozinho, a qualquer hora, sem depender de resposta no direct.

"É caro?" O lojista paga só o plano, sem taxa por venda. Dá para testar grátis antes.

"Não sei mexer com site." O painel é simples e tem guia passo a passo. Também existe a opção de implantação, em que a equipe monta a loja.

"E se eu não gostar?" Não tem fidelidade: cancela quando quiser.', null, 20, true);

commit;
