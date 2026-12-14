import { describe, expect, it } from "vitest";
import { monthLabel, partnerFromBody, partnerStoreSituation, referralLink } from "./partners";

describe("parceiros", () => {
  it("cadastro válido sai limpo; inválido explica o motivo", () => {
    expect(
      partnerFromBody({
        name: " João ",
        email: "JOAO@X.COM ",
        code: "Joao-Vendas",
        commission_pct: "12.5",
      }),
    ).toEqual({
      name: "João",
      email: "joao@x.com",
      code: "joao-vendas",
      commission_pct: 12.5,
      active: true,
    });
    expect(
      partnerFromBody({ name: "J", email: "a@b.c", code: "joao", commission_pct: 10 }),
    ).toHaveProperty("error");
    expect(
      partnerFromBody({ name: "João", email: "x", code: "joao", commission_pct: 10 }),
    ).toHaveProperty("error");
    expect(
      partnerFromBody({ name: "João", email: "a@b.c", code: "j o", commission_pct: 10 }),
    ).toHaveProperty("error");
    expect(
      partnerFromBody({ name: "João", email: "a@b.c", code: "joao", commission_pct: 150 }),
    ).toHaveProperty("error");
  });
  it("situação da loja, link e mês em palavras", () => {
    expect(
      partnerStoreSituation({ store_status: "active", subscription_status: "active" }).label,
    ).toBe("Pagando");
    expect(
      partnerStoreSituation({ store_status: "suspended", subscription_status: "active" }).label,
    ).toBe("Suspensa");
    expect(referralLink("https://shopconect.com.br/", "joao")).toBe(
      "https://shopconect.com.br/criar-loja?ref=joao",
    );
    expect(monthLabel("2027-01")).toBe("jan/2027");
  });
});

describe("pedidos de parceria", () => {
  it("sugere o código do link pelo nome e monta o WhatsApp", async () => {
    const { suggestCode, whatsappLink } = await import("./partners");
    expect(suggestCode("Maria da Silva")).toBe("maria-silva");
    expect(suggestCode("José")).toBe("jose");
    expect(suggestCode("A")).toBe("");
    expect(whatsappLink("85999990000")).toBe("https://wa.me/5585999990000");
  });
});
