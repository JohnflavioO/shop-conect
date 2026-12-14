# Modelos dos e-mails de conta (Supabase Auth)

Os e-mails de conta (confirmação de cadastro, nova senha, troca de e-mail) são enviados pelo
Supabase. Estes arquivos são os modelos com a marca Shopconect. Eles **não** são aplicados
sozinhos: cole cada um no painel do Supabase.

Onde colar: Supabase → **Authentication → Emails → Templates**.

| Modelo no Supabase | Assunto | Arquivo |
| --- | --- | --- |
| Confirm signup | Confirme seu e-mail | `confirmar-cadastro.html` |
| Reset password | Crie uma nova senha | `recuperar-senha.html` |
| Change email address | Confirme seu novo e-mail | `trocar-email.html` |
| Invite user | Seu convite da Shopconect | `convite.html` (texto próprio para parceiro de vendas) |
| Magic link | Seu link de acesso | `link-de-acesso.html` |

Configurações que os e-mails precisam (Authentication → **URL Configuration**):

- **Site URL:** `https://www.shopconect.com.br`
- **Redirect URLs:**
  - `https://*.shopconect.com.br/**`
  - `https://www.shopconect.com.br/**`
  - `https://bewe-store.vercel.app/**`
  - `https://*.vercel.app/**` (versões de teste)

Lojas com domínio próprio não precisam entrar nessa lista: o site manda os links de volta pelo
endereço automático da loja (`src/lib/authRedirect.ts`).

Envio (Authentication → **Emails → SMTP Settings**): o envio padrão do Supabase serve só para
testes (poucos e-mails por hora e remetente genérico). Para produção, ligue um SMTP próprio
(por exemplo Resend ou Brevo) com o remetente `nao-responda@shopconect.com.br`.
