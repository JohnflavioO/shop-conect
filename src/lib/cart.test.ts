import { describe, expect, it } from "vitest";
import { canSell, cartReminderDue, clampQty } from "./cart";

describe("clampQty", () => {
  it("não permite quantidade acima do estoque", () => expect(clampQty(9, 3)).toBe(3));
  it("mínimo de 1 unidade", () => expect(clampQty(0, 5)).toBe(1));
  it("sem estoque informado não limita", () => expect(clampQty(7, null)).toBe(7));
});

describe("disponibilidade com confirmação de estoque", () => {
  it("bloqueia estoque não informado ou zerado", () => {
    expect(canSell({ stock: null })).toBe(false);
    expect(canSell({ stock: 0 })).toBe(false);
  });
  // Desde "Liberar compras conforme estoque", a venda depende só do estoque positivo.
  it("vende com estoque positivo", () => {
    expect(canSell({ stock: 5 })).toBe(true);
  });
  it("bloqueia quando o produto está marcado como indisponível", () => {
    expect(canSell({ stock: 5, inStock: false })).toBe(false);
  });
});

describe("aviso de carrinho esquecido", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  it("avisa com itens e última mudança há mais de 1 hora", () => {
    expect(cartReminderDue(2, now - 61 * 60_000, now)).toBe(true);
    expect(cartReminderDue(2, now - 30 * 60_000, now)).toBe(false);
    expect(cartReminderDue(0, now - 5 * 3_600_000, now)).toBe(false);
    expect(cartReminderDue(1, null, now)).toBe(false);
  });
});
