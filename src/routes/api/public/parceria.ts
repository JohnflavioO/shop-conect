import { createFileRoute } from "@tanstack/react-router";
import { applicationReceivedEmail } from "@/lib/partnerEmail";
import { reply, serviceClient } from "@/server/billing/context";
import { sendPlatformEmail } from "@/server/email/partnerMail";

const FAILED = "Não foi possível enviar agora.";

const text = (value: unknown, max: number) =>
  typeof value === "string" ? value.slice(0, max) : null;

/**
 * POST: pedido do "Seja um parceiro". O banco valida, limita e grava; aqui só confirmamos por
 * e-mail. Pedido repetido (já em análise) não manda outro e-mail, para o formulário não servir
 * para encher a caixa de ninguém.
 */
export const Route = createFileRoute("/api/public/parceria")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!body || typeof body !== "object") return reply({ error: FAILED }, 400);
        const db = serviceClient();
        if (!db) return reply({ error: FAILED }, 503);
        const name = text(body["name"], 120) ?? "";
        const email = (text(body["email"], 254) ?? "").trim().toLowerCase();
        const channels = Array.isArray(body["channels"])
          ? body["channels"].filter((c): c is string => typeof c === "string").slice(0, 20)
          : [];
        const { data: open, error: readError } = await db
          .from("partner_applications")
          .select("id")
          .eq("email", email)
          .eq("status", "pending")
          .limit(1);
        if (readError) return reply({ error: FAILED }, 503);
        const { error } = await db.rpc("submit_partner_application", {
          p_name: name,
          p_email: email,
          p_phone: text(body["phone"], 40) ?? "",
          p_city: text(body["city"], 120),
          p_about: text(body["about"], 1000),
          p_channels: channels,
          p_channel_other: text(body["channel_other"], 120),
          p_profile: text(body["profile"], 300),
          p_occupation: text(body["occupation"], 40),
          p_clients_range: text(body["clients_range"], 40),
          p_rules: body["rules"] === true,
        });
        // P0001: aviso escrito por nós no banco (campo inválido, e-mail já parceiro, muitos pedidos).
        if (error?.code === "P0001") return reply({ error: error.message, known: true }, 400);
        if (error) return reply({ error: FAILED }, 503);
        if (!open?.length) await sendPlatformEmail(email, applicationReceivedEmail(name));
        return reply({ ok: true });
      },
    },
  },
});
