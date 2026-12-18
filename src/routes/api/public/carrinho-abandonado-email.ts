import { createFileRoute } from "@tanstack/react-router";
import { emailEnv, sameSecret, sendAbandonedCartEmails } from "@/server/email/abandonedCart";

/**
 * Chamada de hora em hora pela tarefa agendada do Supabase (pg_cron), com o CRON_SECRET.
 * Envia o lembrete de carrinho abandonado das lojas que ligaram a opção.
 */
export const Route = createFileRoute("/api/public/carrinho-abandonado-email")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const env = emailEnv();
        if (!env)
          return Response.json({ error: "Envio de e-mail não configurado." }, { status: 503 });
        const auth = request.headers.get("authorization") ?? "";
        const got = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!sameSecret(got, env.cronSecret))
          return Response.json({ error: "Não autorizado." }, { status: 401 });
        try {
          return Response.json(await sendAbandonedCartEmails(env), {
            headers: { "Cache-Control": "no-store" },
          });
        } catch {
          return Response.json({ error: "Falha ao enviar os lembretes." }, { status: 503 });
        }
      },
    },
  },
});
