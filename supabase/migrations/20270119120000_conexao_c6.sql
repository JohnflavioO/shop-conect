-- C6 Bank (Pix direto na conta PJ do lojista): a loja pode guardar a conexão com o C6.
-- Por enquanto só a conexão; o checkout ainda não vende pelo C6 (vem com a cobrança Pix).
begin;

alter table public.store_payment_connections drop constraint store_payment_connections_provider;
alter table public.store_payment_connections add constraint store_payment_connections_provider
  check (provider in ('infinitepay', 'mercadopago', 'pagarme', 'c6'));

commit;
