import { describe, expect, it } from "vitest";
import {
  attentionQueue,
  centralMetrics,
  internalWarnings,
  storeStatus,
  type OpsStore,
} from "./centralOps";

const NOW = new Date("2026-12-12T12:00:00Z").getTime();
const inDays = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
let n = 0;
const store = (o: Partial<OpsStore> = {}): OpsStore => ({
  id: `s${++n}`,
  name: `Loja ${n}`,
  created_at: inDays(-30),
  status: "active",
  subscription_status: "trialing",
  trial_ends_at: inDays(10),
  current_period_end: null,
  published_products: 5,
  has_payment: true,
  has_shipping: true,
  contracted_price: 59.9,
  ...o,
});

describe("storeStatus: loja, assinatura e teste separados", () => {
  const lojas = ["active", "suspended", "canceled"] as const;
  const subs = ["trialing", "active", "past_due", "canceled", "courtesy", null] as const;
  for (const status of lojas)
    for (const sub of subs)
      for (const trial of [inDays(5), inDays(-2)])
        it(`${status} / ${sub ?? "sem plano"} / teste ${trial > inDays(0) ? "no prazo" : "acabado"}`, () => {
          const v = storeStatus(
            store({ status, subscription_status: sub, trial_ends_at: trial }),
            NOW,
          );
          expect(v.store.key).toBe(status);
          if (sub === "trialing")
            expect(v.subscription.key).toBe(trial < inDays(0) ? "trial_over" : "trialing");
          else expect(v.subscription.key).toBe(sub ?? "no_plan");
          expect(v.trial !== null).toBe(sub === "trialing");
          expect(v.store.reason !== null).toBe(status === "suspended");
        });

  it("suspensa mostra o motivo gravado, não o deduzido", () => {
    const v = storeStatus(
      store({
        status: "suspended",
        subscription_status: "past_due",
        setup_fee_status: "pending",
        suspension_reason: "manual",
        suspension_source: "manual",
        suspended_at: inDays(-1),
      }),
      NOW,
    );
    expect(v.store.reason).toBe("decisão da Central");
    expect(v.store.source).toBe("Central");
    expect(v.problems).toEqual(
      expect.arrayContaining(["pagamento atrasado", "implantação a pagar"]),
    );
  });

  it("suspensa sem motivo gravado diz isso, sem inventar", () => {
    expect(storeStatus(store({ status: "suspended" }), NOW).store.reason).toBe(
      "motivo não registrado",
    );
  });
});

describe("centralMetrics", () => {
  const rows = [
    store({ subscription_status: "active", contracted_price: 59.9 }),
    store({ subscription_status: "courtesy", contracted_price: 139 }),
    store({ subscription_status: "trialing" }),
    store({ subscription_status: "trialing", trial_ends_at: inDays(-1) }),
    store({ subscription_status: "past_due", contracted_price: 139 }),
    store({ status: "suspended", subscription_status: "trialing", trial_ends_at: inDays(-5) }),
    store({ status: "canceled", subscription_status: "active", contracted_price: 200 }),
    store({ internal: true, subscription_status: "active", contracted_price: 999 }),
  ];
  const m = centralMetrics(rows, NOW);

  it("fecha com o total externo", () => {
    expect(m.total).toBe(7);
    expect(m.payingActive + m.trialing + m.livePending + m.suspended + m.canceled).toBe(m.total);
    expect(m.live).toBe(m.payingActive + m.trialing + m.livePending);
    expect(m).toMatchObject({
      payingActive: 2,
      trialing: 1,
      livePending: 2,
      suspended: 1,
      canceled: 1,
    });
  });

  it("loja interna fora dos números", () => {
    expect(m.internal).toBe(1);
    expect(m.mrr).toBeCloseTo(59.9);
  });

  it("receita pelo valor contratado; cortesia fora; atrasada em risco", () => {
    expect(m.mrr).toBeCloseTo(59.9);
    expect(m.mrrAtRisk).toBe(139);
    expect(m.pastDueCount).toBe(1);
  });
});

describe("attentionQueue", () => {
  it("teste acabado com loja no ar é urgente; com loja suspensa não entra", () => {
    const live = store({ trial_ends_at: inDays(-1) });
    const off = store({
      status: "suspended",
      trial_ends_at: inDays(-1),
      suspension_reason: "trial_ended",
    });
    const q = attentionQueue([live, off], [], NOW);
    expect(q.map((g) => g.store.id)).toEqual([live.id]);
    expect(q[0]!.items[0]!.kind).toBe("trial_over");
  });

  it("agrupa por loja e ordena pela urgência maior", () => {
    const multi = store({
      subscription_status: "past_due",
      contracted_price: 139,
      published_products: 0,
      has_payment: false,
    });
    const setupOnly = store({ has_shipping: false });
    const renew = store({ subscription_status: "active", next_billing_at: inDays(3) });
    const q = attentionQueue([setupOnly, renew, multi], [], NOW);
    expect(q.map((g) => g.store.id)).toEqual([multi.id, renew.id, setupOnly.id]);
    expect(q[0]!.items.map((i) => i.kind)).toEqual(["past_due", "no_products", "no_payment"]);
    expect(q[0]!.items[0]!.amount).toBe(139);
  });

  it("configuração incompleta espera a idade mínima e ignora domínio", () => {
    const nova = store({ created_at: inDays(0), published_products: 0, has_payment: false });
    expect(attentionQueue([nova], [], NOW)).toEqual([]);
  });

  it("item adiado some e volta na data", () => {
    const s = store({ published_products: 0 });
    const snooze = [{ store_id: s.id, kind: "no_products", until: inDays(2) }];
    expect(attentionQueue([s], snooze, NOW)).toEqual([]);
    expect(attentionQueue([s], snooze, NOW + 3 * 86_400_000)).toHaveLength(1);
  });

  it("loja interna fora da fila externa, com aviso separado só operacional", () => {
    const bewe = store({ internal: true, subscription_status: "past_due", has_payment: false });
    expect(attentionQueue([bewe], [], NOW)).toEqual([]);
    const w = internalWarnings([bewe], [], NOW);
    expect(w[0]!.items.map((i) => i.kind)).toEqual(["no_payment"]);
  });
});
