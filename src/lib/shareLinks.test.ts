import { describe, expect, it } from "vitest";
import { shareHosts, shareLink, sharePage } from "./shareLinks";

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
  it("nunca divulga o endereço técnico", () => {
    const old = shareHosts(["loja-store.vercel.app"], "loja");
    expect(old[0]).toBe("loja.shopconect.com.br");
    expect(sharePage("https://loja-store.vercel.app/produto/1", old)!.href).toBe(
      "https://loja.shopconect.com.br/produto/1",
    );
    expect(shareHosts(["www.loja.com.br", "x.vercel.app", "loja.com.br"], "loja")[0]).toBe(
      "loja.com.br",
    );
  });
  it("aceita só páginas da própria loja", () => {
    expect(sharePage("/produto/1", hosts)!.href).toBe("https://loja.com.br/produto/1");
    expect(sharePage("https://loja.shopconect.com.br/catalogo", hosts)!.href).toBe(
      "https://loja.com.br/catalogo",
    );
    expect(sharePage("https://outra.com/", hosts)).toBeNull();
    expect(sharePage("//outra.com", hosts)).toBeNull();
    expect(sharePage("", [])).toBeNull();
  });
});
