import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { overlappingZones } from "@/server/shipping/engine";
import { loadStoreShipping, quoteStore, type StoreShipping } from "@/server/shipping/storeShipping";
import { randomUUID } from "node:crypto";
import { CredentialsKeyMissingError } from "@/server/payments/credentials";
import {
  checkMelhorEnvioToken,
  loadCarrierConnection,
  sealToken,
  storeCarrierQuoter,
} from "@/server/shipping/storeCarriers";

/**
 * Entregas da LOJA de quem está no painel. A loja vem só da sessão (my_admin_store_id).
 * GET: configuração, métodos, zonas, o que falta e produtos sem peso/medidas.
 * POST {action}: save_settings | save_pickup | save_local | test_quote |
 *   connect_carrier | disconnect_carrier | save_carrier_services. Só dono/admin.
 */
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function storeAdmin(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return { error: reply({ error: "Autenticação necessária." }, 401) };
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  if (!url || !key || !serviceKey)
    return { error: reply({ error: "Servidor não configurado." }, 503) };
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const user = createClient(url, key, {
    ...options,
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user) return { error: reply({ error: "Sessão inválida." }, 401) };
  const { data: storeId, error: storeError } = await user.rpc("my_admin_store_id");
  if (storeError || typeof storeId !== "string")
    return { error: reply({ error: "Acesso restrito a quem administra a loja." }, 403) };
  const { data: allowed } = await user.rpc("is_store_admin", { p_store: storeId });
  if (allowed !== true)
    return { error: reply({ error: "Acesso restrito a quem administra a loja." }, 403) };
  return { storeId, actorId: data.user.id, admin: createClient(url, serviceKey, options) };
}

const digits = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const money = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
};
const int = (v: unknown, min: number, max: number) => {
  const n = Number(v ?? 0);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
};
const validTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** O que falta para a loja vender com entrega. */
export function shippingMissing(config: StoreShipping, storeId: string) {
  const missing: string[] = [];
  const enabled = config.methods.filter((m) => m.enabled);
  void storeId;
  if (!enabled.length && !config.carrierConnected)
    missing.push(
      "Ative pelo menos uma forma de entrega (retirada, entrega própria ou transportadora).",
    );
  if (!config.settings.originCep) missing.push("Informe o CEP de origem da loja.");
  if (!config.settings.pkg) missing.push("Informe o pacote padrão (peso e medidas).");
  const pickup = config.methods.find((m) => m.kind === "pickup");
  if (pickup?.enabled && !pickup.pickupAddress) missing.push("Informe o endereço da retirada.");
  const local = config.methods.find((m) => m.kind === "local_delivery");
  if (local?.enabled && !config.zones.some((z) => z.active && z.methodId === local.id))
    missing.push("A entrega própria está ativa, mas não tem nenhuma zona de CEP ativa.");
  return missing;
}

export const Route = createFileRoute("/api/admin/entregas")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await storeAdmin(request);
        if ("error" in ctx) return ctx.error;
        try {
          const config = await loadStoreShipping(ctx.admin, ctx.storeId);
          const { data: products } = await ctx.admin
            .from("products")
            .select("id,weight_kg,height_cm,width_cm,length_cm")
            .eq("store_id", ctx.storeId)
            .eq("status", "published");
          const withoutSize = (products ?? []).filter(
            (p) =>
              !(
                Number(p.weight_kg) > 0 &&
                Number(p.height_cm) > 0 &&
                Number(p.width_cm) > 0 &&
                Number(p.length_cm) > 0
              ),
          ).length;
          return reply({
            settings: config.settings,
            methods: config.methods,
            zones: config.zones,
            missing: shippingMissing(config, ctx.storeId),
            products_without_size: withoutSize,
            carrier: await carrierStatus(ctx.admin, ctx.storeId),
          });
        } catch {
          return reply({ error: "Não foi possível carregar as entregas." }, 503);
        }
      },
      POST: async ({ request }) => {
        const ctx = await storeAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = body?.["action"];

        if (action === "save_settings") {
          const origin = digits(body?.["origin_cep"]);
          const timezone = text(body?.["timezone"], 64) || "America/Sao_Paulo";
          const prep = int(body?.["prep_days"], 0, 60);
          const pkg = ["pkg_weight_kg", "pkg_height_cm", "pkg_width_cm", "pkg_length_cm"].map((k) =>
            money(body?.[k]),
          );
          if (origin && origin.length !== 8)
            return reply({ error: "CEP de origem inválido." }, 400);
          if (!validTimezone(timezone)) return reply({ error: "Fuso horário inválido." }, 400);
          if (Number.isNaN(prep)) return reply({ error: "Prazo de preparo inválido." }, 400);
          if (pkg.some((v) => Number.isNaN(v) || v === 0))
            return reply({ error: "Pacote padrão inválido." }, 400);
          const { error } = await ctx.admin.from("store_shipping_settings").upsert(
            {
              store_id: ctx.storeId,
              origin_cep: origin || null,
              timezone,
              prep_days: prep,
              pkg_weight_kg: pkg[0],
              pkg_height_cm: pkg[1],
              pkg_width_cm: pkg[2],
              pkg_length_cm: pkg[3],
              pickup_require_cpf: body?.["pickup_require_cpf"] === true,
              pickup_require_plate: body?.["pickup_require_plate"] === true,
              updated_by: ctx.actorId,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "store_id" },
          );
          if (error) return reply({ error: "Não foi possível salvar." }, 400);
          await ctx.admin.from("store_shipping_audit").insert({
            store_id: ctx.storeId,
            actor_id: ctx.actorId,
            action: "settings_saved",
          });
          return reply({ ok: true });
        }

        if (action === "save_pickup") {
          const enabled = body?.["enabled"] === true;
          const address = text(body?.["pickup_address"], 300);
          const extra = int(body?.["extra_prep_days"], 0, 60);
          if (enabled && !address)
            return reply({ error: "Informe o endereço de retirada para ativar." }, 400);
          if (Number.isNaN(extra)) return reply({ error: "Prazo extra inválido." }, 400);
          const { error } = await ctx.admin.from("store_shipping_methods").upsert(
            {
              store_id: ctx.storeId,
              kind: "pickup",
              enabled,
              name: text(body?.["name"], 60) || "Retirada na loja",
              extra_prep_days: extra,
              pickup_address: address || null,
              pickup_hours: text(body?.["pickup_hours"], 200) || null,
              pickup_instructions: text(body?.["pickup_instructions"], 500) || null,
              updated_by: ctx.actorId,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "store_id,kind" },
          );
          if (error) return reply({ error: "Não foi possível salvar a retirada." }, 400);
          await ctx.admin.from("store_shipping_audit").insert({
            store_id: ctx.storeId,
            actor_id: ctx.actorId,
            action: "pickup_saved",
            detail: { enabled },
          });
          return reply({ ok: true });
        }

        if (action === "save_local") {
          const raw = Array.isArray(body?.["zones"]) ? (body["zones"] as unknown[]) : [];
          if (raw.length > 100) return reply({ error: "Máximo de 100 zonas." }, 400);
          const zones = raw.map((z) => {
            const r = z as Record<string, unknown>;
            const mode = r["delivery_mode"];
            return {
              name: text(r["name"], 60),
              cep_start: digits(r["cep_start"]),
              cep_end: digits(r["cep_end"]),
              price: money(r["price"]),
              delivery_mode: mode,
              delivery_days: mode === "days" ? int(r["delivery_days"], 1, 60) : null,
              min_order: money(r["min_order"]) || null,
              free_above: money(r["free_above"]) || null,
              weekdays: Array.isArray(r["weekdays"])
                ? [...new Set((r["weekdays"] as unknown[]).map(Number))].filter(
                    (d) => Number.isInteger(d) && d >= 0 && d <= 6,
                  )
                : [],
              cutoff:
                typeof r["cutoff"] === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r["cutoff"])
                  ? r["cutoff"]
                  : null,
              active: r["active"] !== false,
            };
          });
          const bad = zones.findIndex(
            (z) =>
              !z.name ||
              z.cep_start.length !== 8 ||
              z.cep_end.length !== 8 ||
              z.cep_start > z.cep_end ||
              z.price == null ||
              Number.isNaN(z.price) ||
              !["same_day", "next_day", "days"].includes(String(z.delivery_mode)) ||
              Number.isNaN(z.delivery_days) ||
              Number.isNaN(z.min_order) ||
              Number.isNaN(z.free_above) ||
              !z.weekdays.length,
          );
          if (bad >= 0)
            return reply(
              { error: `Revise a zona ${bad + 1}: nome, faixa de CEP, preço, prazo e dias.` },
              400,
            );
          const overlap = overlappingZones(
            zones.map((z) => ({
              name: z.name,
              cepStart: z.cep_start,
              cepEnd: z.cep_end,
              active: z.active,
            })),
          );
          if (overlap.length)
            return reply(
              {
                error: `As zonas "${overlap[0]![0]}" e "${overlap[0]![1]}" têm CEPs em comum. Ajuste as faixas.`,
              },
              400,
            );
          const enabled = body?.["enabled"] === true;
          if (enabled && !zones.some((z) => z.active))
            return reply({ error: "Cadastre pelo menos uma zona ativa para ativar." }, 400);
          const extra = int(body?.["extra_prep_days"], 0, 60);
          const freeAbove = money(body?.["free_above"]);
          if (Number.isNaN(extra) || Number.isNaN(freeAbove))
            return reply({ error: "Revise prazo extra e frete grátis." }, 400);
          const { error } = await ctx.admin.rpc("store_shipping_save_local", {
            p_store: ctx.storeId,
            p_enabled: enabled,
            p_name: text(body?.["name"], 60) || "Entrega própria",
            p_extra_prep_days: extra,
            p_free_above: freeAbove || null,
            p_zones: zones,
            p_actor: ctx.actorId,
          });
          if (error)
            return reply(
              {
                error: error.message.includes("DELIVERY_ZONE_OVERLAP")
                  ? "Há zonas com CEPs em comum. Ajuste as faixas."
                  : "Não foi possível salvar a entrega própria.",
              },
              400,
            );
          return reply({ ok: true });
        }

        if (action === "connect_carrier") {
          const token = typeof body?.["token"] === "string" ? body["token"].trim() : "";
          if (token.length < 20 || token.length > 4000 || /\s/.test(token))
            return reply({ error: "Cole o token completo gerado no Melhor Envio." }, 400);
          const environment = body?.["environment"] === "sandbox" ? "sandbox" : "production";
          const check = await checkMelhorEnvioToken(token, environment);
          if (!check.ok) return reply({ error: check.error }, 400);
          const { data: existing } = await ctx.admin
            .from("store_carrier_connections")
            .select("id")
            .eq("store_id", ctx.storeId)
            .eq("provider", "melhor_envio")
            .maybeSingle();
          const id = (existing?.id as string | undefined) ?? randomUUID();
          let sealed;
          try {
            sealed = sealToken(token, { connectionId: id, storeId: ctx.storeId });
          } catch (e) {
            return reply(
              {
                error:
                  e instanceof CredentialsKeyMissingError
                    ? "Conexão indisponível: o servidor ainda não tem a chave de criptografia."
                    : "Não foi possível proteger o token.",
              },
              503,
            );
          }
          const now = new Date().toISOString();
          const { error } = await ctx.admin.from("store_carrier_connections").upsert(
            {
              id,
              store_id: ctx.storeId,
              provider: "melhor_envio",
              environment,
              ...sealed,
              account_label: check.label,
              ...(existing ? {} : { connected_by: ctx.actorId, connected_at: now }),
              updated_by: ctx.actorId,
              updated_at: now,
            },
            { onConflict: "store_id,provider" },
          );
          if (error) return reply({ error: "Não foi possível salvar a conexão." }, 503);
          await ctx.admin.from("store_carrier_audit").insert({
            store_id: ctx.storeId,
            provider: "melhor_envio",
            actor_id: ctx.actorId,
            action: existing ? "replaced" : "connected",
            token_last4: sealed.token_last4,
          });
          return reply({ ok: true, carrier: await carrierStatus(ctx.admin, ctx.storeId) });
        }

        if (action === "disconnect_carrier") {
          const { data: removed } = await ctx.admin
            .from("store_carrier_connections")
            .delete()
            .eq("store_id", ctx.storeId)
            .eq("provider", "melhor_envio")
            .select("token_last4");
          if (removed?.length)
            await ctx.admin.from("store_carrier_audit").insert({
              store_id: ctx.storeId,
              provider: "melhor_envio",
              actor_id: ctx.actorId,
              action: "disconnected",
              token_last4: removed[0]!.token_last4,
            });
          return reply({ ok: true, carrier: await carrierStatus(ctx.admin, ctx.storeId) });
        }

        if (action === "save_carrier_services") {
          const raw = Array.isArray(body?.["services"]) ? body["services"] : null;
          if (!raw || raw.length > 40 || raw.some((v) => typeof v !== "string" || v.length > 80))
            return reply({ error: "Lista de serviços inválida." }, 400);
          const services = [...new Set((raw as string[]).map((v) => v.trim()).filter(Boolean))];
          const { data, error } = await ctx.admin
            .from("store_carrier_connections")
            .update({ services, updated_by: ctx.actorId, updated_at: new Date().toISOString() })
            .eq("store_id", ctx.storeId)
            .eq("provider", "melhor_envio")
            .select("id");
          if (error || !data?.length)
            return reply({ error: "Conecte o Melhor Envio antes de escolher os serviços." }, 400);
          await ctx.admin.from("store_carrier_audit").insert({
            store_id: ctx.storeId,
            provider: "melhor_envio",
            actor_id: ctx.actorId,
            action: "services_saved",
          });
          return reply({ ok: true });
        }

        if (action === "test_quote") {
          const cep = digits(body?.["cep"]);
          const subtotal = money(body?.["subtotal"]) ?? 100;
          if (cep.length !== 8 || Number.isNaN(subtotal))
            return reply({ error: "Informe um CEP de exemplo válido." }, 400);
          const config = await loadStoreShipping(ctx.admin, ctx.storeId);
          const carrier = await loadCarrierConnection(ctx.admin, ctx.storeId);
          const pkg = config.settings.pkg;
          const result = await quoteStore({
            db: ctx.admin,
            storeId: ctx.storeId,
            config,
            cep,
            // Exemplo: um item no pacote padrão (sem pacote, a transportadora avisa o que falta).
            lines: [
              {
                id: "00000000-0000-4000-8000-000000000000",
                qty: 1,
                price: subtotal,
                weight: pkg?.weight ?? null,
                height: pkg?.height ?? null,
                width: pkg?.width ?? null,
                length: pkg?.length ?? null,
              },
            ],
            subtotal,
            secret: "teste-do-painel",
            carrierQuoter: carrier ? storeCarrierQuoter(ctx.admin, carrier, fetch, false) : null,
          });
          return reply({
            options: result.options.map((o) => ({
              service: o.kind === "carrier" ? `${o.provider} ${o.service}` : o.service,
              price: o.price,
              estimated_date: o.estimatedDate,
            })),
            carrier_services: result.options
              .filter((o) => o.kind === "carrier")
              .map((o) => `${o.provider} ${o.service}`.trim()),
            notices: [
              ...result.notices.map((n) => n.message),
              ...(result.carriers === "missing_package"
                ? ["Para cotar transportadora, informe o CEP de origem e o pacote padrão."]
                : []),
            ],
          });
        }
        return reply({ error: "Ação inválida." }, 400);
      },
    },
  },
});

/** Estado da conexão para a tela: nunca o token, só o final. */
async function carrierStatus(db: Parameters<typeof loadCarrierConnection>[0], storeId: string) {
  const { data } = await db
    .from("store_carrier_connections")
    .select(
      "provider,environment,token_last4,account_label,services,connected_at,updated_at,connected_by",
    )
    .eq("store_id", storeId)
    .eq("provider", "melhor_envio")
    .maybeSingle();
  if (!data) return { melhor_envio: null };
  let by: string | null = null;
  if (data.connected_by) {
    const { data: u } = await db.auth.admin.getUserById(String(data.connected_by));
    by = u?.user?.email ?? null;
  }
  return {
    melhor_envio: {
      environment: data.environment,
      token_last4: data.token_last4,
      account_label: data.account_label,
      services: data.services ?? [],
      connected_at: data.connected_at,
      updated_at: data.updated_at,
      connected_by: by,
    },
  };
}
