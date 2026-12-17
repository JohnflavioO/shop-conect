import { describe, expect, it } from "vitest";
import { formatDocument, paymentSummary, receiptHtml, type ReceiptOrder } from "./orderReceipt";

const order: ReceiptOrder = {
  id: "abcdef12-3456-4789-8abc-def012345678",
  status: "paid",
  total: 259.9,
  created_at: "2026-12-17T15:00:00Z",
  updated_at: "2026-12-17T15:05:00Z",
  provider: "infinitepay",
  provider_order_id: null,
  provider_charge_id: "NSU123",
  provider_capture_method: "pix",
  provider_receipt_url: "https://recibo.example/abc",
  provider_transaction_nsu: "NSU123",
  shipping_amount: 19.9,
  shipping_provider: "Correios",
  shipping_service: "PAC",
  shipping_cep: "01001000",
  shipping_street: "Praça da Sé",
  shipping_number: "100",
  shipping_complement: null,
  shipping_district: "Sé",
  shipping_city: "São Paulo",
  shipping_state: "SP",
  customer_name: "Ana <b>Silva</b>",
  customer_document: "12345678909",
  customer_email: "ana@example.com",
  customer_phone: null,
  items: [{ id: "1", name_snapshot: "Óculos Solar", unit_price: 120, qty: 2, color: "Preto" }],
};
const company = {
  legal_name: "Bewê Acessórios LTDA",
  trade_name: "Bewê",
  cnpj: "12345678000190",
  address_postal_code: "01310100",
  address_street: "Av. Paulista",
  address_number: "1000",
  address_complement: "",
  address_district: "Bela Vista",
  address_city: "São Paulo",
  address_state: "SP",
  phone: "",
  institutional_email: "",
  website: "",
  store_name: "Bewê Acessórios",
  store_support_email: "contato@bewe.com",
  store_support_phone: "(11) 99999-0000",
};

describe("comprovante do pedido", () => {
  it("formata CPF e CNPJ", () => {
    expect(formatDocument("12345678909")).toBe("123.456.789-09");
    expect(formatDocument("12345678000190")).toBe("12.345.678/0001-90");
  });
  it("descreve o pagamento", () => {
    expect(paymentSummary(order)).toBe("Pix via InfinitePay");
    expect(
      paymentSummary({ ...order, provider_capture_method: null, provider: "mercadopago" }),
    ).toBe("Pagamento online via Mercado Pago");
  });
  it("junta empresa, cliente, entrega, produtos e pagamento", () => {
    const html = receiptHtml(order, company);
    expect(html).toContain("Bewê Acessórios LTDA");
    expect(html).toContain("CNPJ 12.345.678/0001-90");
    expect(html).toContain("#ABCDEF12");
    expect(html).toContain("Praça da Sé, 100");
    expect(html).toContain("CEP 01001-000");
    expect(html).toContain("Pix via InfinitePay");
    expect(html).toContain("NSU123");
    expect(html).toContain("não é nota fiscal");
  });
  it("não deixa o nome do cliente virar HTML", () => {
    expect(receiptHtml(order, null)).toContain("Ana &lt;b&gt;Silva&lt;/b&gt;");
  });
});
