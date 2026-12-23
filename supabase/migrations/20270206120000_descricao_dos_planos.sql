-- Descrição dos planos (tela de criar loja) com o que cada um entrega hoje.
-- Só troca o texto antigo: se a Shopconect já escreveu outro na Central, fica o dela.
begin;

update public.plans
   set description = 'Para começar a vender com loja própria: catálogo, cupons, retirada na loja, domínio próprio e desempenho básico.'
 where lower(btrim(name)) = 'essencial'
   and description = 'Para começar a vender com loja própria: catálogo, cupons, retirada na loja e domínio próprio.';
update public.plans
   set description = 'Para quem já vende e quer crescer: mais produtos, 3 templates, comparação de produtos, Financeiro e desempenho completo.'
 where lower(btrim(name)) = 'venda+'
   and description = 'Para quem já vende e quer crescer: mais produtos e escolha do template da vitrine.';

commit;
