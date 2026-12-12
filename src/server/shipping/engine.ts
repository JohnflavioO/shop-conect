/**
 * Motor de cotação de entregas da LOJA (funções puras, sem banco nem rede).
 * Retirada e entrega própria são calculadas aqui; transportadoras chegam já cotadas e só
 * recebem as regras do método (acréscimo/desconto, frete grátis, preparo).
 */

export type ShippingSettings = {
  originCep: string | null;
  timezone: string;
  prepDays: number;
  pickupRequireCpf: boolean;
  pickupRequirePlate: boolean;
};

export type ShippingMethod = {
  id: string;
  kind: "pickup" | "local_delivery";
  enabled: boolean;
  name: string;
  extraPrepDays: number;
  priceAdjustPct: number;
  freeAbove: number | null;
  pickupAddress: string | null;
  pickupHours: string | null;
  pickupInstructions: string | null;
};

export type DeliveryZone = {
  id: string;
  methodId: string;
  name: string;
  cepStart: string;
  cepEnd: string;
  price: number;
  deliveryMode: "same_day" | "next_day" | "days";
  deliveryDays: number | null;
  minOrder: number | null;
  freeAbove: number | null;
  /** 0 = domingo ... 6 = sábado, no fuso da loja. */
  weekdays: number[];
  /** "HH:MM" no fuso da loja, ou null (sem corte). */
  cutoff: string | null;
  active: boolean;
};

export type QuoteKind = "pickup" | "local_delivery" | "carrier";

export type QuoteOption = {
  /** Identifica a opção dentro da loja: pickup, local:<zona> ou carrier:<serviço>. */
  id: string;
  kind: QuoteKind;
  methodId: string | null;
  zoneId: string | null;
  zoneName: string | null;
  methodName: string;
  provider: string;
  service: string;
  price: number;
  /** Preço antes do frete grátis / ajuste (o que a loja cobraria sem a regra). */
  originalPrice: number;
  /** Dias corridos até a data estimada (já com preparo). */
  deliveryDays: number;
  /** Data estimada (AAAA-MM-DD) no fuso da loja. */
  estimatedDate: string;
  description: string;
  requiresCpf: boolean;
  requiresPlate: boolean;
};

export type QuoteNotice = { code: string; message: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

/* ------------------------------------- datas ------------------------------------- */

/** Data e hora "de parede" no fuso da loja. Fuso inválido cai em America/Sao_Paulo. */
export function localNow(now: Date, timezone: string) {
  let tz = timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = "America/Sao_Paulo";
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
  return { date, minutes: Number(parts["hour"]) * 60 + Number(parts["minute"]) };
}

/** Soma dias a uma data AAAA-MM-DD (calendário puro, sem fuso). */
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export const daysBetween = (from: string, to: string) =>
  Math.round(
    (new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000,
  );

/** Soma dias úteis (seg-sex), usado no prazo das transportadoras. */
export function addBusinessDays(date: string, days: number) {
  let d = date;
  let left = days;
  while (left > 0) {
    d = addDays(d, 1);
    const w = weekdayOf(d);
    if (w !== 0 && w !== 6) left--;
  }
  return d;
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * Data da entrega própria: hoje/amanhã/N dias, +1 se passou do corte, + preparo; se cair em
 * dia sem entrega, vai para o próximo dia de entrega da zona.
 */
export function zoneDeliveryDate(
  zone: Pick<DeliveryZone, "deliveryMode" | "deliveryDays" | "cutoff" | "weekdays">,
  now: Date,
  timezone: string,
  prepDays: number,
) {
  const local = localNow(now, timezone);
  const base =
    zone.deliveryMode === "same_day"
      ? 0
      : zone.deliveryMode === "next_day"
        ? 1
        : (zone.deliveryDays ?? 1);
  const late = zone.cutoff != null && local.minutes >= minutesOf(zone.cutoff) ? 1 : 0;
  let date = addDays(local.date, base + late + prepDays);
  for (let i = 0; i < 7 && !zone.weekdays.includes(weekdayOf(date)); i++) date = addDays(date, 1);
  return { date, days: daysBetween(local.date, date) };
}

/* ------------------------------------ cotação ------------------------------------ */

export const cepInZone = (cep: string, z: Pick<DeliveryZone, "cepStart" | "cepEnd">) =>
  cep >= z.cepStart && cep <= z.cepEnd;

/** Zonas ativas que se sobrepõem (o editor recusa salvar). */
export function overlappingZones(
  zones: Pick<DeliveryZone, "name" | "cepStart" | "cepEnd" | "active">[],
) {
  const active = zones.filter((z) => z.active).sort((a, b) => a.cepStart.localeCompare(b.cepStart));
  const pairs: [string, string][] = [];
  for (let i = 0; i < active.length; i++)
    for (let j = i + 1; j < active.length; j++)
      if (active[j]!.cepStart <= active[i]!.cepEnd) pairs.push([active[i]!.name, active[j]!.name]);
  return pairs;
}

export type LocalQuoteInput = {
  settings: ShippingSettings;
  methods: ShippingMethod[];
  zones: DeliveryZone[];
  /** CEP de destino (8 dígitos) ou "" quando o cliente só quer retirar. */
  cep: string;
  /** Subtotal dos produtos já com desconto, antes do frete. */
  subtotal: number;
  now: Date;
};

/** Retirada e entrega própria. */
export function quoteLocal(input: LocalQuoteInput): {
  options: QuoteOption[];
  notices: QuoteNotice[];
} {
  const { settings, methods, zones, cep, subtotal, now } = input;
  const options: QuoteOption[] = [];
  const notices: QuoteNotice[] = [];
  const today = localNow(now, settings.timezone).date;

  const pickup = methods.find((m) => m.kind === "pickup" && m.enabled);
  if (pickup) {
    const prep = settings.prepDays + pickup.extraPrepDays;
    const date = addDays(today, prep);
    options.push({
      id: "pickup",
      kind: "pickup",
      methodId: pickup.id,
      zoneId: null,
      zoneName: null,
      methodName: pickup.name,
      provider: "pickup",
      service: pickup.name,
      price: 0,
      originalPrice: 0,
      deliveryDays: prep,
      estimatedDate: date,
      description: [pickup.pickupAddress, pickup.pickupHours, pickup.pickupInstructions]
        .filter(Boolean)
        .join(" · "),
      requiresCpf: settings.pickupRequireCpf,
      requiresPlate: settings.pickupRequirePlate,
    });
  }

  const local = methods.find((m) => m.kind === "local_delivery" && m.enabled);
  if (local && /^\d{8}$/.test(cep)) {
    const zone = zones.find((z) => z.active && z.methodId === local.id && cepInZone(cep, z));
    if (zone) {
      if (zone.minOrder != null && subtotal < zone.minOrder) {
        notices.push({
          code: "min_order",
          message: `Entrega própria a partir de ${zone.minOrder.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} em produtos.`,
        });
      } else {
        const free =
          (zone.freeAbove != null && subtotal >= zone.freeAbove) ||
          (local.freeAbove != null && subtotal >= local.freeAbove);
        const when = zoneDeliveryDate(
          zone,
          now,
          settings.timezone,
          settings.prepDays + local.extraPrepDays,
        );
        options.push({
          id: `local:${zone.id}`,
          kind: "local_delivery",
          methodId: local.id,
          zoneId: zone.id,
          zoneName: zone.name,
          methodName: local.name,
          provider: "local",
          service: `${local.name} · ${zone.name}`,
          price: free ? 0 : round2(zone.price),
          originalPrice: round2(zone.price),
          deliveryDays: when.days,
          estimatedDate: when.date,
          description: `Entrega da própria loja · ${zone.name}`,
          requiresCpf: false,
          requiresPlate: false,
        });
      }
    }
  }
  return { options, notices };
}

/** Regras do método aplicadas a uma cotação de transportadora. */
export function applyCarrierRules(
  base: { price: number; businessDays: number },
  rules: { priceAdjustPct: number; freeAbove: number | null; extraPrepDays: number },
  settings: Pick<ShippingSettings, "prepDays" | "timezone">,
  subtotal: number,
  now: Date,
) {
  const adjusted = round2(Math.max(0, base.price * (1 + rules.priceAdjustPct / 100)));
  const free = rules.freeAbove != null && subtotal >= rules.freeAbove;
  const today = localNow(now, settings.timezone).date;
  const ready = addDays(today, settings.prepDays + rules.extraPrepDays);
  const date = addBusinessDays(ready, Math.max(0, base.businessDays));
  return {
    price: free ? 0 : adjusted,
    originalPrice: adjusted,
    estimatedDate: date,
    deliveryDays: daysBetween(today, date),
  };
}

/** Ordena por preço (e depois por data) — o que o cliente vê primeiro é o mais barato. */
export const sortOptions = (options: QuoteOption[]) =>
  [...options].sort((a, b) => a.price - b.price || a.estimatedDate.localeCompare(b.estimatedDate));
