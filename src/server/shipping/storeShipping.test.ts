// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { overlappingZones, quoteLocal, zoneDeliveryDate, type DeliveryZone } from "./engine";
import {
  BEWE_STORE_ID,
  carrierProducts,
  checkClosingOption,
  ensureBeweSeed,
  legacyCarriersAllowed,
  quoteStore,
  readQuote,
  shippingSnapshot,
  signQuote,
  type CartLine,
  type StoreShipping,
} from "./storeShipping";
import { legacyCarrierQuoterFor } from "./legacyCarrier";

const SECRET = "segredo-de-teste";
const LOJA_B = "11111111-1111-4111-8111-111111111111";
const db = {} as SupabaseClient;
// Quarta-feira, 10:00 em São Paulo (13:00 UTC).
const QUARTA_10H = new Date("2026-12-16T13:00:00Z");

const zone = (patch: Partial<DeliveryZone> = {}): DeliveryZone => ({
  id: "z1",
  methodId: "local",
  name: "Centro",
  cepStart: "88300000",
  cepEnd: "88309999",
  price: 12,
  deliveryMode: "next_day",
  deliveryDays: null,
  minOrder: null,
  freeAbove: null,
  weekdays: [1, 2, 3, 4, 5],
  cutoff: null,
  active: true,
  ...patch,
});

const config = (patch: Partial<StoreShipping> = {}): StoreShipping => ({
  settings: {
    originCep: "88300000",
    timezone: "America/Sao_Paulo",
    prepDays: 0,
    pickupRequireCpf: false,
    pickupRequirePlate: false,
    pkg: { weight: 0.5, height: 10, width: 15, length: 20 },
  },
  methods: [
    {
      id: "pickup",
      kind: "pickup",
      enabled: true,
      name: "Retirada na loja",
      extraPrepDays: 0,
      priceAdjustPct: 0,
      freeAbove: null,
      pickupAddress: "Rua A, 1",
      pickupHours: null,
      pickupInstructions: null,
    },
    {
      id: "local",
      kind: "local_delivery",
      enabled: true,
      name: "Motoboy",
      extraPrepDays: 0,
      priceAdjustPct: 0,
      freeAbove: null,
      pickupAddress: null,
      pickupHours: null,
      pickupInstructions: null,
    },
  ],
  zones: [zone()],
  ...patch,
});

const lines: CartLine[] = [
  { id: "p1", qty: 2, price: 50, weight: 0.3, height: 5, width: 10, length: 15 },
];
const items = [{ id: "p1", qty: 2 }];

describe("motor de cotação", () => {
  it("CEP dentro da zona cota a entrega própria; fora, só a retirada", () => {
    const dentro = quoteLocal({ ...config(), cep: "88305000", subtotal: 100, now: QUARTA_10H });
    expect(dentro.options.map((o) => o.id)).toEqual(["pickup", "local:z1"]);
    const fora = quoteLocal({ ...config(), cep: "01001000", subtotal: 100, now: QUARTA_10H });
    expect(fora.options.map((o) => o.id)).toEqual(["pickup"]);
  });

  it("loja só com retirada: retirada aparece mesmo sem CEP", () => {
    const c = config();
    c.methods = c.methods.filter((m) => m.kind === "pickup");
    const r = quoteLocal({ ...c, cep: "", subtotal: 10, now: QUARTA_10H });
    expect(r.options).toHaveLength(1);
    expect(r.options[0]!.price).toBe(0);
  });

  it("frete grátis acima do valor e pedido mínimo usam o subtotal com desconto", () => {
    const c = config({ zones: [zone({ freeAbove: 150, minOrder: 50 })] });
    const pago = quoteLocal({ ...c, cep: "88305000", subtotal: 149.99, now: QUARTA_10H });
    expect(pago.options.find((o) => o.id === "local:z1")!.price).toBe(12);
    const gratis = quoteLocal({ ...c, cep: "88305000", subtotal: 150, now: QUARTA_10H });
    const opt = gratis.options.find((o) => o.id === "local:z1")!;
    expect(opt.price).toBe(0);
    expect(opt.originalPrice).toBe(12);
    const abaixo = quoteLocal({ ...c, cep: "88305000", subtotal: 49, now: QUARTA_10H });
    expect(abaixo.options.some((o) => o.id === "local:z1")).toBe(false);
    expect(abaixo.notices[0]!.code).toBe("min_order");
  });

  it("corte de horário no fuso da loja e dia sem entrega viram o próximo dia de entrega", () => {
    const z = zone({ deliveryMode: "same_day", cutoff: "11:30" });
    // 10:00 em SP: antes do corte, hoje (quarta).
    expect(zoneDeliveryDate(z, QUARTA_10H, "America/Sao_Paulo", 0).date).toBe("2026-12-16");
    // Mesmo instante em Manaus é 11:00 (antes do corte); 12:00 em SP já passou do corte.
    const meioDia = new Date("2026-12-16T15:00:00Z");
    expect(zoneDeliveryDate(z, meioDia, "America/Sao_Paulo", 0).date).toBe("2026-12-17");
    expect(zoneDeliveryDate(z, meioDia, "America/Manaus", 0).date).toBe("2026-12-16");
    // Sexta depois do corte -> sábado sem entrega -> segunda.
    const sexta = new Date("2026-12-18T20:00:00Z");
    const r = zoneDeliveryDate(z, sexta, "America/Sao_Paulo", 0);
    expect(r.date).toBe("2026-12-21");
    expect(r.days).toBe(3);
  });

  it("zonas sobrepostas são detectadas; desativadas não contam", () => {
    expect(
      overlappingZones([
        { name: "A", cepStart: "1", cepEnd: "5", active: true },
        { name: "B", cepStart: "5", cepEnd: "9", active: true },
      ]),
    ).toEqual([["A", "B"]]);
    expect(
      overlappingZones([
        { name: "A", cepStart: "1", cepEnd: "5", active: true },
        { name: "B", cepStart: "3", cepEnd: "9", active: false },
      ]),
    ).toEqual([]);
  });

  it("pacote padrão para produto sem medidas, peso por unidade × quantidade", () => {
    const sem: CartLine[] = [
      { id: "x", qty: 3, price: 10, weight: null, height: null, width: null, length: null },
    ];
    const r = carrierProducts(sem, config().settings.pkg);
    expect(r.missing).toBe(1);
    expect(r.products![0]).toMatchObject({ weight: 0.5, quantity: 3, width: 15 });
    expect(carrierProducts(sem, null).products).toBeNull();
  });
});

describe("transportadoras: transição só da Bewê", () => {
  it("segunda loja não cota pela conta global", async () => {
    expect(legacyCarriersAllowed(LOJA_B)).toBe(false);
    expect(legacyCarrierQuoterFor(LOJA_B, db)).toBeNull();
    const quoter = vi.fn();
    const r = await quoteStore({
      db,
      storeId: LOJA_B,
      config: config(),
      cep: "88305000",
      lines,
      subtotal: 100,
      now: QUARTA_10H,
      secret: SECRET,
      carrierQuoter: quoter,
    });
    expect(quoter).not.toHaveBeenCalled();
    expect(r.carriers).toBe("not_configured");
    expect(r.options.some((o) => o.kind === "carrier")).toBe(false);
  });

  it("transportadora fora do ar não derruba as outras opções", async () => {
    const r = await quoteStore({
      db,
      storeId: BEWE_STORE_ID,
      config: config(),
      cep: "88305000",
      lines,
      subtotal: 100,
      now: QUARTA_10H,
      secret: SECRET,
      carrierQuoter: () => Promise.reject(new Error("fora do ar")),
    });
    expect(r.carriers).toBe("unavailable");
    expect(r.options.map((o) => o.id)).toEqual(["pickup", "local:z1"]);
  });

  it("transportadora que demora é cortada pelo tempo limite", async () => {
    const r = await quoteStore({
      db,
      storeId: BEWE_STORE_ID,
      config: config(),
      cep: "88305000",
      lines,
      subtotal: 100,
      now: QUARTA_10H,
      secret: SECRET,
      carrierTimeoutMs: 20,
      carrierQuoter: ({ signal }) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("timeout"))),
        ),
    });
    expect(r.carriers).toBe("unavailable");
    expect(r.options).toHaveLength(2);
  });

  it("Bewê cota transportadora e ordena por preço", async () => {
    const r = await quoteStore({
      db,
      storeId: BEWE_STORE_ID,
      config: config(),
      cep: "88305000",
      lines,
      subtotal: 100,
      now: QUARTA_10H,
      secret: SECRET,
      carrierQuoter: async () => [
        { company: "Correios", service: "PAC", price: 8, businessDays: 3 },
      ],
    });
    expect(r.options.map((o) => o.price)).toEqual([0, 8, 12]);
  });
});

describe("fechamento do pedido", () => {
  const quoteFor = async (storeId: string, c = config()) =>
    quoteStore({
      db,
      storeId,
      config: c,
      cep: "88305000",
      lines,
      subtotal: 100,
      now: QUARTA_10H,
      secret: SECRET,
      carrierQuoter: async () => [
        { company: "Correios", service: "PAC", price: 8, businessDays: 3 },
      ],
    });
  const check = (token: string, patch: Partial<Parameters<typeof checkClosingOption>[0]> = {}) =>
    checkClosingOption({
      token: readQuote(token, SECRET),
      storeId: LOJA_B,
      cep: "88305000",
      items,
      config: config(),
      subtotal: 100,
      now: QUARTA_10H,
      ...patch,
    });

  it("entrega própria recalcula e fecha pelo preço exato", async () => {
    const q = await quoteFor(LOJA_B);
    const local = q.options.find((o) => o.id === "local:z1")!;
    const r = check(local.quoteToken);
    expect(r.ok && r.trustedPrice).toBe(12);
  });

  it("preço adulterado é recusado pela assinatura", async () => {
    const q = await quoteFor(LOJA_B);
    const token = q.options.find((o) => o.id === "local:z1")!.quoteToken;
    const data = readQuote(token, SECRET)!;
    const forged = `${Buffer.from(JSON.stringify({ ...data, price: 0 })).toString("base64url")}.${token.split(".")[1]}`;
    expect(readQuote(forged, SECRET)).toBeNull();
    expect(check(forged)).toMatchObject({ ok: false, code: "quote_invalid" });
  });

  it("cotação de outra loja não vale", async () => {
    const q = await quoteFor(BEWE_STORE_ID);
    expect(check(q.options[0]!.quoteToken)).toMatchObject({ ok: false, status: 409 });
  });

  it("token vencido ou carrinho alterado pede nova cotação", async () => {
    const q = await quoteFor(LOJA_B);
    const token = q.options.find((o) => o.id === "local:z1")!.quoteToken;
    expect(check(token, { now: new Date(QUARTA_10H.getTime() + 16 * 60_000) })).toMatchObject({
      ok: false,
      code: "quote_expired",
    });
    expect(check(token, { items: [{ id: "p1", qty: 3 }] })).toMatchObject({
      code: "quote_expired",
    });
    expect(check(token, { cep: "88306000" })).toMatchObject({ code: "quote_expired" });
  });

  it("método desativado depois da cotação não fecha o pedido", async () => {
    const q = await quoteFor(LOJA_B);
    const token = q.options.find((o) => o.id === "local:z1")!.quoteToken;
    const off = config();
    off.methods = off.methods.map((m) =>
      m.kind === "local_delivery" ? { ...m, enabled: false } : m,
    );
    expect(check(token, { config: off })).toMatchObject({
      ok: false,
      code: "shipping_unavailable",
    });
  });

  it("preço da zona mudou: recusa e mostra o novo preço", async () => {
    const q = await quoteFor(LOJA_B);
    const token = q.options.find((o) => o.id === "local:z1")!.quoteToken;
    expect(check(token, { config: config({ zones: [zone({ price: 15 })] }) })).toMatchObject({
      ok: false,
      code: "shipping_changed",
      price: 15,
    });
  });

  it("transportadora da Bewê fecha pelo preço cotado dentro da validade", async () => {
    const q = await quoteFor(BEWE_STORE_ID);
    const carrier = q.options.find((o) => o.kind === "carrier")!;
    const r = check(carrier.quoteToken, { storeId: BEWE_STORE_ID });
    expect(r.ok && r.trustedPrice).toBe(8);
  });

  it("cópia do pedido não muda quando a configuração muda depois", async () => {
    const q = await quoteFor(LOJA_B);
    const r = check(q.options.find((o) => o.id === "local:z1")!.quoteToken);
    if (!r.ok) throw new Error("esperava ok");
    const c = config();
    const snap = shippingSnapshot({
      option: r.option,
      config: c,
      originCep: "88300000",
      destinationCep: "88305000",
      now: QUARTA_10H,
    });
    const copia = JSON.stringify(snap);
    c.zones[0]!.price = 99;
    c.zones[0]!.name = "Renomeada";
    expect(JSON.stringify(snap)).toBe(copia);
    expect(snap).toMatchObject({
      zone_name: "Centro",
      method_name: "Motoboy",
      origin_cep: "88300000",
      destination_cep: "88305000",
      price: 12,
      estimated_date: "2026-12-17",
    });
  });

  it("retirada: loja comum não exige CPF/placa; Bewê exige", () => {
    const comum = quoteLocal({ ...config(), cep: "", subtotal: 10, now: QUARTA_10H }).options[0]!;
    expect([comum.requiresCpf, comum.requiresPlate]).toEqual([false, false]);
    const c = config();
    c.settings = { ...c.settings, pickupRequireCpf: true, pickupRequirePlate: true };
    const bewe = quoteLocal({ ...c, cep: "", subtotal: 10, now: QUARTA_10H }).options[0]!;
    expect([bewe.requiresCpf, bewe.requiresPlate]).toEqual([true, true]);
  });

  it("token assinado não aceita formato antigo", () => {
    const t = signQuote(
      {
        v: 2,
        store: LOJA_B,
        option: "pickup",
        kind: "pickup",
        method: "pickup",
        zone: null,
        provider: "pickup",
        service: "x",
        price: 0,
        days: 0,
        date: "",
        cep: "",
        items,
        exp: 1,
      },
      SECRET,
    );
    expect(readQuote(t, SECRET)?.store).toBe(LOJA_B);
    expect(readQuote(t + ".x", SECRET)).toBeNull();
  });
});

describe("semente da Bewê", () => {
  it("cria a configuração uma vez só, com CPF exigido e placa não", async () => {
    const rows: Record<string, Record<string, unknown>[]> = {};
    const fake = {
      from: (table: string) => ({
        select: () => ({
          eq: (_c: string, v: string) => ({
            maybeSingle: async () => ({
              data: (rows[table] ?? []).find((r) => r["store_id"] === v) ?? null,
            }),
          }),
        }),
        upsert: async (row: Record<string, unknown>) => {
          (rows[table] ??= []).push(row);
          return { error: null };
        },
        insert: async (row: Record<string, unknown>) => {
          (rows[table] ??= []).push(row);
          return { error: null };
        },
      }),
    } as unknown as SupabaseClient;
    const env = {
      SHIPPING_ORIGIN_CEP: "88313000",
      PICKUP_ENABLED: "true",
      PICKUP_ADDRESS: "Rua da Bewê, 10",
    };
    expect(await ensureBeweSeed(fake, env)).toBe(true);
    expect(await ensureBeweSeed(fake, env)).toBe(false);
    expect(rows["store_shipping_settings"]).toHaveLength(1);
    expect(rows["store_shipping_settings"]![0]).toMatchObject({
      origin_cep: "88313000",
      pickup_require_cpf: true,
      pickup_require_plate: false,
    });
    expect(rows["store_shipping_methods"]![0]).toMatchObject({ kind: "pickup", enabled: true });
  });
});
