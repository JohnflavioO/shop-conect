import { describe, expect, it } from "vitest";
import { shareLink, sharePage } from "./shareLinks";

const hosts = ["loja.com.br", "loja.shopconect.com.br"];

describe("links de divulgação", () => {
  it("monta o link com origem e campanha", () => {
    expect(shareLink(sharePage("", hosts)!, "instagram", "Dia das Mães!")).toBe(
      "https://loja.com.br/?utm_source=instagram&utm_campaign=dia-das-maes",
    );
    expect(
      shareLink(
        sharePage("loja.com.br/catalogo?categoria=Sol&utm_source=x", hosts)!,
        "whatsapp",
        "",
      ),
    ).toBe("https://loja.com.br/catalogo?categoria=Sol&utm_source=whatsapp");
  });
  it("aceita só páginas da própria loja", () => {
    expect(sharePage("/produto/1", hosts)!.href).toBe("https://loja.com.br/produto/1");
    expect(sharePage("https://loja.shopconect.com.br/catalogo", hosts)).not.toBeNull();
    expect(sharePage("https://outra.com/", hosts)).toBeNull();
    expect(sharePage("//outra.com", hosts)).toBeNull();
    expect(sharePage("", [])).toBeNull();
  });
});
