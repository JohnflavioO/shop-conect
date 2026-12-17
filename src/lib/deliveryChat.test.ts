import { describe, expect, it } from "vitest";
import { deliveryChatUrl, needsDeliveryChat } from "./deliveryChat";

const base = {
  id: "abcdef12-0000-4000-8000-000000000000",
  status: "paid",
  shipping_snapshot: { kind: "local_delivery", method_name: "Motoboy" },
  order_items: [{ name_snapshot: "Óculos Lydia", qty: 1, color: "Preto" }],
};
const text = (url: string | null) => decodeURIComponent(new URL(url!).searchParams.get("text")!);

describe("combinar entrega pelo WhatsApp", () => {
  it("entrega local paga: abre o WhatsApp da loja com pedido, entrega e itens", () => {
    const url = deliveryChatUrl("5511987654321", base);
    expect(url).toMatch(/^https:\/\/wa\.me\/5511987654321\?text=/);
    expect(text(url)).toContain("pedido #ABCDEF12");
    expect(text(url)).toContain("combinar a entrega");
    expect(text(url)).toContain("Entrega: Motoboy.");
    expect(text(url)).toContain("1× Óculos Lydia (cor Preto)");
  });
  it("retirada: combinar a retirada", () => {
    expect(
      text(deliveryChatUrl("5511987654321", { ...base, shipping_snapshot: { kind: "pickup" } })),
    ).toContain("combinar a retirada");
  });
  it("transportadora, pedido não pago ou loja sem WhatsApp: sem botão", () => {
    expect(needsDeliveryChat({ ...base, shipping_snapshot: { kind: "carrier" } })).toBe(false);
    expect(needsDeliveryChat({ ...base, shipping_snapshot: null })).toBe(false);
    expect(deliveryChatUrl("5511987654321", { ...base, status: "pending_payment" })).toBeNull();
    expect(deliveryChatUrl("", base)).toBeNull();
  });
});
