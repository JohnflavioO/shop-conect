import { describe, expect, it } from "vitest";
import { categoriesOf, filterCatalog, type CatalogProduct } from "./catalog";
import { withPromotions } from "./supabaseCatalog";
import { promotionMenuLabelOf } from "./promotionMenuLabel";

const product = (over: Partial<CatalogProduct>): CatalogProduct => ({
  slug: "p-1",
  name: "Óculos X",
  brand: null,
  sku: "OX-1",
  category: "Óculos",
  description: null,
  specs: [],
  images: [],
  inStock: null,
  stock: null,
  customerPrice: 129.9,
  currency: "BRL",
  colorsEnabled: false,
  colors: [],
  ...over,
});

describe("catalog filters", () => {
  it("filters by text, SKU, category and keeps unknown availability", () => {
    const list = [
      product({}),
      product({ slug: "p-2", name: "Colar", sku: "C-2", category: "Colares" }),
    ];
    expect(filterCatalog(list, { q: "ox-1" }).map((p) => p.slug)).toEqual(["p-1"]);
    expect(filterCatalog(list, { categoria: "Colares" }).map((p) => p.slug)).toEqual(["p-2"]);
    expect(filterCatalog(list, { disponivel: true })).toHaveLength(2);
    expect(categoriesOf(list)).toEqual(["Colares", "Óculos"]);
    expect(categoriesOf(list, ["óculos"])).toEqual(["Óculos", "Colares"]);
  });
  it("hides only products known to be out of stock", () => {
    const list = [product({ inStock: false }), product({ slug: "p-2", inStock: true })];
    expect(filterCatalog(list, { disponivel: true }).map((p) => p.slug)).toEqual(["p-2"]);
  });
  it("applies active promotions and filters the promotion menu", () => {
    const list = withPromotions(
      [product({}), product({ slug: "p-2", customerPrice: 50 })],
      [
        { product_id: "p-1", promo_price: "99.90" },
        { product_id: "p-2", promo_price: "60.00" },
      ],
    );
    expect(list[0]).toMatchObject({ customerPrice: 99.9, originalPrice: 129.9 });
    expect(list[1]?.originalPrice).toBeUndefined();
    expect(filterCatalog(list, { promocao: true }).map((p) => p.slug)).toEqual(["p-1"]);
  });
});

describe("promotion menu name", () => {
  it("uses the saved name or falls back to the default", () => {
    expect(promotionMenuLabelOf({ label: "  Ofertas " })).toBe("Ofertas");
    expect(promotionMenuLabelOf({ label: "" })).toBe("Promoção");
    expect(promotionMenuLabelOf(null)).toBe("Promoção");
  });
});
