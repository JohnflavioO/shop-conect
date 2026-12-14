import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reply, requestUser } from "@/server/billing/context";
import {
  IMAGE,
  imageErrors,
  imageInfo,
  LIMITS,
  publishErrors,
  STORE_SITUATIONS,
  type Campaign,
  type CampaignFormat,
} from "@/lib/campaigns";
import { CAMPAIGN_COLUMNS } from "@/server/campaigns/loadCampaigns";

/**
 * Central > Campanhas no painel (só o super admin).
 * GET               → campanhas e planos; ?report=<id> → impressões, cliques e fechamentos.
 * POST save         → cria/edita (rascunho aceita incompleto; publicada precisa continuar válida)
 * POST publish|pause|draft { id }
 * POST upload { type, data (base64), format } → valida bytes (tipo, 500 KB, 4:1 ou 4:5) e devolve a URL
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function platformAdmin(request: Request) {
  const ctx = await requestUser(request);
  if ("error" in ctx) return ctx;
  const { data, error } = await ctx.user.rpc("is_platform_admin");
  if (error || data !== true)
    return { error: reply({ error: "Acesso restrito ao administrador da plataforma." }, 403) };
  return ctx;
}

async function planIds(db: SupabaseClient): Promise<{ id: string; name: string }[]> {
  const { data } = await db.from("plans").select("id,name").order("price_monthly");
  return (data ?? []) as { id: string; name: string }[];
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const date = (v: unknown) => {
  if (typeof v !== "string" || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Campos editáveis vindos da tela (o resto é do servidor). */
export function campaignFromBody(b: Record<string, unknown>): Omit<Campaign, "id" | "status"> {
  const max = b["max_impressions_per_store"];
  return {
    format: b["format"] === "popup" ? "popup" : "banner",
    title: str(b["title"], LIMITS.title),
    body: str(b["body"], LIMITS.body),
    cta_label: str(b["cta_label"], LIMITS.cta),
    link: str(b["link"], LIMITS.link).trim(),
    image_url: typeof b["image_url"] === "string" && b["image_url"] ? b["image_url"] : null,
    image_alt: str(b["image_alt"], LIMITS.alt),
    plan_ids: Array.isArray(b["plan_ids"])
      ? b["plan_ids"].filter((x): x is string => typeof x === "string" && UUID.test(x))
      : [],
    store_statuses: Array.isArray(b["store_statuses"])
      ? b["store_statuses"].filter((x): x is string => STORE_SITUATIONS.includes(x as never))
      : [],
    starts_at: date(b["starts_at"]),
    ends_at: date(b["ends_at"]),
    priority: Number.isInteger(b["priority"]) ? (b["priority"] as number) : 0,
    dismissible: b["dismissible"] !== false,
    max_impressions_per_store:
      max === null || max === "" || max === undefined
        ? null
        : Number.isInteger(max)
          ? (max as number)
          : -1,
  };
}

/** A imagem precisa ser do bucket das campanhas (enviada pela Central). */
export function imageFromBucket(url: string | null, supabaseUrl: string): boolean {
  if (!url) return true;
  return url.startsWith(
    `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/panel-campaigns/`,
  );
}

export type Report = {
  totals: { impression: number; click: number; dismiss: number; stores: number };
  byPlan: { plan: string; impression: number; click: number; dismiss: number }[];
  byStore: { store: string; impression: number; click: number; dismiss: number }[];
};

export function buildReport(
  events: { store_id: string; plan_id: string | null; kind: string }[],
  plans: Map<string, string>,
  stores: Map<string, string>,
): Report {
  const zero = () => ({ impression: 0, click: 0, dismiss: 0 });
  const totals = { ...zero(), stores: 0 };
  const byPlan = new Map<string, ReturnType<typeof zero>>();
  const byStore = new Map<string, ReturnType<typeof zero>>();
  for (const e of events) {
    const k = e.kind as "impression" | "click" | "dismiss";
    if (!(k in totals)) continue;
    totals[k] += 1;
    const p = plans.get(e.plan_id ?? "") ?? "Sem plano";
    if (!byPlan.has(p)) byPlan.set(p, zero());
    byPlan.get(p)![k] += 1;
    if (!byStore.has(e.store_id)) byStore.set(e.store_id, zero());
    byStore.get(e.store_id)![k] += 1;
  }
  totals.stores = byStore.size;
  return {
    totals,
    byPlan: [...byPlan].map(([plan, c]) => ({ plan, ...c })),
    byStore: [...byStore]
      .map(([id, c]) => ({ store: stores.get(id) ?? "Loja removida", ...c }))
      .sort((a, b) => b.impression - a.impression)
      .slice(0, 50),
  };
}

export const Route = createFileRoute("/api/central/campanhas")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const reportId = new URL(request.url).searchParams.get("report") ?? "";
        const plans = await planIds(ctx.admin);
        if (UUID.test(reportId)) {
          const { data, error } = await ctx.admin
            .from("panel_campaign_events")
            .select("store_id,plan_id,kind")
            .eq("campaign_id", reportId)
            .limit(100_000);
          if (error) return reply({ error: "Não foi possível ler o relatório." }, 500);
          const rows = (data ?? []) as { store_id: string; plan_id: string | null; kind: string }[];
          const ids = [...new Set(rows.map((r) => r.store_id))];
          const { data: storeRows } = ids.length
            ? await ctx.admin.from("stores").select("id,name").in("id", ids)
            : { data: [] };
          const stores = new Map(
            ((storeRows ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
          );
          return reply(buildReport(rows, new Map(plans.map((p) => [p.id, p.name])), stores));
        }
        const { data, error } = await ctx.admin
          .from("panel_campaigns")
          .select(CAMPAIGN_COLUMNS)
          .order("created_at", { ascending: false });
        if (error)
          return reply(
            {
              error: /panel_campaigns/.test(error.message)
                ? "As campanhas ainda não existem no banco: falta aplicar a migration 20270108_campanhas_no_painel."
                : "Não foi possível ler as campanhas.",
            },
            503,
          );
        return reply({ campaigns: data ?? [], plans });
      },
      POST: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = body?.["action"];
        const supabaseUrl = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";

        if (action === "upload") {
          const type = String(body?.["type"] ?? "");
          const raw = typeof body?.["data"] === "string" ? body["data"] : "";
          if (!IMAGE.types.includes(type as never))
            return reply({ error: "Imagem: use JPG, PNG ou WebP." }, 400);
          if (raw.length > Math.ceil((IMAGE.maxBytes * 4) / 3) + 8)
            return reply({ error: "Imagem: até 500 KB." }, 400);
          const format: CampaignFormat = body?.["format"] === "popup" ? "popup" : "banner";
          const bytes = new Uint8Array(Buffer.from(raw, "base64"));
          const errors = imageErrors(bytes, format);
          const info = imageInfo(bytes);
          if (errors.length || !info)
            return reply({ error: errors.join(" ") || "Imagem inválida." }, 400);
          const ext =
            info.type === "image/png" ? "png" : info.type === "image/webp" ? "webp" : "jpg";
          const path = `${crypto.randomUUID()}.${ext}`;
          const { error } = await ctx.admin.storage.from("panel-campaigns").upload(path, bytes, {
            contentType: info.type,
            cacheControl: "31536000",
            upsert: false,
          });
          if (error) return reply({ error: "Não foi possível enviar a imagem." }, 500);
          return reply({
            url: ctx.admin.storage.from("panel-campaigns").getPublicUrl(path).data.publicUrl,
          });
        }

        const plans = (await planIds(ctx.admin)).map((p) => p.id);

        if (action === "save") {
          const id = typeof body?.["id"] === "string" && UUID.test(body["id"]) ? body["id"] : null;
          const fields = campaignFromBody(body ?? {});
          if (!imageFromBucket(fields.image_url, supabaseUrl))
            return reply({ error: "A imagem precisa ser enviada pela Central." }, 400);
          if (id) {
            const { data: current } = await ctx.admin
              .from("panel_campaigns")
              .select("status")
              .eq("id", id)
              .maybeSingle();
            const status = (current as { status?: Campaign["status"] } | null)?.status;
            if (!status) return reply({ error: "Campanha não encontrada." }, 404);
            if (status === "published") {
              const errors = publishErrors({ id, status, ...fields }, plans);
              if (errors.length) return reply({ error: errors.join(" "), errors }, 400);
            }
            const { error } = await ctx.admin
              .from("panel_campaigns")
              .update({ ...fields, updated_by: ctx.auth.id, updated_at: new Date().toISOString() })
              .eq("id", id);
            if (error) return reply({ error: "Não foi possível salvar." }, 500);
            return reply({ id });
          }
          const { data, error } = await ctx.admin
            .from("panel_campaigns")
            .insert({
              ...fields,
              status: "draft",
              created_by: ctx.auth.id,
              updated_by: ctx.auth.id,
            })
            .select("id")
            .single();
          if (error) return reply({ error: "Não foi possível criar." }, 500);
          return reply({ id: (data as { id: string }).id });
        }

        if (action === "publish" || action === "pause" || action === "draft") {
          const id = typeof body?.["id"] === "string" && UUID.test(body["id"]) ? body["id"] : "";
          const { data } = await ctx.admin
            .from("panel_campaigns")
            .select(CAMPAIGN_COLUMNS)
            .eq("id", id)
            .maybeSingle();
          const campaign = data as Campaign | null;
          if (!campaign) return reply({ error: "Campanha não encontrada." }, 404);
          if (action === "publish") {
            const errors = publishErrors(campaign, plans);
            if (!imageFromBucket(campaign.image_url, supabaseUrl))
              errors.push("A imagem precisa ser enviada pela Central.");
            if (errors.length) return reply({ error: errors.join(" "), errors }, 400);
          }
          const status =
            action === "publish" ? "published" : action === "pause" ? "paused" : "draft";
          const { error } = await ctx.admin
            .from("panel_campaigns")
            .update({ status, updated_by: ctx.auth.id, updated_at: new Date().toISOString() })
            .eq("id", id);
          if (error) return reply({ error: "Não foi possível mudar a situação." }, 500);
          return reply({ ok: true, status });
        }
        return reply({ error: "Ação desconhecida." }, 400);
      },
    },
  },
});
