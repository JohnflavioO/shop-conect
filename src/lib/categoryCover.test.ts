import { describe, expect, it } from "vitest";
import { categoryCover, coverMap } from "./categoryCover";

const products = [
  { category: "Óculos Esportivo", images: ["https://x/primeiro.jpg", "https://x/segundo.jpg"] },
  { category: "Óculos de Sol", images: ["https://x/sol.jpg"] },
];

describe("foto do círculo da categoria", () => {
  it("usa a foto escolhida pelo lojista", () => {
    const chosen = coverMap([
      { name: "Óculos Esportivo", cover_image_url: "https://x/segundo.jpg" },
    ]);
    expect(categoryCover("Óculos Esportivo", chosen, products)).toBe("https://x/segundo.jpg");
  });
  it("sem escolha: primeiro produto da categoria (como antes)", () => {
    const chosen = coverMap([{ name: "Óculos Esportivo", cover_image_url: null }]);
    expect(categoryCover("Óculos Esportivo", chosen, products)).toBe("https://x/primeiro.jpg");
    expect(categoryCover("Óculos de Sol", chosen, products)).toBe("https://x/sol.jpg");
  });
  it("nome com caixa ou espaço diferente ainda casa", () => {
    const chosen = coverMap([
      { name: " óculos esportivo ", cover_image_url: "https://x/segundo.jpg" },
    ]);
    expect(categoryCover("Óculos Esportivo", chosen, products)).toBe("https://x/segundo.jpg");
  });
});
