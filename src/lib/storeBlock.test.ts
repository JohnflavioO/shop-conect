import { describe, expect, it } from "vitest";
import { storeBlock } from "./storeBlock";

const now = Date.parse("2026-12-19T12:00:00Z");
const base = {
  store_status: "active",
  suspension_reason: null,
  subscription_status: "trialing",
  trial_ends_at: "2026-12-20T12:00:00Z",
  subscribed: false,
};

describe("storeBlock", () => {
  it("teste em andamento: liberado", () => {
    expect(storeBlock(base, now).blocked).toBe(false);
  });
  it("teste venceu agora: bloqueia mesmo antes da varredura", () => {
    expect(storeBlock({ ...base, trial_ends_at: "2026-12-19T11:59:00Z" }, now)).toEqual({
      blocked: true,
      reason: "trial_ended",
      canPay: true,
    });
  });
  it("teste vencido mas com assinatura no cartão: liberado", () => {
    expect(
      storeBlock({ ...base, trial_ends_at: "2026-12-19T11:59:00Z", subscribed: true }, now).blocked,
    ).toBe(false);
  });
  it("suspensa pela Central: bloqueia sem oferecer pagamento", () => {
    expect(
      storeBlock({ ...base, store_status: "suspended", suspension_reason: "manual" }, now),
    ).toEqual({ blocked: true, reason: "manual", canPay: false });
  });
  it("pagamento atrasado: bloqueia e oferece pagar", () => {
    expect(
      storeBlock(
        {
          ...base,
          store_status: "suspended",
          suspension_reason: "past_due",
          subscription_status: "past_due",
        },
        now,
      ),
    ).toEqual({ blocked: true, reason: "past_due", canPay: true });
  });
});
