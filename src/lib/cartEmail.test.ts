import { describe, expect, it } from "vitest";
import { abandonedCartEmail, absoluteImage } from "./cartEmail";

const input = {
  storeName: "Bewê Acessórios",
  storeUrl: "https://bewe.shopconect.com.br",
  customerName: "Ana <b>Paula</b>",
  items: [
    { slug: "oculos", name: "Óculos Sol", qty: 2, color: "Preto", image: "/img/oculos.jpg" },
    { slug: "x", name: "<script>alert(1)</script>", qty: 1, image: "javascript:alert(1)" },
  ],
  unsubscribeUrl: "https://bewe.shopconect.com.br/api/public/descadastrar?t=1",
};

describe("e-mail de carrinho abandonado", () => {
  it("monta assunto, itens, botão e descadastro", () => {
    const email = abandonedCartEmail(input);
    expect(email.subject).toBe("Ana, seus itens continuam no carrinho da Bewê Acessórios");
    expect(email.html).toContain("2× Óculos Sol (cor Preto)");
    expect(email.html).toContain('href="https://bewe.shopconect.com.br/carrinho"');
    expect(email.html).toContain("https://bewe.shopconect.com.br/img/oculos.jpg");
    expect(email.html).toContain("descadastrar?t=1");
    expect(email.text).toContain("Finalize a compra: https://bewe.shopconect.com.br/carrinho");
  });

  it("escapa o que veio do cliente e ignora imagem que não é https", () => {
    const { html } = abandonedCartEmail(input);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("javascript:");
    expect(absoluteImage("//evil.test/a.png", input.storeUrl)).toBeNull();
    expect(absoluteImage("http://x.test/a.png", input.storeUrl)).toBeNull();
  });
});
