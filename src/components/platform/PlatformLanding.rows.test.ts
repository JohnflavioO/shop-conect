import { describe, expect, it } from "vitest";
import { PROVEN, ROWS } from "./PlatformLanding";

describe("comparativo de planos da landing", () => {
  it("não anuncia suporte no chat antes da conversa real nos dois planos", () => {
    expect(PROVEN.supportChat).toBe(false);
    const labels = ROWS.map((r) => r.label);
    expect(labels).not.toContain("Suporte com IA no chat");
    expect(labels).not.toContain("Suporte humano no chat");
  });

  it("mantém preço e as demais linhas", () => {
    const labels = ROWS.map((r) => r.label);
    for (const l of [
      "Mensalidade",
      "Produtos",
      "Templates da vitrine",
      "Domínio próprio",
      "Desempenho da loja",
      "Teste grátis",
    ])
      expect(labels).toContain(l);
  });
});
