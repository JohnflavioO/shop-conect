import { createFileRoute } from "@tanstack/react-router";
import { reply, requestUser } from "@/server/billing/context";
import {
  buildClaims,
  decideSupport,
  signIdentity,
  TENDIDESK_SCRIPT,
} from "@/server/support/supportChat";
import { loadSupportContext } from "@/server/support/loadSupport";

/**
 * Chat de suporte do painel do lojista.
 * GET: com a sessão do lojista, diz se o chat aparece e entrega uma identidade assinada nova
 *      (5 min, uso único) para o widget do TendiDesk. Plano, liberação e situação da loja são
 *      lidos aqui; o navegador não manda nada disso. Cada chamada gera um token novo.
 * Nunca envia senha, chave ou dado de pagamento: só nome, loja, endereço, plano, papel e situação.
 */

export const Route = createFileRoute("/api/admin/suporte-chat")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await requestUser(request);
        if ("error" in ctx) return ctx.error;
        const { data: storeId, error } = await ctx.user.rpc("my_admin_store_id");
        if (error || typeof storeId !== "string") return reply({ enabled: false });
        const secret = process.env["TENDIDESK_WEBCHAT_SECRET"] ?? "";
        const loaded = await loadSupportContext(ctx.admin, storeId, ctx.auth.id).catch(() => null);
        if (!loaded) return reply({ enabled: false });
        const now = new Date();
        const decision = decideSupport({ ...loaded, secretConfigured: secret.length >= 43, now });
        if (!decision.show || !loaded.store || !loaded.role || !loaded.settings?.widget_public_key)
          return reply({ enabled: false });
        const meta = ctx.auth.user_metadata ?? {};
        const userName = String(
          meta["full_name"] || meta["name"] || (ctx.auth.email ?? "").split("@")[0] || "Lojista",
        );
        const claims = buildClaims({
          decision,
          publicKey: loaded.settings.widget_public_key,
          userId: ctx.auth.id,
          userName,
          store: loaded.store,
          planName: loaded.plan?.name ?? null,
          role: loaded.role,
          asyncChannel: loaded.settings.async_channel,
          now,
        });
        return reply({
          enabled: true,
          publicKey: loaded.settings.widget_public_key,
          script: TENDIDESK_SCRIPT,
          identity: signIdentity(secret, claims),
          humanAllowed: decision.humanAllowed,
        });
      },
    },
  },
});
