/**
 * Depois da compra com retirada ou entrega local (motoboy, entrega própria), o cliente combina
 * dia e horário com o lojista pelo WhatsApp da loja ("Redes e WhatsApp"). Transportadora não
 * precisa: segue pelo rastreio.
 */
export type DeliverySnapshot = {
  kind?: string | null;
  method_name?: string | null;
  zone_name?: string | null;
} | null;

export type DeliveryChatOrder = {
  id: string;
  status: string;
  shipping_snapshot?: DeliverySnapshot;
  order_items: { name_snapshot: string; qty: number; color?: string | null }[];
};

const LOCAL_KINDS = ["pickup", "local_delivery"];
const PAID = ["paid"];

export const needsDeliveryChat = (o: DeliveryChatOrder) =>
  PAID.includes(o.status) && LOCAL_KINDS.includes(o.shipping_snapshot?.kind ?? "");

export const orderCode = (id: string) => "#" + id.slice(0, 8).toUpperCase();

export function deliveryChatUrl(whatsapp: string, o: DeliveryChatOrder): string | null {
  const phone = whatsapp.replace(/\D/g, "");
  if (phone.length < 12 || !needsDeliveryChat(o)) return null;
  const pickup = o.shipping_snapshot?.kind === "pickup";
  const method = (o.shipping_snapshot?.method_name ?? "").trim();
  const items = o.order_items
    .map((i) => `${i.qty}× ${i.name_snapshot}${i.color ? ` (cor ${i.color})` : ""}`)
    .join(", ");
  const text = [
    `Olá! Fiz o pedido ${orderCode(o.id)} e gostaria de combinar ${pickup ? "a retirada" : "a entrega"}.`,
    !pickup && method ? `Entrega: ${method}.` : "",
    items ? `Itens: ${items}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
