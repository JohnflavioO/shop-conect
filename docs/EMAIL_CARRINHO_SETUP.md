# E-mail automático de carrinho abandonado: configuração

O que faz: de hora em hora, o Supabase chama `POST /api/public/carrinho-abandonado-email`.
A rota manda um e-mail (pelo Resend) para cada cliente com conta que deixou itens no carrinho
há 3 horas ou mais (até 7 dias), nas lojas que ligaram a opção em **Carrinhos abandonados**.
Um e-mail por carrinho; o e-mail tem o link "Não quero mais receber estes lembretes".

Sem as variáveis abaixo, a rota responde 503 e nada é enviado.

## 1. Conta no Resend e domínio

O domínio `shopconect.com.br` já está verificado no Resend (é o mesmo dos e-mails de conta).
Só falta uma chave própria para o site:

1. Resend → **API Keys → Create API Key**.
2. Nome: `shopconect-site`; permissão **Sending access**; domínio `shopconect.com.br`.
3. Copie a chave (ela aparece uma vez só).

Use uma chave nova, separada da que o Supabase usa no SMTP: assim dá para trocar uma sem
derrubar a outra.

## 2. Segredo do agendamento (CRON_SECRET)

Gere no PowerShell do seu computador (não mande print da saída):

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | % { $_.ToString('x2') })
```

O mesmo valor vai no Vercel (passo 3) e no Vault do Supabase (passo 4).

## 3. Variáveis no Vercel

Projeto → **Settings → Environment Variables**, ambiente **Production**:

| Nome | Valor |
| --- | --- |
| `RESEND_API_KEY` | a chave do Resend |
| `CRON_SECRET` | o valor gerado no passo 2 |
| `EMAIL_FROM` | opcional; padrão `nao-responda@shopconect.com.br` |

Depois, faça um novo deploy (Deployments → ⋯ → Redeploy) para as variáveis valerem.

## 4. Agendamento no Supabase

1. **Integrations → Vault → Add new secret**: nome `shopconect_cron_secret`, valor = o do passo 2.
2. **SQL Editor**, rode:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'email-carrinho-abandonado',
  '5 * * * *',
  $$
  select net.http_post(
    url := 'https://www.shopconect.com.br/api/public/carrinho-abandonado-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                     where name = 'shopconect_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
```

Conferir se está rodando: `select * from cron.job_run_details order by start_time desc limit 5;`
e a resposta da chamada: `select status_code, content from net._http_response order by created desc limit 5;`
(200 com `{"sent":…}` = ok; 401 = segredo diferente do Vercel; 503 = falta variável no Vercel).

Parar: `select cron.unschedule('email-carrinho-abandonado');`

## 5. Ligar na loja

Painel da loja → **Marketing → Carrinhos abandonados → E-mail automático → Ligado**.
