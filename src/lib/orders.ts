/**
 * Pedido "efetivo": o comprador chegou a gerar o checkout ou já houve pagamento/estorno.
 * Pedidos sem checkout são tentativas abandonadas antes do pagamento e ficam fora das métricas.
 * Mesmo critério do bloqueio de exclusão em /api/admin/orders/$orderId.
 */
export const EFFECTIVE_ORDER_STATUSES = ["paid", "refund_required", "refunded"] as const;

export type OrderPaymentFields = {
  status: string;
  provider_charge_id?: string | null;
  provider_checkout_url?: string | null;
  payment_link_created_at?: string | null;
};

export const isEffectiveOrder = (order: OrderPaymentFields) =>
  (EFFECTIVE_ORDER_STATUSES as readonly string[]).includes(order.status) ||
  Boolean(order.provider_charge_id || order.provider_checkout_url || order.payment_link_created_at);

/** Filtro PostgREST (`.or(...)`) equivalente a `isEffectiveOrder`, para contagens no banco. */
export const EFFECTIVE_ORDERS_FILTER = [
  `status.in.(${EFFECTIVE_ORDER_STATUSES.join(",")})`,
  "provider_charge_id.not.is.null",
  "provider_checkout_url.not.is.null",
  "payment_link_created_at.not.is.null",
].join(",");

/**
 * Pedido que aparece na tela Pedidos: pago, em estorno ou aguardando pagamento com checkout gerado.
 * Cancelado e recusado não viraram venda: ficam em Carrinhos abandonados.
 */
export const isListedOrder = (order: OrderPaymentFields) =>
  (EFFECTIVE_ORDER_STATUSES as readonly string[]).includes(order.status) ||
  (order.status === "pending_payment" && isEffectiveOrder(order));

/** Filtro PostgREST (`.or(...)`) equivalente a `isListedOrder`. */
export const LISTED_ORDERS_FILTER = [
  `status.in.(${EFFECTIVE_ORDER_STATUSES.join(",")})`,
  "and(status.eq.pending_payment,or(provider_charge_id.not.is.null,provider_checkout_url.not.is.null,payment_link_created_at.not.is.null))",
].join(",");

/* ---------- Recuperação: checkout que não virou pagamento ---------- */

export type RecoverableOrder = OrderPaymentFields & {
  id: string;
  created_at: string;
  total: number;
  customer_name?: string | null;
  customer_phone?: string | null;
  order_items?: { name_snapshot: string; qty: number; color?: string | null }[] | null;
};

/** Janela em que vale lembrar o cliente: depois de 30 min (tempo de pagar) e até 7 dias. */
export const RECOVERY_MIN_AGE_MINUTES = 30;
export const RECOVERY_MAX_AGE_DAYS = 7;

/** Status de quem chegou ao pagamento e não pagou. */
export const UNFINISHED_ORDER_STATUSES = ["pending_payment", "cancelled", "rejected"] as const;

/** Pedidos que geraram checkout, não foram pagos (aguardando, cancelados ou recusados) e estão na janela. */
export function recoverableOrders<T extends RecoverableOrder>(orders: T[], now = new Date()): T[] {
  const nowMs = now.getTime();
  return orders
    .filter((order) => {
      if (
        !(UNFINISHED_ORDER_STATUSES as readonly string[]).includes(order.status) ||
        !isEffectiveOrder(order)
      )
        return false;
      const ageMs = nowMs - new Date(order.created_at).getTime();
      return (
        ageMs >= RECOVERY_MIN_AGE_MINUTES * 60_000 && ageMs <= RECOVERY_MAX_AGE_DAYS * 86_400_000
      );
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

/** Telefone em formato internacional só com dígitos (wa.me). Números sem DDI recebem 55. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/[^0-9]/g, "");
  if (digits.length === 10 || digits.length === 11) return "55" + digits;
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) return digits;
  return null;
}

const isHttpsUrl = (value: string | null | undefined): value is string => {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/** Mensagem de lembrete; o atendente revisa antes de enviar pelo WhatsApp. */
export function recoveryMessage(order: RecoverableOrder, storeName = "") {
  const NL = String.fromCharCode(10);
  const firstName = (order.customer_name ?? "").trim().split(" ")[0];
  const items = (order.order_items ?? [])
    .map((item) => `${item.qty}× ${item.name_snapshot}${item.color ? ` (cor ${item.color})` : ""}`)
    .join(", ");
  const total = Number(order.total).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  // Cancelado ou recusado: o link antigo não serve mais.
  const pending = order.status === "pending_payment";
  return [
    `Olá${firstName ? ", " + firstName : ""}! ${storeName.trim() ? `Aqui é da ${storeName.trim()}.` : "Tudo bem?"}`,
    `Vimos que o seu pedido #${order.id.slice(0, 8).toUpperCase()}${items ? ` (${items})` : ""}, no valor de ${total}, ${pending ? "ficou aguardando pagamento" : "não foi concluído"}.`,
    pending && isHttpsUrl(order.provider_checkout_url)
      ? `Se quiser concluir, é só usar este link: ${order.provider_checkout_url}`
      : "Se quiser concluir, podemos gerar um novo link de pagamento para você.",
    "Ficou alguma dúvida sobre o produto, o frete ou a forma de pagamento? É só responder por aqui.",
  ].join(NL + NL);
}

export function whatsappRecoveryLink(order: RecoverableOrder, storeName?: string): string | null {
  const number = whatsappNumber(order.customer_phone);
  return number
    ? `https://wa.me/${number}?text=${encodeURIComponent(recoveryMessage(order, storeName))}`
    : null;
}

/* ---------- Carrinho salvo que não foi ao pagamento ---------- */

export type SavedCart = {
  user_id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  items: { slug: string; name: string; qty: number; color?: string | null }[];
  updated_at: string;
};

/** Mensagem para quem deixou itens no carrinho; o atendente revisa antes de enviar. */
export function savedCartMessage(cart: SavedCart, storeName = "", storeUrl = "") {
  const NL = String.fromCharCode(10);
  const firstName = (cart.name ?? "").trim().split(" ")[0];
  const items = cart.items
    .map(
      (item) => `${item.qty}× ${item.name || item.slug}${item.color ? ` (cor ${item.color})` : ""}`,
    )
    .join(", ");
  return [
    `Olá${firstName ? ", " + firstName : ""}! ${storeName.trim() ? `Aqui é da ${storeName.trim()}.` : "Tudo bem?"}`,
    `Vimos que você deixou no carrinho: ${items}.`,
    isHttpsUrl(storeUrl)
      ? `Seus itens continuam lá, é só entrar com sua conta para finalizar: ${storeUrl}`
      : "Seus itens continuam lá, é só entrar com sua conta para finalizar.",
    "Ficou alguma dúvida sobre o produto, o frete ou a forma de pagamento? É só responder por aqui.",
  ].join(NL + NL);
}

export function whatsappSavedCartLink(cart: SavedCart, storeName?: string, storeUrl?: string) {
  const number = whatsappNumber(cart.phone);
  return number
    ? `https://wa.me/${number}?text=${encodeURIComponent(savedCartMessage(cart, storeName, storeUrl))}`
    : null;
}
