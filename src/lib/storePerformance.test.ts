import { describe, expect, it } from "vitest";
import { biggestDrop, canCompare, change, percent } from "./storePerformance";

const totals = { visits: 100, product_views: 60, carts: 6, checkouts: 5, payments: 4, paid: 3 };

describe("desempenho", () => {
  it("percentual e variação sem dividir por zero", () => {
    expect(percent(1, 0)).toBe(0);
    expect(percent(1, 3)).toBe(33);
    expect(change(5, 0)).toBeNull();
    expect(change(12, 10)).toBe("+20%");
    expect(change(9, 10)).toBe("-10%");
    expect(change(10, 10)).toBe("sem mudança");
  });
  it("aponta a maior perda só com volume suficiente", () => {
    expect(biggestDrop(totals)).toMatchObject({ to: "Colocaram no carrinho", lost: 90 });
    expect(biggestDrop({ ...totals, visits: 5 })).toBeNull();
  });
  it("só compara com período anterior medido por inteiro", () => {
    const previous_from = "2026-12-08T03:00:00Z";
    expect(canCompare({ since: "2026-12-01T00:00:00Z", previous_from })).toBe(true);
    expect(canCompare({ since: "2026-12-10T00:00:00Z", previous_from })).toBe(false);
    expect(canCompare({ since: null, previous_from })).toBe(false);
  });
});
