-- Suporte por plano, editado na Central e mostrado no comparativo da landing.
begin;
alter table public.plans
  add column support_ai boolean not null default true,
  add column support_human_chat boolean not null default false;
comment on column public.plans.support_ai is 'Suporte com IA no chat.';
comment on column public.plans.support_human_chat is 'Suporte humano no chat.';
update public.plans set support_human_chat = true where lower(btrim(name)) = 'venda+';
commit;
