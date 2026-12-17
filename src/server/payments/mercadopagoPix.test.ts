import { describe, expect, it, vi } from "vitest";
import { buildPixPayment, createPixPayment, pixFrom, pixIdempotencyKey } from "./mercadopagoPix";

const order = {
  id: "11111111-1111-4111-8111-111111111111",
  total: 109.9,
  customer_name: "Ana Maria Souza",
  customer_email: "ana@example.com",
  customer_document: "123.456.789-09",
};
const urls = { appBaseUrl: "https://loja.example", connectionId: "c1" };

describe("buildPixPayment", () => {
  it("monta o Pix do pedido com o mesmo aviso do Checkout Pro", () => {
    const b = buildPixPayment(order, urls, 0);
    expect(b.payment_method_id).toBe("pix");
    expect(b.transaction_amount).toBe(109.9);
    expect(b.external_reference).toBe(order.id);
    expect(b.notification_url).toContain("c1");
    expect(b.payer).toMatchObject({
      email: "ana@example.com",
      first_name: "Ana",
      last_name: "Maria Souza",
      identification: { type: "CPF", number: "12345678909" },
    });
    expect(b.date_of_expiration).toBe(new Date(30 * 60000).toISOString());
  });

  it("recusa pedido sem e-mail ou com total inválido", () => {
    expect(() => buildPixPayment({ ...order, customer_email: "" }, urls)).toThrow();
    expect(() => buildPixPayment({ ...order, total: 0 }, urls)).toThrow();
  });
});

describe("pixFrom", () => {
  const ok = {
    id: 123,
    date_of_expiration: "2026-12-17T20:00:00.000-03:00",
    point_of_interaction: {
      transaction_data: { qr_code: "00020101abc", qr_code_base64: "iVBOR=" },
    },
  };
  it("lê o QR", () => {
    expect(pixFrom(ok)).toEqual({
      paymentId: "123",
      qrCode: "00020101abc",
      qrBase64: "iVBOR=",
      expiresAt: "2026-12-17T20:00:00.000-03:00",
    });
  });
  it("recusa resposta sem QR válido", () => {
    expect(() => pixFrom({ id: 1 })).toThrow();
    expect(() =>
      pixFrom({
        ...ok,
        point_of_interaction: { transaction_data: { qr_code: "x", qr_code_base64: "a" } },
      }),
    ).toThrow();
  });
});

describe("createPixPayment", () => {
  it("envia a chave de idempotência e não repassa o corpo de erro", async () => {
    const fetcher = vi.fn(
      async () => new Response(JSON.stringify({ message: "segredo" }), { status: 400 }),
    );
    await expect(
      createPixPayment(
        "tok",
        buildPixPayment(order, urls),
        "k1",
        fetcher as unknown as typeof fetch,
      ),
    ).rejects.toThrow("mercadopago_http_400");
    const init = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)["X-Idempotency-Key"]).toBe("k1");
  });
  it("mesma janela de 30 minutos, mesma chave", () => {
    expect(pixIdempotencyKey("o", 0)).toBe(pixIdempotencyKey("o", 29 * 60000));
    expect(pixIdempotencyKey("o", 0)).not.toBe(pixIdempotencyKey("o", 31 * 60000));
  });
});
