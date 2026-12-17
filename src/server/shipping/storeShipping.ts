import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeShippingConfig } from "./config";
import {
  applyCarrierRules,
  quoteLocal,
  sortOptions,
  type DeliveryZone,
  type QuoteNotice,
  type QuoteOption,
  type ShippingMethod,
  type ShippingSettings,
} from "./engine";

/**
 * Entregas por LOJA. Nada global: cada loja tem a sua configuração; loja sem método ativo não
 * vende. A única exceção é a TRANSIÇÃO abaixo, travada pelo ID da Bewê.
 */
export const BEWE_STORE_ID = "00000000-0000-4000-8000-000000000001";

/**
 * TRANSIÇÃO — REMOVER NO PR ENTREGAS 2. A conta global do Melhor Envio (da plataforma) cota
 * transportadoras SÓ para a Bewê, identificada pelo ID dela no banco (nunca por nome, slug ou
 * configuração editável). Para qualquer outra loja: "não configurado", sem reserva.
 */

type Env = Record<string, string | undefined>;

export type StoreShipping = {
  settings: ShippingSettings & {
    pkg: { weight: number; height: number; width: number; length: number } | null;
  };
  methods: ShippingMethod[];
  zones: DeliveryZone[];
  /** A loja tem conta de transportadora conectada (a dela; nunca global). */
  carrierConnected?: boolean;
};

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

/** Semeia a Bewê com a configuração atual (variáveis antigas), uma vez só. */
export async function ensureBeweSeed(db: SupabaseClient, env: Env = process.env) {
  const { data } = await db
    .from("store_shipping_settings")
    .select("store_id")
    .eq("store_id", BEWE_STORE_ID)
    .maybeSingle();
  if (data) return false;
  const legacy = storeShippingConfig(env as NodeJS.ProcessEnv);
  const { error } = await db.from("store_shipping_settings").upsert(
    {
      store_id: BEWE_STORE_ID,
      origin_cep: /^\d{8}$/.test(legacy.originCep) ? legacy.originCep : null,
      timezone: "America/Sao_Paulo",
      prep_days: 0,
      // Bewê: retirada pede CPF; placa não.
      pickup_require_cpf: true,
      pickup_require_plate: false,
    },
    { onConflict: "store_id", ignoreDuplicates: true },
  );
  if (error) return false;
  const address = legacy.pickup.address.trim();
  await db.from("store_shipping_methods").upsert(
    {
      store_id: BEWE_STORE_ID,
      kind: "pickup",
      // Mantém a retirada como estava; sem endereço o painel pede para completar.
      enabled: legacy.pickup.enabled,
      name: legacy.pickup.name || "Retirada na loja",
      pickup_address: address || null,
      pickup_instructions: legacy.pickup.instructions || null,
    },
    { onConflict: "store_id,kind", ignoreDuplicates: true },
  );
  await db
    .from("store_shipping_audit")
    .insert({ store_id: BEWE_STORE_ID, action: "seeded", detail: { from: "legacy_env" } });
  return true;
}

export async function loadStoreShipping(
  db: SupabaseClient,
  storeId: string,
  env: Env = process.env,
): Promise<StoreShipping> {
  if (storeId === BEWE_STORE_ID) await ensureBeweSeed(db, env);
  const [s, m, z, c] = await Promise.all([
    db.from("store_shipping_settings").select("*").eq("store_id", storeId).maybeSingle(),
    db.from("store_shipping_methods").select("*").eq("store_id", storeId),
    db.from("store_delivery_zones").select("*").eq("store_id", storeId).order("position"),
    db.from("store_carrier_connections").select("id").eq("store_id", storeId).limit(1),
  ]);
  const carrierConnected = !c.error && (c.data ?? []).length > 0;
  if (s.error || m.error || z.error) throw new Error("shipping_config_unavailable");
  const row = (s.data ?? {}) as Record<string, unknown>;
  const pkg = [
    row["pkg_weight_kg"],
    row["pkg_height_cm"],
    row["pkg_width_cm"],
    row["pkg_length_cm"],
  ].map(num);
  return {
    carrierConnected,
    settings: {
      originCep: typeof row["origin_cep"] === "string" ? row["origin_cep"] : null,
      timezone: typeof row["timezone"] === "string" ? row["timezone"] : "America/Sao_Paulo",
      prepDays: Number(row["prep_days"] ?? 0),
      pickupRequireCpf: row["pickup_require_cpf"] === true,
      pickupRequirePlate: row["pickup_require_plate"] === true,
      pkg: pkg.every((v) => v != null && v > 0)
        ? { weight: pkg[0]!, height: pkg[1]!, width: pkg[2]!, length: pkg[3]! }
        : null,
    },
    methods: ((m.data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      kind: r["kind"] as ShippingMethod["kind"],
      enabled: r["enabled"] === true,
      name: String(r["name"] ?? ""),
      extraPrepDays: Number(r["extra_prep_days"] ?? 0),
      priceAdjustPct: Number(r["price_adjust_pct"] ?? 0),
      freeAbove: num(r["free_above"]),
      pickupAddress: (r["pickup_address"] as string | null) ?? null,
      pickupHours: (r["pickup_hours"] as string | null) ?? null,
      pickupInstructions: (r["pickup_instructions"] as string | null) ?? null,
    })),
    zones: ((z.data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      methodId: String(r["method_id"]),
      name: String(r["name"] ?? ""),
      cepStart: String(r["cep_start"]),
      cepEnd: String(r["cep_end"]),
      price: Number(r["price"]),
      deliveryMode: r["delivery_mode"] as DeliveryZone["deliveryMode"],
      deliveryDays: num(r["delivery_days"]),
      minOrder: num(r["min_order"]),
      freeAbove: num(r["free_above"]),
      weekdays: ((r["weekdays"] as number[] | null) ?? []).map(Number),
      cutoff: typeof r["cutoff"] === "string" ? r["cutoff"].slice(0, 5) : null,
      active: r["active"] !== false,
    })),
  };
}

/* ------------------------------ transportadoras (Bewê) ------------------------------ */

export type CartLine = {
  id: string;
  qty: number;
  price: number;
  weight: number | null;
  height: number | null;
  width: number | null;
  length: number | null;
};

export type CarrierQuote = {
  service: string;
  company: string;
  price: number;
  businessDays: number;
};
export type CarrierQuoter = (input: {
  originCep: string;
  destinationCep: string;
  products: {
    id: string;
    width: number;
    height: number;
    length: number;
    weight: number;
    insurance_value: number;
    quantity: number;
  }[];
  signal: AbortSignal;
}) => Promise<CarrierQuote[]>;

/** Produtos para a transportadora: sem medidas usa o pacote padrão (peso × quantidade). */
export function carrierProducts(lines: CartLine[], pkg: StoreShipping["settings"]["pkg"]) {
  const missing = lines.filter(
    (l) => !(l.weight! > 0 && l.height! > 0 && l.width! > 0 && l.length! > 0),
  );
  if (missing.length && !pkg) return { products: null, missing: missing.length };
  return {
    missing: missing.length,
    products: lines.map((l) => {
      const has = l.weight! > 0 && l.height! > 0 && l.width! > 0 && l.length! > 0;
      return {
        id: l.id,
        width: Math.ceil(has ? l.width! : pkg!.width),
        height: Math.ceil(has ? l.height! : pkg!.height),
        length: Math.ceil(has ? l.length! : pkg!.length),
        weight: Number((has ? l.weight! : pkg!.weight).toFixed(3)),
        insurance_value: Math.max(0.01, l.price),
        quantity: l.qty,
      };
    }),
  };
}

/* ------------------------------------ token ------------------------------------ */

export type QuoteToken = {
  v: 2;
  store: string;
  option: string;
  kind: QuoteOption["kind"];
  method: string | null;
  zone: string | null;
  provider: string;
  service: string;
  price: number;
  /** Prazo e data mostrados ao cliente (vão para a cópia do pedido). */
  days: number;
  date: string;
  cep: string;
  items: { id: string; qty: number }[];
  exp: number;
};

export function signQuote(t: QuoteToken, secret: string) {
  const payload = Buffer.from(JSON.stringify(t)).toString("base64url");
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}

export function readQuote(token: string, secret: string): QuoteToken | null {
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(createHmac("sha256", secret).update(payload).digest("base64url"));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    const t = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as QuoteToken;
    return t && t.v === 2 ? t : null;
  } catch {
    return null;
  }
}

export const sameItems = (a: { id: string; qty: number }[], b: { id: string; qty: number }[]) => {
  const norm = (x: { id: string; qty: number }[]) =>
    JSON.stringify(
      [...x].map((i) => ({ id: i.id, qty: i.qty })).sort((p, q) => p.id.localeCompare(q.id)),
    );
  return norm(a) === norm(b);
};

/* ----------------------------------- cotação ----------------------------------- */

export type FullQuote = {
  options: (QuoteOption & { quoteToken: string })[];
  notices: QuoteNotice[];
  carriers: "ready" | "not_configured" | "unavailable" | "missing_package";
};

const withTimeout = <T>(ms: number, run: (signal: AbortSignal) => Promise<T>) => {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return run(ctrl.signal).finally(() => clearTimeout(timer));
};

/**
 * Cota todos os métodos ativos da loja em paralelo. Transportadora com erro ou demora não
 * derruba as outras opções. Preço e prazo já com as regras e o preparo da loja.
 */
export async function quoteStore(input: {
  db: SupabaseClient;
  storeId: string;
  config: StoreShipping;
  cep: string;
  lines: CartLine[];
  subtotal: number;
  now?: Date;
  secret: string;
  carrierQuoter: CarrierQuoter | null;
  carrierTimeoutMs?: number;
}): Promise<FullQuote> {
  const now = input.now ?? new Date();
  const { settings } = input.config;
  const local = quoteLocal({
    settings,
    methods: input.config.methods,
    zones: input.config.zones,
    cep: input.cep,
    subtotal: input.subtotal,
    now,
  });
  const notices = [...local.notices];
  let carriers: FullQuote["carriers"] = "not_configured";
  let carrierOptions: QuoteOption[] = [];

  if (input.carrierQuoter && /^\d{8}$/.test(input.cep)) {
    const origin = settings.originCep;
    const prepared = carrierProducts(input.lines, settings.pkg);
    if (!origin || !prepared.products) {
      carriers = "missing_package";
    } else {
      const products = prepared.products;
      const quoter = input.carrierQuoter;
      const result = await Promise.allSettled([
        withTimeout(input.carrierTimeoutMs ?? 15000, (signal) =>
          quoter({ originCep: origin, destinationCep: input.cep, products, signal }),
        ),
      ]);
      const first = result[0]!;
      if (first.status === "fulfilled") {
        carriers = "ready";
        carrierOptions = first.value.map((q) => {
          const ruled = applyCarrierRules(
            { price: q.price, businessDays: q.businessDays },
            { priceAdjustPct: 0, freeAbove: null, extraPrepDays: 0 },
            settings,
            input.subtotal,
            now,
          );
          return {
            id: `carrier:${q.company}:${q.service}`,
            kind: "carrier" as const,
            methodId: null,
            zoneId: null,
            zoneName: null,
            methodName: q.company,
            provider: q.company,
            service: q.service,
            price: ruled.price,
            originalPrice: ruled.originalPrice,
            deliveryDays: ruled.deliveryDays,
            estimatedDate: ruled.estimatedDate,
            description: `Transportadora · ${q.company}`,
            requiresCpf: false,
            requiresPlate: false,
          };
        });
      } else {
        carriers = "unavailable";
        console.error(
          "carrier quote failed",
          first.reason instanceof Error ? first.reason.message : String(first.reason),
        );
        notices.push({
          code: "carrier_unavailable",
          message: "As transportadoras não responderam agora. As outras opções seguem disponíveis.",
        });
      }
    }
  }

  const exp = now.getTime() + 15 * 60_000;
  const items = input.lines.map((l) => ({ id: l.id, qty: l.qty }));
  return {
    carriers,
    notices,
    options: sortOptions([...local.options, ...carrierOptions]).map((o) => ({
      ...o,
      quoteToken: signQuote(
        {
          v: 2,
          store: input.storeId,
          option: o.id,
          kind: o.kind,
          method: o.methodId,
          zone: o.zoneId,
          provider: o.provider,
          service: o.service,
          price: o.price,
          days: o.deliveryDays,
          date: o.estimatedDate,
          cep: o.kind === "pickup" ? "" : input.cep,
          items,
          exp,
        },
        input.secret,
      ),
    })),
  };
}

/** Chave de cache de cotação de transportadora (mesma loja, origem, destino e carrinho). */
export const carrierCacheKey = (storeId: string, origin: string, cep: string, products: unknown) =>
  "carrier:" +
  createHash("sha256")
    .update(JSON.stringify([storeId, origin, cep, products]))
    .digest("hex");

export type ClosingCheck =
  | { ok: true; option: QuoteOption; trustedPrice: number }
  | { ok: false; status: number; code: string; error: string; price?: number };

/**
 * Confere, ao fechar o pedido, a opção de frete escolhida:
 * - retirada e entrega própria: recalcula agora, com o subtotal já com desconto; o preço
 *   precisa bater exato e o método/zona precisam continuar ativos;
 * - transportadora: vale o token assinado (loja, serviço, CEP, carrinho, preço, 15 min).
 */
export function checkClosingOption(input: {
  token: QuoteToken | null;
  storeId: string;
  cep: string;
  items: { id: string; qty: number }[];
  config: StoreShipping;
  subtotal: number;
  now?: Date;
}): ClosingCheck {
  const now = input.now ?? new Date();
  const t = input.token;
  if (!t)
    return {
      ok: false,
      status: 400,
      code: "quote_invalid",
      error: "Cotação inválida. Calcule o frete de novo.",
    };
  if (t.store !== input.storeId)
    return {
      ok: false,
      status: 409,
      code: "quote_invalid",
      error: "Cotação de outra loja. Calcule o frete de novo.",
    };
  if (
    t.exp < now.getTime() ||
    !sameItems(t.items, input.items) ||
    (t.kind !== "pickup" && t.cep !== input.cep)
  )
    return {
      ok: false,
      status: 409,
      code: "quote_expired",
      error: "O frete precisa ser calculado de novo para este carrinho e CEP.",
    };

  if (t.kind === "carrier") {
    if (!input.config.carrierConnected)
      return {
        ok: false,
        status: 409,
        code: "shipping_unavailable",
        error: "Esta opção de entrega não está disponível.",
      };
    return {
      ok: true,
      trustedPrice: t.price,
      option: {
        id: t.option,
        kind: "carrier",
        methodId: null,
        zoneId: null,
        zoneName: null,
        methodName: t.provider,
        provider: t.provider,
        service: t.service,
        price: t.price,
        originalPrice: t.price,
        deliveryDays: t.days,
        estimatedDate: t.date,
        description: "",
        requiresCpf: false,
        requiresPlate: false,
      },
    };
  }

  const fresh = quoteLocal({
    settings: input.config.settings,
    methods: input.config.methods,
    zones: input.config.zones,
    cep: input.cep,
    subtotal: input.subtotal,
    now,
  });
  const option = fresh.options.find((o) => o.id === t.option && o.methodId === t.method);
  if (!option)
    return {
      ok: false,
      status: 409,
      code: "shipping_unavailable",
      error: "Essa opção de entrega não está mais disponível. Escolha outra.",
    };
  if (option.price !== t.price)
    return {
      ok: false,
      status: 409,
      code: "shipping_changed",
      price: option.price,
      error: `O frete desta opção agora é ${option.price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}. Confira e escolha de novo.`,
    };
  return { ok: true, option, trustedPrice: option.price };
}

/** Cópia congelada do frete no pedido. */
export function shippingSnapshot(input: {
  option: QuoteOption;
  config: StoreShipping;
  originCep: string | null;
  destinationCep: string;
  now?: Date;
}) {
  const o = input.option;
  return {
    kind: o.kind,
    method_id: o.methodId,
    method_name: o.methodName,
    zone_id: o.zoneId,
    zone_name: o.zoneName,
    provider: o.provider,
    service: o.service,
    price: o.price,
    original_price: o.originalPrice,
    free_shipping: o.price === 0 && o.originalPrice > 0,
    delivery_days: o.deliveryDays || null,
    estimated_date: o.estimatedDate || null,
    origin_cep: input.originCep,
    destination_cep: o.kind === "pickup" ? null : input.destinationCep,
    pickup_address:
      o.kind === "pickup"
        ? (input.config.methods.find((m) => m.kind === "pickup")?.pickupAddress ?? null)
        : null,
    requires_cpf: o.kind === "pickup" ? input.config.settings.pickupRequireCpf : false,
    requires_plate: o.kind === "pickup" ? input.config.settings.pickupRequirePlate : false,
    quoted_at: (input.now ?? new Date()).toISOString(),
  };
}
