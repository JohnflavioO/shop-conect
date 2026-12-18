import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { emailEnv, isUuid, validUnsubscribe } from "@/server/email/abandonedCart";

const page = (title: string, body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;background:#f3f4f6;margin:0;padding:48px 16px">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:12px;padding:32px;text-align:center;color:#111827">
<h1 style="font-size:20px;margin:0 0 12px">${title}</h1>${body}</div></body></html>`,
    {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    },
  );

function params(url: URL) {
  const user = url.searchParams.get("u") ?? "";
  const store = url.searchParams.get("s") ?? "";
  const token = url.searchParams.get("t") ?? "";
  return { user, store, token, ok: isUuid(user) && isUuid(store) };
}

/**
 * Link "não quero mais receber" do e-mail de carrinho abandonado.
 * GET mostra um botão (leitores de e-mail abrem links sozinhos); POST confirma, inclusive o
 * descadastro de um clique dos programas de e-mail (List-Unsubscribe-Post).
 */
export const Route = createFileRoute("/api/public/descadastrar")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const env = emailEnv();
        const p = params(new URL(request.url));
        if (!env || !p.ok || !validUnsubscribe(p.user, p.store, p.token, env.cronSecret))
          return page("Link inválido", "<p>Este link de descadastro não é válido.</p>", 400);
        const action = `?u=${p.user}&s=${p.store}&t=${p.token}`;
        return page(
          "Parar de receber lembretes",
          `<p style="color:#4b5563;line-height:1.5">Você não vai mais receber e-mails de lembrete de carrinho desta loja.</p>
<form method="post" action="${action}"><button type="submit" style="margin-top:12px;background:#111827;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:15px;cursor:pointer">Confirmar</button></form>`,
        );
      },
      POST: async ({ request }) => {
        const env = emailEnv();
        const p = params(new URL(request.url));
        if (!env || !p.ok || !validUnsubscribe(p.user, p.store, p.token, env.cronSecret))
          return page("Link inválido", "<p>Este link de descadastro não é válido.</p>", 400);
        const db = createClient(env.url, env.serviceKey, { auth: { persistSession: false } });
        const { error } = await db.rpc("unsubscribe_marketing_email", {
          p_user: p.user,
          p_store: p.store,
        });
        if (error)
          return page(
            "Tente de novo",
            "<p>Não foi possível concluir agora. Tente mais tarde.</p>",
            503,
          );
        return page(
          "Pronto",
          '<p style="color:#4b5563;line-height:1.5">Você não vai mais receber lembretes de carrinho desta loja.</p>',
        );
      },
    },
  },
});
