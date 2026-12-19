import type { SupabaseClient } from "@supabase/supabase-js";
import type { PagarmeRequest } from "./pagarme";

/**
 * Cobrança da Shopconect pela Stone (Pagar.me), na mesma conta do Tendidesk.
 *
 * - Assinatura: a Central publica os planos (POST /plans). O lojista assina por um link de
 *   pagamento hospedado pela Stone (a Shopconect nunca vê o cartão), com customer.code = id da loja.
 * - Implantação: link de pagamento de um pedido com order_code SC-SETUP-<loja>.
 * - Avisos (webhook): a mesma conta recebe também os eventos do Tendidesk. Só tratamos assinaturas
 *   de planos da Shopconect e pedidos SC-SETUP-; o resto é ignorado. O corpo do aviso só diz
 *   O QUE mudou: o estado verdadeiro vem sempre da API.
 */

type Db = SupabaseClient;
type Json = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRecord = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export const DESCRIPTOR = "SHOPCONECT";
// A Stone aceita order_code de até 52 caracteres: prefixo curto + id da loja (36).
export const SETUP_PREFIX = "SC-SETUP-";
export const setupOrderCode = (storeId: string) => `${SETUP_PREFIX}${storeId}`;
// Renovação por Pix ou boleto: o código leva o id da renovação (plan_renewals), não o da loja.
export const RENEW_PREFIX = "SC-RENEW-";
export const renewalOrderCode = (renewalId: string) => `${RENEW_PREFIX}${renewalId}`;
/** Validade do Pix (segundos) e dias até o vencimento do boleto. */
export const PIX_EXPIRES_IN = 24 * 60 * 60;
export const BOLETO_DUE_DAYS = 3;

export type Customer = { name: string; email: string | null; document?: string | null };

const customer = (storeId: string, c: Customer) => ({
  name: c.name.slice(0, 64),
  ...(c.email ? { email: c.email.slice(0, 64) } : {}),
  // CPF (pessoa física) ou CNPJ (empresa): a página da Stone já abre preenchida.
  ...(c.document && /^(\d{11}|\d{14})$/.test(c.document)
    ? c.document.length === 11
      ? { document: c.document, document_type: "CPF", type: "individual" }
      : { document: c.document, document_type: "CNPJ", type: "company" }
    : {}),
  // Liga o pagamento à loja: volta em customer.code.
  code: storeId,
});

export type BillingCycle = "monthly" | "semiannual";

/** Valor do semestral em centavos: 6 mensalidades com o desconto do plano. */
export function semiannualCents(priceMonthly: number, discountPct: number): number {
  return Math.round(priceMonthly * 100 * 6 * ((100 - discountPct) / 100));
}

export function buildPlanPayload(
  plan: { id: string; name: string; description: string },
  cents: number,
  cycle: BillingCycle = "monthly",
) {
  const label =
    cycle === "semiannual" ? `Shopconect ${plan.name} Semestral` : `Shopconect ${plan.name}`;
  return {
    name: label.slice(0, 64),
    description: plan.description.slice(0, 250) || undefined,
    currency: "BRL",
    interval: "month",
    interval_count: cycle === "semiannual" ? 6 : 1,
    billing_type: "prepaid",
    payment_methods: ["credit_card"],
    installments: [1],
    statement_descriptor: DESCRIPTOR,
    items: [
      {
        name: label.slice(0, 64),
        description: plan.name.slice(0, 64),
        quantity: 1,
        pricing_scheme: { scheme_type: "unit", price: cents },
      },
    ],
    metadata: { shopconect_plan_id: plan.id, shopconect_cycle: cycle },
  };
}

/** Data (AAAA-MM-DD, horário de Brasília) daqui a `days` dias. */
export function dateInDays(days: number, now: Date = new Date()): string {
  const d = new Date(now.getTime() + days * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
}

export function buildSubscriptionLink(input: {
  storeId: string;
  storeName: string;
  planName: string;
  pagarmePlanId: string;
  startInDays: number;
  now?: Date;
  customer: Customer;
  successUrl: string;
  logoUrl: string;
}) {
  return {
    name: `Shopconect ${input.planName} · ${input.storeName}`.slice(0, 64),
    type: "subscription",
    order_code: input.storeId,
    max_paid_sessions: 1,
    // A Stone não aceita start_at junto com expires_in: com teste grátis o link fica sem validade
    // (só pode ser pago uma vez, e a Shopconect só o reaproveita por 30 minutos).
    ...(input.startInDays > 0 ? {} : { expires_in: 24 * 60 }),
    payment_settings: {
      accepted_payment_methods: ["credit_card"],
      statement_descriptor: DESCRIPTOR,
      credit_card_settings: { operation_type: "auth_and_capture" },
    },
    // Quem ainda está no teste grátis só paga quando o teste acaba: data exata (start_at),
    // porque o start_in (dias) apareceu como cobrança imediata na página da Stone.
    cart_settings: {
      recurrences: [
        input.startInDays > 0
          ? { plan_id: input.pagarmePlanId, start_at: dateInDays(input.startInDays, input.now) }
          : { plan_id: input.pagarmePlanId, start_in: 1 },
      ],
    },
    customer_settings: { customer: customer(input.storeId, input.customer) },
    layout_settings: { primary_color: "#0b1220", image_url: input.logoUrl },
    flow_settings: { success_url: input.successUrl },
  };
}

export function buildSetupLink(input: {
  storeId: string;
  storeName: string;
  cents: number;
  customer: Customer;
  successUrl: string;
  logoUrl: string;
}) {
  return {
    name: `Implantação Shopconect · ${input.storeName}`.slice(0, 64),
    type: "order",
    order_code: setupOrderCode(input.storeId),
    max_paid_sessions: 1,
    expires_in: 24 * 60,
    payment_settings: {
      accepted_payment_methods: ["credit_card"],
      statement_descriptor: DESCRIPTOR,
      credit_card_settings: {
        operation_type: "auth_and_capture",
        // Até 2x sem juros: o total é o mesmo em qualquer parcela.
        installments: [1, 2].map((number) => ({ number, total: input.cents })),
      },
    },
    cart_settings: {
      items: [
        {
          name: "Implantação da loja Shopconect",
          amount: input.cents,
          quantity: 1,
          default_quantity: 1,
        },
      ],
    },
    customer_settings: { customer: customer(input.storeId, input.customer) },
    layout_settings: { primary_color: "#0b1220", image_url: input.logoUrl },
    flow_settings: { success_url: input.successUrl },
  };
}

/** Valor da renovação em centavos: 1 mês cheio, ou 6 meses com o desconto do semestral do plano. */
export function renewalCents(priceMonthly: number, months: 1 | 6, discountPct: number): number {
  return months === 6
    ? semiannualCents(priceMonthly, Math.max(0, discountPct))
    : Math.round(priceMonthly * 100);
}

/** Link de pagamento da renovação: pedido avulso, só Pix e boleto. */
export function buildRenewalLink(input: {
  renewalId: string;
  storeId: string;
  storeName: string;
  planName: string;
  months: 1 | 6;
  cents: number;
  customer: Customer;
  successUrl: string;
  logoUrl: string;
}) {
  const label = input.months === 6 ? "6 meses" : "1 mês";
  return {
    name: `Shopconect ${input.planName} · ${label} · ${input.storeName}`.slice(0, 64),
    type: "order",
    order_code: renewalOrderCode(input.renewalId),
    max_paid_sessions: 1,
    // O link vale o tempo do boleto; o Pix gerado vale 24 horas.
    expires_in: (BOLETO_DUE_DAYS + 1) * 24 * 60,
    payment_settings: {
      accepted_payment_methods: ["pix", "boleto"],
      statement_descriptor: DESCRIPTOR,
      pix_settings: { expires_in: PIX_EXPIRES_IN },
      boleto_settings: {
        due_in: BOLETO_DUE_DAYS,
        instructions: `Renovação do plano Shopconect ${input.planName} (${label}).`.slice(0, 256),
      },
    },
    cart_settings: {
      items: [
        {
          name: `Plano Shopconect ${input.planName} · ${label}`.slice(0, 64),
          amount: input.cents,
          quantity: 1,
          default_quantity: 1,
        },
      ],
    },
    customer_settings: { customer: customer(input.storeId, input.customer) },
    layout_settings: { primary_color: "#0b1220", image_url: input.logoUrl },
    flow_settings: { success_url: input.successUrl },
  };
}

/** Pedido de renovação pago, com o código e o valor esperados (consultado na API, não no aviso). */
export function verifyRenewalOrder(
  order: unknown,
  expected: { renewalId: string; cents: number },
): boolean {
  if (!isRecord(order) || order["status"] !== "paid") return false;
  if (order["code"] !== renewalOrderCode(expected.renewalId)) return false;
  return Number(order["amount"]) === expected.cents;
}

/** Id do pedido de renovação num aviso order.paid. */
export function renewalOrderId(type: string, data: unknown): string | null {
  if (type !== "order.paid" || !isRecord(data)) return null;
  const code = str(data["code"]);
  const id = str(data["id"]);
  return code?.startsWith(RENEW_PREFIX) && id && /^or_[A-Za-z0-9]+$/.test(id) ? id : null;
}

/** Pedido de implantação pago, da loja certa e no valor certo (consultado na API, não no aviso). */
export function verifySetupOrder(
  order: unknown,
  expected: { storeId: string; cents: number },
): boolean {
  if (!isRecord(order) || order["status"] !== "paid") return false;
  if (order["code"] !== setupOrderCode(expected.storeId)) return false;
  // O cliente pode ser recriado pelo formulário da Stone (sem o nosso código); o código do pedido,
  // gerado só pelo servidor com a chave secreta, já identifica a loja.
  const items = Array.isArray(order["items"]) ? order["items"] : [];
  const total = items.reduce<number>((sum, item) => {
    if (!isRecord(item)) return NaN;
    const amount = Number(item["amount"]);
    const quantity = Number(item["quantity"]);
    return Number.isSafeInteger(amount) && Number.isSafeInteger(quantity)
      ? sum + amount * quantity
      : NaN;
  }, 0);
  return total === expected.cents && Number(order["amount"]) === expected.cents;
}

/** Id da assinatura (sub_...) num aviso de assinatura, fatura ou cobrança. */
export function extractSubscriptionId(type: string, data: unknown): string | null {
  if (!isRecord(data)) return null;
  const invoice = isRecord(data["invoice"]) ? data["invoice"] : null;
  const candidates: unknown[] = [
    type.startsWith("subscription.") ? data["id"] : null,
    data["subscription_id"],
    isRecord(data["subscription"]) ? data["subscription"]["id"] : null,
    invoice?.["subscription_id"],
    invoice && isRecord(invoice["subscription"]) ? invoice["subscription"]["id"] : null,
  ];
  for (const c of candidates) {
    const id = str(c);
    if (id?.startsWith("sub_")) return id;
  }
  return null;
}

/** Id do pedido de implantação num aviso order.paid. */
export function setupOrderId(type: string, data: unknown): string | null {
  if (type !== "order.paid" || !isRecord(data)) return null;
  const code = str(data["code"]);
  const id = str(data["id"]);
  return code?.startsWith(SETUP_PREFIX) && id && /^or_[A-Za-z0-9]+$/.test(id) ? id : null;
}

export type Snapshot = {
  id: string;
  status: string;
  storeId: string | null;
  customerId: string | null;
  planId: string | null;
  currentPeriodEnd: string | null;
  nextBillingAt: string | null;
  cardBrand: string | null;
  cardLastDigits: string | null;
  /** Código da assinatura na Stone (vindo de link de pagamento, é o id do link: pl_...). */
  code: string | null;
};

export function readSubscription(sub: unknown): Snapshot {
  const s = isRecord(sub) ? sub : {};
  const c = isRecord(s["customer"]) ? s["customer"] : {};
  const card = isRecord(s["card"]) ? s["card"] : {};
  const cycle = isRecord(s["current_cycle"]) ? s["current_cycle"] : {};
  // O link de pagamento grava o id da loja no código da assinatura; o cliente pode ter sido
  // recriado pelo formulário da Stone sem o nosso código.
  const subCode = str(s["code"]);
  const code = subCode && UUID_RE.test(subCode) ? subCode : str(c["code"]);
  const last = str(card["last_four_digits"]);
  return {
    id: String(s["id"] ?? ""),
    status: str(s["status"]) ?? "unknown",
    storeId: code && UUID_RE.test(code) ? code : null,
    customerId: str(c["id"]),
    planId: isRecord(s["plan"]) ? str(s["plan"]["id"]) : null,
    currentPeriodEnd: str(cycle["end_at"]),
    nextBillingAt: str(s["next_billing_at"]),
    cardBrand: str(card["brand"]),
    cardLastDigits: last && /^\d{4}$/.test(last) ? last : null,
    code: subCode,
  };
}

export type StoreStatus = "trialing" | "active" | "past_due" | "canceled" | "courtesy";

/** Situação da loja a partir da assinatura na Stone e do aviso que chegou. */
export function nextStatus(
  pagarmeStatus: string,
  eventType: string,
  previous: StoreStatus | null,
): StoreStatus {
  if (pagarmeStatus === "canceled" || eventType === "subscription.canceled") return "canceled";
  if (eventType === "charge.payment_failed" || eventType === "invoice.payment_failed")
    return "past_due";
  if (eventType === "charge.paid" || eventType === "invoice.paid") return "active";
  if (previous === "past_due") return "past_due";
  // Assinou durante o teste: continua "em teste" até a primeira cobrança.
  if (previous === "trialing" && pagarmeStatus === "future") return "trialing";
  return "active";
}

const SUBSCRIPTION_EVENTS = [
  "subscription.created",
  "subscription.updated",
  "subscription.canceled",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.paid",
  "charge.payment_failed",
];

type Outcome = { status: number; body: Json };

async function syncSubscription(
  db: Db,
  api: PagarmeRequest,
  subscriptionId: string,
  type: string,
  /** Loja já identificada pela busca (código da assinatura ou do cliente). */
  storeHint?: string,
) {
  const snap = readSubscription(await api(`/subscriptions/${encodeURIComponent(subscriptionId)}`));
  // Só assinaturas de planos da Shopconect (a conta é a mesma do Tendidesk).
  // O plano da Stone pode ser o mensal ou o semestral do mesmo plano da Shopconect.
  // O id vem da Stone (plan_...); só letras, números e _ entram no filtro.
  const plan =
    snap.planId && /^[A-Za-z0-9_]+$/.test(snap.planId)
      ? await db
          .from("plans")
          .select("id,pagarme_plan_semiannual_id")
          .or(`pagarme_plan_id.eq.${snap.planId},pagarme_plan_semiannual_id.eq.${snap.planId}`)
          .limit(1)
          .maybeSingle()
      : { data: null, error: null };
  if (plan.error) throw new Error(`plans: ${plan.error.message}`);
  if (!plan.data) return { storeId: null, reason: "not_shopconect" };

  const known = await db
    .from("store_subscriptions")
    .select("store_id")
    .eq("pagarme_subscription_id", snap.id)
    .maybeSingle();
  let storeId = (known.data?.store_id as string | undefined) ?? snap.storeId ?? storeHint ?? null;
  // Assinatura feita pelo link de pagamento: o código é o id do link, que a Shopconect registrou.
  if (!storeId && snap.code?.startsWith("pl_")) {
    const link = await db
      .from("billing_checkouts")
      .select("store_id")
      .eq("provider_link_id", snap.code)
      .maybeSingle();
    if (link.error) throw new Error(`billing_checkouts: ${link.error.message}`);
    storeId = (link.data?.store_id as string | undefined) ?? null;
  }
  if (!storeId) return { storeId: null, reason: "without_store" };
  const current = await db
    .from("store_subscriptions")
    .select("status,pagarme_subscription_id")
    .eq("store_id", storeId)
    .maybeSingle();
  if (current.error) throw new Error(`store_subscriptions: ${current.error.message}`);
  if (!current.data) return { storeId: null, reason: "store_not_found" };
  const row = current.data as { status: StoreStatus; pagarme_subscription_id: string | null };

  const same = row.pagarme_subscription_id === snap.id;
  const status = nextStatus(
    snap.status,
    type,
    same || !row.pagarme_subscription_id ? row.status : null,
  );
  // Aviso atrasado de uma assinatura antiga não derruba a atual.
  if (row.pagarme_subscription_id && !same && row.status !== "canceled" && status === "canceled")
    return { storeId, reason: "stale_subscription" };

  const saved = await db
    .from("store_subscriptions")
    .update({
      plan_id: plan.data.id,
      billing_cycle:
        (plan.data as { pagarme_plan_semiannual_id?: string | null }).pagarme_plan_semiannual_id ===
        snap.planId
          ? "semiannual"
          : "monthly",
      status,
      pagarme_subscription_id: snap.id,
      pagarme_customer_id: snap.customerId,
      current_period_end: snap.currentPeriodEnd,
      next_billing_at: snap.nextBillingAt,
      card_brand: snap.cardBrand,
      card_last_digits: snap.cardLastDigits,
      billing_synced_at: new Date().toISOString(),
      last_change_source: "webhook",
    })
    .eq("store_id", storeId);
  if (saved.error) throw new Error(`store_subscriptions.update: ${saved.error.message}`);
  return { storeId, reason: null };
}

async function confirmSetup(db: Db, api: PagarmeRequest, orderId: string) {
  return applySetupOrder(db, await api<Json>(`/orders/${encodeURIComponent(orderId)}`));
}

/** Marca a implantação como paga se o pedido da Stone for o da loja, pago e no valor certo. */
async function applySetupOrder(db: Db, order: Json) {
  const orderId = str(order["id"]) ?? "";
  const code = str(order["code"]) ?? "";
  const storeId = code.startsWith(SETUP_PREFIX) ? code.slice(SETUP_PREFIX.length) : "";
  if (!code.startsWith(SETUP_PREFIX) || !UUID_RE.test(storeId))
    return { storeId: null, reason: "not_setup" };
  const sub = await db
    .from("store_subscriptions")
    .select("setup_fee_status,setup_fee_amount")
    .eq("store_id", storeId)
    .maybeSingle();
  if (sub.error) throw new Error(`store_subscriptions: ${sub.error.message}`);
  if (!sub.data || sub.data.setup_fee_status !== "pending")
    return { storeId, reason: "setup_not_pending" };
  const cents = Math.round(Number(sub.data.setup_fee_amount) * 100);
  if (!verifySetupOrder(order, { storeId, cents })) return { storeId, reason: "setup_unverified" };
  const saved = await db
    .from("store_subscriptions")
    .update({
      setup_fee_status: "paid",
      setup_paid_at: new Date().toISOString(),
      setup_order_id: orderId,
    })
    .eq("store_id", storeId)
    .eq("setup_fee_status", "pending");
  if (saved.error) throw new Error(`store_subscriptions.update: ${saved.error.message}`);
  return { storeId, reason: null };
}

/** Estende o plano da loja se o pedido da Stone for de uma renovação pendente, pago e no valor certo. */
async function applyRenewalOrder(db: Db, order: Json) {
  const orderId = str(order["id"]) ?? "";
  const code = str(order["code"]) ?? "";
  const renewalId = code.startsWith(RENEW_PREFIX) ? code.slice(RENEW_PREFIX.length) : "";
  if (!UUID_RE.test(renewalId)) return { storeId: null, reason: "not_renewal" };
  const row = await db
    .from("plan_renewals")
    .select("store_id,amount_cents,status")
    .eq("id", renewalId)
    .maybeSingle();
  if (row.error) throw new Error(`plan_renewals: ${row.error.message}`);
  if (!row.data) return { storeId: null, reason: "renewal_not_found" };
  const storeId = String(row.data.store_id);
  if (row.data.status === "paid") return { storeId, reason: "already_paid" };
  const cents = Number(row.data.amount_cents);
  if (!verifyRenewalOrder(order, { renewalId, cents }))
    return { storeId, reason: "renewal_unverified" };
  const applied = await db.rpc("apply_plan_renewal", {
    p_renewal: renewalId,
    p_order: orderId,
    p_paid_cents: cents,
  });
  if (applied.error) throw new Error(`apply_plan_renewal: ${applied.error.message}`);
  const reason = (applied.data as { reason?: string | null } | null)?.reason ?? null;
  return { storeId, reason };
}

async function confirmRenewal(db: Db, api: PagarmeRequest, orderId: string) {
  return applyRenewalOrder(db, await api<Json>(`/orders/${encodeURIComponent(orderId)}`));
}

/** Valor em centavos do aviso, quando vier (sem nenhum outro dado do cliente). */
function eventAmount(data: unknown): number | null {
  if (!isRecord(data)) return null;
  const v = data["amount"] ?? data["paid_amount"];
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

/** Registro append-only dos avisos: uma linha por etapa; repetir o aviso não duplica. */
async function logEvent(
  db: Db,
  row: {
    event_id: string;
    stage: "received" | "processed" | "failed";
    type: string;
    store_id?: string | null;
    subscription_id?: string | null;
    amount_cents?: number | null;
    detail?: string | null;
  },
) {
  // Falha ao registrar não derruba o processamento (o billing_events segue como antes).
  await db
    .from("billing_event_log")
    .upsert(row, { onConflict: "event_id,stage", ignoreDuplicates: true })
    .then(
      () => undefined,
      () => undefined,
    );
}

/** Processa um aviso da Stone. Avisos repetidos são ignorados; falha real devolve 500 (a Stone reenvia). */
export async function processEvent(
  db: Db,
  api: PagarmeRequest,
  payload: unknown,
): Promise<Outcome> {
  if (!isRecord(payload)) return { status: 400, body: { error: "Corpo inválido." } };
  const eventId = str(payload["id"]);
  const type = str(payload["type"]);
  if (!eventId || !type) return { status: 400, body: { error: "Aviso sem id ou tipo." } };

  const orderId = setupOrderId(type, payload["data"]);
  const renewalId = renewalOrderId(type, payload["data"]);
  const subscriptionId = SUBSCRIPTION_EVENTS.includes(type)
    ? extractSubscriptionId(type, payload["data"])
    : null;
  if (!orderId && !renewalId && !subscriptionId)
    return { status: 200, body: { ok: true, ignored: true } };
  await logEvent(db, {
    event_id: eventId,
    stage: "received",
    type,
    subscription_id: subscriptionId,
    amount_cents: eventAmount(payload["data"]),
  });

  const known = await db
    .from("billing_events")
    .select("processed_at")
    .eq("id", eventId)
    .maybeSingle();
  if (known.data?.processed_at) return { status: 200, body: { ok: true, duplicate: true } };
  if (!known.data) {
    const inserted = await db
      .from("billing_events")
      .insert({ id: eventId, type, subscription_id: subscriptionId });
    if (inserted.error && inserted.error.code !== "23505")
      throw new Error(`billing_events.insert: ${inserted.error.message}`);
  }
  try {
    const result = orderId
      ? await confirmSetup(db, api, orderId)
      : renewalId
        ? await confirmRenewal(db, api, renewalId)
        : await syncSubscription(db, api, subscriptionId!, type);
    await db
      .from("billing_events")
      .update({
        processed_at: new Date().toISOString(),
        store_id: result.storeId,
        error: result.reason,
      })
      .eq("id", eventId);
    await logEvent(db, {
      event_id: eventId,
      stage: "processed",
      type,
      store_id: result.storeId,
      subscription_id: subscriptionId,
      detail: result.reason,
    });
    return { status: 200, body: { ok: true, reason: result.reason } };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db
      .from("billing_events")
      .update({ error: message.slice(0, 500) })
      .eq("id", eventId);
    await logEvent(db, {
      event_id: eventId,
      stage: "failed",
      type,
      subscription_id: subscriptionId,
      detail: message.slice(0, 500),
    });
    throw error;
  }
}

type Listed = { data?: unknown[] };
const listOf = (r: Listed | null | undefined) =>
  Array.isArray(r?.data) ? r.data.filter(isRecord) : [];

/**
 * Confere direto na Stone (sem depender do aviso) a implantação e a assinatura de uma loja.
 * apis: o endereço principal e, com chave de teste, também o ambiente de testes.
 */
export async function syncStore(
  db: Db,
  apis: PagarmeRequest[],
  storeId: string,
  /** Anotações do que foi encontrado (para a Central diagnosticar). Sem dados de cartão. */
  notes: string[] = [],
) {
  const row = await db
    .from("store_subscriptions")
    .select("setup_fee_status,pagarme_subscription_id")
    .eq("store_id", storeId)
    .maybeSingle();
  if (row.error) throw new Error(`store_subscriptions: ${row.error.message}`);
  if (!row.data) {
    notes.push("A loja não tem assinatura cadastrada.");
    return { setup: null, subscription: null, renewal: null };
  }
  notes.push(`Implantação no banco: ${String(row.data.setup_fee_status)}.`);
  let setup: string | null = null;
  let subscription: string | null = null;
  let renewal: string | null = null;

  // Renovações por Pix/boleto ainda pendentes (das últimas 2 semanas): confere o pedido na Stone.
  const pending = await db
    .from("plan_renewals")
    .select("id")
    .eq("store_id", storeId)
    .eq("status", "pending")
    .gte("created_at", new Date(Date.now() - 14 * 86_400_000).toISOString());
  if (!pending.error)
    for (const { id } of (pending.data ?? []) as { id: string }[]) {
      for (const api of apis) {
        let orders: Json[] = [];
        try {
          orders = listOf(
            await api<Listed>(`/orders?code=${encodeURIComponent(renewalOrderCode(id))}&size=5`),
          );
        } catch {
          continue;
        }
        const paid = orders.find((o) => o["status"] === "paid");
        if (!paid) continue;
        const result = await applyRenewalOrder(db, paid);
        notes.push(`Renovação ${id}: ${result.reason ?? "paga"}.`);
        if (result.reason === null) renewal = "paid";
        break;
      }
    }

  if (row.data.setup_fee_status === "pending") {
    const code = encodeURIComponent(setupOrderCode(storeId));
    for (const [i, api] of apis.entries()) {
      const env = i === 0 ? "principal" : "testes";
      let orders: Json[] = [];
      try {
        orders = listOf(await api<Listed>(`/orders?code=${code}&size=10`));
        // Pedido de link de pagamento pode vir com outro código: procura o id da loja nos pagos recentes.
        if (!orders.length)
          orders = listOf(await api<Listed>("/orders?status=paid&size=30")).filter((o) =>
            String(o["code"] ?? "").includes(storeId),
          );
        notes.push(`Stone (${env}): ${orders.length} pedido(s) da implantação.`);
        if (!orders.length) {
          const recent = listOf(await api<Listed>("/orders?status=paid&size=5"));
          notes.push(
            `Stone (${env}): pagos recentes: ${
              recent
                .map((o) => `${String(o["code"] ?? "sem código")} · ${String(o["amount"] ?? "?")}`)
                .join("; ") || "nenhum"
            }.`,
          );
        }
      } catch (e) {
        notes.push(
          `Stone (${env}): erro ao consultar pedidos: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      for (const order of orders) {
        if (order["status"] !== "paid") {
          notes.push(`Pedido ${String(order["id"])}: situação ${String(order["status"])}.`);
          continue;
        }
        const result = await applySetupOrder(db, order);
        notes.push(`Pedido ${String(order["id"])}: ${result.reason ?? "marcado como pago"}.`);
        if (result.reason === null) setup = "paid";
      }
      if (setup) break;
    }
  }

  if (!row.data.pagarme_subscription_id) {
    for (const [i, api] of apis.entries()) {
      const env = i === 0 ? "principal" : "testes";
      const get = (path: string) => api<Listed>(path).then(listOf);
      const found = new Map<string, Json>();
      try {
        // Links de assinatura criados para a loja: a Stone usa o id do link como código.
        const links = await db
          .from("billing_checkouts")
          .select("provider_link_id")
          .eq("store_id", storeId)
          .eq("kind", "subscription");
        if (links.error) throw new Error(`billing_checkouts: ${links.error.message}`);
        const linkIds = new Set(
          (links.data ?? []).map((l) =>
            String((l as { provider_link_id: string }).provider_link_id),
          ),
        );
        for (const link of linkIds)
          for (const x of await get(`/subscriptions?code=${encodeURIComponent(link)}&size=10`))
            found.set(String(x["id"]), x);
        for (const x of await get(`/subscriptions?code=${encodeURIComponent(storeId)}&size=10`))
          found.set(String(x["id"]), x);
        for (const c of await get(`/customers?code=${encodeURIComponent(storeId)}&size=10`)) {
          const id = str(c["id"]);
          if (!id) continue;
          for (const x of await get(`/subscriptions?customer_id=${encodeURIComponent(id)}&size=10`))
            found.set(String(x["id"]), x);
        }
        // Último recurso: assinaturas recentes com o id da loja no código.
        if (!found.size)
          for (const x of await get("/subscriptions?size=30"))
            if (readSubscription(x).storeId === storeId || linkIds.has(String(x["code"] ?? "")))
              found.set(String(x["id"]), x);
        notes.push(`Stone (${env}): ${found.size} assinatura(s) da loja.`);
        if (!found.size) {
          const recent = await get("/subscriptions?size=5");
          notes.push(
            `Stone (${env}): assinaturas recentes: ${
              recent
                .map((x) => {
                  const c = isRecord(x["customer"]) ? x["customer"] : {};
                  return `${String(x["id"])} · código ${String(x["code"] ?? "-")} · cliente ${String(c["code"] ?? "-")} · ${String(x["status"])}`;
                })
                .join("; ") || "nenhuma"
            }.`,
          );
        }
      } catch (e) {
        notes.push(
          `Stone (${env}): erro ao consultar assinaturas: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      const latest = [...found.values()]
        .filter((x) => x["status"] !== "canceled" && str(x["id"])?.startsWith("sub_"))
        .sort((x, y) =>
          String(y["created_at"] ?? "").localeCompare(String(x["created_at"] ?? "")),
        )[0];
      if (latest) {
        const result = await syncSubscription(db, api, String(latest["id"]), "sync", storeId);
        notes.push(`Assinatura ${String(latest["id"])}: ${result.reason ?? "registrada"}.`);
        if (result.reason === null) subscription = "synced";
        break;
      }
    }
  }
  return { setup, subscription, renewal };
}
