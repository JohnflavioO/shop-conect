import { describe, expect, it } from "vitest";
import { storeSituation, type SituationInput } from "./storeSituation";

const NOW = new Date("2026-12-12T12:00:00Z").getTime();
const inDays = (n: number) => new Date(NOW + n * 86_400_000).toISOString();
const base: SituationInput = {
  status: "active",
  subscription_status: "trialing",
  trial_ends_at: inDays(13),
  current_period_end: null,
};

describe("storeSituation", () => {
  it("suspensa mostra o motivo gravado, não o deduzido", () => {
    const s = storeSituation(
      { ...base, status: "suspended", setup_fee_status: "pending", suspension_reason: "manual" },
      NOW,
    );
    expect(s.label).toBe("Suspensa");
    expect(s.detail).toBe("fora do ar: decisão da Central");
  });
  it("suspensa por atraso diz o motivo certo", () => {
    const s = storeSituation(
      {
        ...base,
        status: "suspended",
        subscription_status: "past_due",
        suspension_reason: "past_due",
      },
      NOW,
    );
    expect(s.detail).toBe("fora do ar: pagamento atrasado");
  });
  it("em teste conta os dias e pede atenção perto do fim", () => {
    expect(storeSituation(base, NOW)).toMatchObject({
      key: "trialing",
      detail: "acaba em 13 dias",
      attention: false,
    });
    expect(storeSituation({ ...base, trial_ends_at: inDays(2) }, NOW).attention).toBe(true);
  });
  it("teste que passou da data vira 'Teste vencido'", () => {
    expect(storeSituation({ ...base, trial_ends_at: inDays(-4) }, NOW)).toMatchObject({
      key: "trial_over",
      detail: "acabou há 4 dias, sem pagamento",
    });
  });
  it("atrasada mostra há quantos dias venceu", () => {
    const s = storeSituation(
      { ...base, subscription_status: "past_due", current_period_end: inDays(-3) },
      NOW,
    );
    expect(s).toMatchObject({ key: "past_due", detail: "venceu há 3 dias", attention: true });
  });
  it("cortesia e cancelada não pedem atenção", () => {
    expect(storeSituation({ ...base, subscription_status: "courtesy" }, NOW).attention).toBe(false);
    expect(storeSituation({ ...base, status: "canceled" }, NOW).key).toBe("canceled");
  });
});

describe("suspensa sem motivo gravado", () => {
  it("teste grátis vencido aparece como motivo", async () => {
    const { storeSituation } = await import("./storeSituation");
    const s = storeSituation(
      {
        status: "suspended",
        subscription_status: "trialing",
        trial_ends_at: "2026-12-10T12:00:00Z",
        current_period_end: null,
      },
      Date.parse("2026-12-19T12:00:00Z"),
    );
    expect(s.detail).toBe("fora do ar: teste grátis acabou em 10/12");
  });
});
