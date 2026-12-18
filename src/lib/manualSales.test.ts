import { describe, expect, it } from "vitest";
import {
  formatDocument,
  paymentText,
  receiptFileName,
  receiptHtml,
  saleProfit,
  salesToCsv,
  type Sale,
} from "./manualSales";

const sale: Sale = {
  id: "s1",
  number: 7,
  status: "completed",
  customer_id: "c1",
  customer_name: "Ana <b>Souza</b>",
  customer_document: "12345678901",
  customer_phone: "85999990000",
  customer_email: null,
  customer_address: null,
  payment_method: "credito",
  installments: 3,
  subtotal: 200,
  discount: 10,
  total: 190,
  notes: null,
  was_completed: true,
  created_at: "2026-12-18T12:00:00Z",
  completed_at: "2026-12-18T12:00:00Z",
  items: [
    {
      name: "Óculos",
      sku: "OC-1",
      color: "Preto",
      qty: 2,
      unit_price: 100,
      unit_cost: 40,
      line_total: 200,
    },
  ],
};

describe("venda manual", () => {
  it("formata documento, pagamento e lucro", () => {
    expect(formatDocument("12345678901")).toBe("123.456.789-01");
    expect(formatDocument("12345678000199")).toBe("12.345.678/0001-99");
    expect(paymentText(sale)).toBe("Cartão de crédito em 3x");
    expect(paymentText({ payment_method: "pix", installments: 1 })).toBe("Pix");
    expect(saleProfit(sale)).toBe(110);
    expect(saleProfit({ ...sale, items: [{ ...sale.items[0]!, unit_cost: null }] })).toBeNull();
  });
  it("comprovante escapa os dados e a planilha traz a venda", () => {
    const html = receiptHtml(sale, {
      storeName: "Loja <x>",
      logoUrl: "https://loja.test/logo.png",
    });
    expect(html).toContain("Ana &lt;b&gt;Souza&lt;/b&gt;");
    expect(html).toContain("Loja &lt;x&gt;");
    expect(html).toContain("nº 0007");
    expect(html).toContain(`<img class="logo" src="https://loja.test/logo.png"`);
    expect(receiptHtml(sale, { storeName: "X", logoUrl: "javascript:alert(1)" })).not.toContain(
      "<img",
    );
    expect(receiptFileName({ status: "quote", number: 1 }, "Bewê Acessórios")).toBe(
      "Orcamento-0001-Bewe-Acessorios",
    );
    const csv = salesToCsv([sale]);
    expect(csv).toContain("0007;");
    expect(csv).toContain("2x Óculos (Preto)");
    expect(csv).toContain("190,00");
  });
});

describe("clientes do balcão e do site", () => {
  it("o cliente do site já ligado aparece uma vez só", async () => {
    const { mergeCustomers } = await import("@/services/financeSales");
    const base = { document: null, phone: null, email: null, address: null };
    const all = mergeCustomers(
      [{ id: "c1", user_id: "u1", name: "Bia", ...base }],
      [
        { user_id: "u1", name: "Bia (site)", ...base },
        { user_id: "u2", name: "Ana", ...base },
      ],
    );
    expect(all.map((c) => [c.name, c.id, c.user_id])).toEqual([
      ["Ana", null, "u2"],
      ["Bia", "c1", "u1"],
    ]);
  });
});
