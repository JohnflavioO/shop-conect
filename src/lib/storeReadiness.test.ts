import { describe, expect, it } from "vitest";
import { readinessDone, readinessSteps } from "./storeReadiness";

describe("readinessSteps", () => {
  it("loja nova: nada pronto e mostra o primeiro motivo da entrega", () => {
    const s = readinessSteps({
      canSell: false,
      shippingMissing: ["Informe o CEP de origem da loja."],
      publishedProducts: 0,
      whatsapp: null,
    });
    expect(readinessDone(s)).toBe(0);
    expect(s[1]?.hint).toBe("Informe o CEP de origem da loja.");
  });

  it("loja pronta: os quatro passos feitos", () => {
    const s = readinessSteps({
      canSell: true,
      shippingMissing: [],
      publishedProducts: 3,
      whatsapp: "5585999998888",
    });
    expect(readinessDone(s)).toBe(4);
  });

  it("dado ainda carregando fica indefinido, não pendente", () => {
    const s = readinessSteps({
      canSell: null,
      shippingMissing: null,
      publishedProducts: null,
      whatsapp: undefined,
    });
    expect(s.every((x) => x.done === null)).toBe(true);
  });
});
