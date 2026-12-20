import type { SetupFeeStatus, SubscriptionStatus } from "@/lib/plans";

/**
 * Fonte única da Central: situação da loja, da assinatura e do teste, métricas e fila de ação.
 * Visão geral, tela Lojas e ficha leem daqui. Funções puras, testadas em centralOps.test.ts.
 */

export type SuspensionReason = "trial_ended" | "past_due" | "setup_fee_pending" | "manual";
export type ChangeSource = "system" | "webhook" | "manual";

export type OpsStore = {
  id: string;
  name: string;
  created_at: string;
  status: "active" | "suspended" | "canceled";
  subscription_status: SubscriptionStatus | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
  setup_fee_status?: SetupFeeStatus;
  internal?: boolean;
  suspension_reason?: SuspensionReason | null;
  suspension_note?: string | null;
  suspended_at?: string | null;
  suspension_source?: ChangeSource | null;
  contracted_price?: number | string | null;
  setup_fee_amount?: number | string | null;
  next_billing_at?: string | null;
  published_products?: number;
  has_payment?: boolean;
  has_shipping?: boolean;
};

const DAY = 86_400_000;
const daysTo = (iso: string | null | undefined, now: number) =>
  iso ? Math.ceil((new Date(iso).getTime() - now) / DAY) : null;
const money = (v: number | string | null | undefined) => (v == null ? 0 : Number(v) || 0);

export const SUSPENSION_LABEL: Record<SuspensionReason, string> = {
  trial_ended: "teste acabou",
  past_due: "pagamento atrasado",
  setup_fee_pending: "implantação a pagar",
  manual: "decisão da Central",
};
/**
 * Motivo da suspensão: o gravado; sem ele, teste grátis vencido (dado da própria loja);
 * só então "motivo não registrado".
 */
export function suspensionText(
  s: {
    suspension_reason?: SuspensionReason | null;
    subscription_status: string | null;
    trial_ends_at: string | null;
  },
  now = Date.now(),
): string {
  if (s.suspension_reason) return SUSPENSION_LABEL[s.suspension_reason];
  if (
    s.subscription_status === "trialing" &&
    s.trial_ends_at &&
    new Date(s.trial_ends_at).getTime() <= now
  )
    return `teste grátis acabou em ${new Date(s.trial_ends_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`;
  return "motivo não registrado";
}
export const SOURCE_LABEL: Record<ChangeSource, string> = {
  system: "sistema",
  webhook: "aviso da Stone",
  manual: "Central",
};

export type SubscriptionKey =
  "trialing" | "trial_over" | "active" | "past_due" | "canceled" | "courtesy" | "no_plan";

export type StoreStatusView = {
  store: {
    key: OpsStore["status"];
    label: string;
    /** Motivo principal gravado na suspensão (nunca deduzido). */
    reason: string | null;
    since: string | null;
    source: string | null;
  };
  subscription: { key: SubscriptionKey; label: string };
  trial: { endsAt: string | null; daysLeft: number | null } | null;
  /** Todos os problemas atuais (a ficha mostra todos; o motivo principal é o gravado). */
  problems: string[];
};

export function storeStatus(s: OpsStore, now = Date.now()): StoreStatusView {
  const trialDays = daysTo(s.trial_ends_at, now);
  const subKey: SubscriptionKey =
    s.subscription_status === "trialing"
      ? trialDays !== null && trialDays < 0
        ? "trial_over"
        : "trialing"
      : s.subscription_status === "active" ||
          s.subscription_status === "past_due" ||
          s.subscription_status === "canceled" ||
          s.subscription_status === "courtesy"
        ? s.subscription_status
        : "no_plan";
  const subLabel: Record<SubscriptionKey, string> = {
    trialing: "Em teste",
    trial_over: "Teste acabou",
    active: "Em dia",
    past_due: "Atrasada",
    canceled: "Cancelada",
    courtesy: "Cortesia",
    no_plan: "Sem plano",
  };
  const problems: string[] = [];
  if (subKey === "trial_over") problems.push("teste acabou sem pagamento");
  if (subKey === "past_due") problems.push("pagamento atrasado");
  if (s.setup_fee_status === "pending") problems.push("implantação a pagar");
  if (subKey === "no_plan" || subKey === "canceled") problems.push("sem assinatura ativa");
  if (s.published_products === 0) problems.push("sem produto publicado");
  if (s.has_payment === false) problems.push("sem pagamento conectado");
  if (s.has_shipping === false) problems.push("sem entrega ativa");

  const suspended = s.status === "suspended";
  return {
    store: {
      key: s.status,
      label: s.status === "active" ? "No ar" : suspended ? "Suspensa" : "Cancelada",
      reason: suspended ? suspensionText(s, now) : null,
      since: suspended ? (s.suspended_at ?? null) : null,
      source: suspended && s.suspension_source ? SOURCE_LABEL[s.suspension_source] : null,
    },
    subscription: { key: subKey, label: subLabel[subKey] },
    trial:
      subKey === "trialing" || subKey === "trial_over"
        ? { endsAt: s.trial_ends_at, daysLeft: trialDays }
        : null,
    problems,
  };
}

export type CentralMetrics = {
  /** Lojas externas (sem as internas). */
  total: number;
  live: number;
  /** No ar com assinatura em dia ou cortesia. */
  payingActive: number;
  /** No ar e em teste dentro do prazo. */
  trialing: number;
  /** No ar com pendência: teste acabou, atrasada ou sem plano. */
  livePending: number;
  suspended: number;
  canceled: number;
  /** Receita mensal recorrente em dia: valor contratado das assinaturas em dia. */
  mrr: number;
  /** Receita em risco: valor contratado das assinaturas atrasadas. */
  mrrAtRisk: number;
  pastDueCount: number;
  internal: number;
};

export function centralMetrics(rows: OpsStore[], now = Date.now()): CentralMetrics {
  const m: CentralMetrics = {
    total: 0,
    live: 0,
    payingActive: 0,
    trialing: 0,
    livePending: 0,
    suspended: 0,
    canceled: 0,
    mrr: 0,
    mrrAtRisk: 0,
    pastDueCount: 0,
    internal: 0,
  };
  for (const s of rows) {
    if (s.internal) {
      m.internal++;
      continue;
    }
    m.total++;
    const sub = storeStatus(s, now).subscription.key;
    if (s.status === "canceled") m.canceled++;
    else if (s.status === "suspended") m.suspended++;
    else {
      m.live++;
      if (sub === "active" || sub === "courtesy") m.payingActive++;
      else if (sub === "trialing") m.trialing++;
      else m.livePending++;
    }
    if (s.status === "canceled") continue;
    if (sub === "active") m.mrr += money(s.contracted_price);
    if (sub === "past_due") {
      m.pastDueCount++;
      m.mrrAtRisk += money(s.contracted_price);
    }
  }
  return m;
}

export type AttentionKind =
  | "trial_over"
  | "trial_ending"
  | "past_due"
  | "setup_fee"
  | "renewal"
  | "no_products"
  | "no_payment"
  | "no_shipping";
export type AttentionLevel = "urgent" | "soon" | "setup";
export type AttentionItem = {
  kind: AttentionKind;
  level: AttentionLevel;
  text: string;
  /** Valor ligado ao item (mensalidade, implantação), quando houver. */
  amount?: number;
  /** Data que ordena dentro do nível (mais cedo primeiro). */
  at?: string | null;
};
export type AttentionGroup = { store: OpsStore; level: AttentionLevel; items: AttentionItem[] };
export type Snooze = { store_id: string; kind: string; until: string };

/** Loja recém-criada não gera alerta de configuração antes desta idade. */
export const SETUP_MIN_AGE_DAYS = 2;
const LEVEL_RANK: Record<AttentionLevel, number> = { urgent: 0, soon: 1, setup: 2 };
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

/** Itens da loja; loja suspensa ou cancelada não é urgência (está pelo motivo registrado). */
export function attentionItems(s: OpsStore, now = Date.now()): AttentionItem[] {
  if (s.status !== "active") return [];
  const items: AttentionItem[] = [];
  const st = storeStatus(s, now);
  if (!s.internal) {
    const d = st.trial?.daysLeft ?? null;
    if (st.subscription.key === "trial_over")
      items.push({
        kind: "trial_over",
        level: "urgent",
        text: `Teste acabou em ${shortDate(s.trial_ends_at!)} e a loja segue no ar`,
        at: s.trial_ends_at,
      });
    else if (st.subscription.key === "trialing" && d !== null && d <= 3)
      items.push({
        kind: "trial_ending",
        level: "urgent",
        text: d === 0 ? "Teste acaba hoje" : `Teste acaba em ${d} dia${d === 1 ? "" : "s"}`,
        at: s.trial_ends_at,
      });
    if (st.subscription.key === "past_due")
      items.push({
        kind: "past_due",
        level: "urgent",
        text: "Pagamento atrasado",
        amount: money(s.contracted_price),
        at: s.current_period_end,
      });
    if (s.setup_fee_status === "pending")
      items.push({
        kind: "setup_fee",
        level: "urgent",
        text: "Implantação a pagar",
        amount: money(s.setup_fee_amount),
      });
    const renew = s.next_billing_at ?? s.current_period_end;
    const r = daysTo(renew, now);
    if (st.subscription.key === "active" && renew && r !== null && r >= 0 && r <= 7)
      items.push({
        kind: "renewal",
        level: "soon",
        text: `Renova em ${shortDate(renew)}`,
        amount: money(s.contracted_price),
        at: renew,
      });
  }
  const age = (now - new Date(s.created_at).getTime()) / DAY;
  if (age >= SETUP_MIN_AGE_DAYS) {
    if (s.published_products === 0)
      items.push({ kind: "no_products", level: "setup", text: "Sem produto publicado" });
    if (s.has_payment === false)
      items.push({ kind: "no_payment", level: "setup", text: "Sem pagamento conectado" });
    if (s.has_shipping === false)
      items.push({ kind: "no_shipping", level: "setup", text: "Sem entrega ativa" });
  }
  return items;
}

const snoozed = (snoozes: Snooze[], storeId: string, kind: string, now: number) =>
  snoozes.some(
    (z) => z.store_id === storeId && z.kind === kind && new Date(z.until).getTime() > now,
  );

/**
 * Fila agrupada por loja, ordenada pela urgência maior. Itens adiados somem até a data.
 * Lojas internas ficam fora; ficam no aviso separado (internalWarnings).
 */
export function attentionQueue(
  rows: OpsStore[],
  snoozes: Snooze[] = [],
  now = Date.now(),
): AttentionGroup[] {
  return group(
    rows.filter((s) => !s.internal),
    snoozes,
    now,
  );
}

/** Problemas operacionais das lojas internas (pagamento, entrega, produtos). */
export function internalWarnings(
  rows: OpsStore[],
  snoozes: Snooze[] = [],
  now = Date.now(),
): AttentionGroup[] {
  return group(
    rows.filter((s) => s.internal),
    snoozes,
    now,
  );
}

function group(rows: OpsStore[], snoozes: Snooze[], now: number): AttentionGroup[] {
  const groups: AttentionGroup[] = [];
  for (const store of rows) {
    const items = attentionItems(store, now)
      .filter((i) => !snoozed(snoozes, store.id, i.kind, now))
      .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level]);
    if (items.length) groups.push({ store, level: items[0]!.level, items });
  }
  const first = (g: AttentionGroup) =>
    Math.min(
      ...g.items
        .filter((i) => i.level === g.level)
        .map((i) => (i.at ? new Date(i.at).getTime() : Number.MAX_SAFE_INTEGER)),
    );
  return groups.sort(
    (a, b) =>
      LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
      first(a) - first(b) ||
      a.store.name.localeCompare(b.store.name),
  );
}
