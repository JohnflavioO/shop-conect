import { createFileRoute } from "@tanstack/react-router";
import { reply, requestUser } from "@/server/billing/context";
import { pickCampaign, toPublic } from "@/lib/campaigns";
import {
  loadLiveCampaigns,
  loadStoreAudience,
  loadStoreHistory,
} from "@/server/campaigns/loadCampaigns";

/**
 * Campanha do painel do lojista.
 * GET: no máximo um banner e um popup para a loja da sessão (plano e situação lidos aqui) e
 *      registra a impressão de cada um. O popup volta no máximo 1 vez por dia (Brasília).
 *      Qualquer falha = { campaign: null, popup: null }: o painel nunca depende disto.
 * POST { id, kind: "click" | "dismiss" }: registra clique ou fechamento (fechar só se a campanha
 *      permite; depois disso ela não volta para a loja).
 */
export const Route = createFileRoute("/api/admin/campanha")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await requestUser(request);
        if ("error" in ctx) return ctx.error;
        try {
          const { data: storeId, error } = await ctx.user.rpc("my_admin_store_id");
          if (error || typeof storeId !== "string") return reply({ campaign: null, popup: null });
          const now = new Date();
          const [audience, live] = await Promise.all([
            loadStoreAudience(ctx.admin, storeId, now),
            loadLiveCampaigns(ctx.admin, now),
          ]);
          const history = await loadStoreHistory(
            ctx.admin,
            storeId,
            live.map((c) => c.id),
          );
          const banner = pickCampaign(live, audience, history, now, "banner");
          const popup = pickCampaign(live, audience, history, now, "popup");
          const shown = [banner, popup].filter((c): c is NonNullable<typeof c> => c !== null);
          if (shown.length)
            await ctx.admin.from("panel_campaign_events").insert(
              shown.map((c) => ({
                campaign_id: c.id,
                store_id: storeId,
                plan_id: audience.planId,
                kind: "impression",
              })),
            );
          return reply({
            campaign: banner ? toPublic(banner) : null,
            popup: popup ? toPublic(popup) : null,
          });
        } catch (e) {
          console.error("[campanha] painel sem campanha por erro:", String(e).slice(0, 200));
          return reply({ campaign: null, popup: null });
        }
      },
      POST: async ({ request }) => {
        const ctx = await requestUser(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const id = typeof body?.["id"] === "string" ? body["id"] : "";
        const kind = body?.["kind"];
        if (!/^[0-9a-f-]{36}$/.test(id) || (kind !== "click" && kind !== "dismiss"))
          return reply({ error: "Pedido inválido." }, 400);
        const { data: storeId, error } = await ctx.user.rpc("my_admin_store_id");
        if (error || typeof storeId !== "string") return reply({ error: "Sem loja." }, 403);
        const now = new Date();
        const [audience, live] = await Promise.all([
          loadStoreAudience(ctx.admin, storeId, now),
          loadLiveCampaigns(ctx.admin, now).catch(() => []),
        ]);
        const campaign = live.find((c) => c.id === id);
        // Só conta evento de campanha que esta loja pode ver.
        if (
          !campaign ||
          !audience.planId ||
          !audience.situation ||
          !campaign.plan_ids.includes(audience.planId) ||
          !campaign.store_statuses.includes(audience.situation)
        )
          return reply({ error: "Campanha indisponível." }, 404);
        if (kind === "dismiss" && !campaign.dismissible)
          return reply({ error: "Esta campanha não pode ser fechada." }, 400);
        const { error: insertError } = await ctx.admin.from("panel_campaign_events").insert({
          campaign_id: id,
          store_id: storeId,
          plan_id: audience.planId,
          kind,
        });
        // Fechamento repetido (índice único) já está registrado.
        if (insertError && insertError.code !== "23505")
          return reply({ error: "Não foi possível registrar." }, 500);
        return reply({ ok: true });
      },
    },
  },
});
