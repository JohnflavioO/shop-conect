import { describe, expect, it } from "vitest";
import { orderShelves, PROMO_SHELF, shelfOrderOf } from "./homeShelfOrder";

describe("ordem da vitrine", () => {
  const keys = [PROMO_SHELF, "Óculos de Sol", "Óculos Esportivo"];
  it("sem ordem salva, promoções primeiro e depois as categorias", () => {
    expect(orderShelves(keys, [])).toEqual(keys);
  });
  it("segue a ordem salva e põe o que é novo no fim", () => {
    expect(orderShelves([...keys, "Bolsas"], ["Óculos Esportivo", PROMO_SHELF, "Apagada"])).toEqual(
      ["Óculos Esportivo", PROMO_SHELF, "Óculos de Sol", "Bolsas"],
    );
  });
  it("lê só textos da ordem gravada", () => {
    expect(shelfOrderOf({ order: ["A", 1, null, "B"] })).toEqual(["A", "B"]);
    expect(shelfOrderOf(null)).toEqual([]);
  });
});
