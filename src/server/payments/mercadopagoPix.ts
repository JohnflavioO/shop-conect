import { MP_API, MercadoPagoError, mpWebhookUrl } from "./mercadopago";

/** Validade do QR do Pix na página da loja. */
export const PIX_MINUTES = 30;

export type PixOrder = {
  id: string;
  total: number;
  customer_name: string | null;
  customer_email: string | null;
  customer_document: string | null;
};

export type PixCharge = {
  paymentId: string;
  qrCode: string;
  qrBase64: string;
  expiresAt: string;
};

const cents = (r: number) => Math.round(r * 100);

/**
 * Pagamento Pix direto (API de pagamentos do Mercado Pago), na conta da loja do pedido.
 * external_reference e notification_url iguais aos do Checkout Pro: o mesmo aviso confirma.
 */
export function buildPixPayment(
  order: PixOrder,
  urls: { appBaseUrl: string; connectionId: string },
  now = Date.now(),
) {
  const total = cents(order.total);
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error("pix_invalid_total");
  const email = (order.customer_email ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("pix_missing_email");
  const doc = (order.customer_document ?? "").replace(/\D/g, "");
  const [first, ...rest] = (order.customer_name ?? "").trim().split(/\s+/);
  return {
    transaction_amount: total / 100,
    description: `Pedido ${order.id.slice(0, 8).toUpperCase()}`,
    payment_method_id: "pix",
    external_reference: order.id,
    notification_url: mpWebhookUrl(urls.appBaseUrl, urls.connectionId),
    date_of_expiration: new Date(now + PIX_MINUTES * 60000).toISOString(),
    payer: {
      email,
      ...(first ? { first_name: first } : {}),
      ...(rest.length ? { last_name: rest.join(" ") } : {}),
      ...(doc.length === 11
        ? { identification: { type: "CPF", number: doc } }
        : doc.length === 14
          ? { identification: { type: "CNPJ", number: doc } }
          : {}),
    },
  };
}

/** Lê o QR da resposta; recusa qualquer resposta fora do esperado. */
export function pixFrom(payment: unknown): PixCharge {
  const p = (payment ?? {}) as Record<string, unknown>;
  const poi = (p["point_of_interaction"] ?? {}) as Record<string, unknown>;
  const data = (poi["transaction_data"] ?? {}) as Record<string, unknown>;
  const id = p["id"];
  const qrCode = data["qr_code"];
  const qrBase64 = data["qr_code_base64"];
  const expiresAt = p["date_of_expiration"];
  if (
    (typeof id !== "number" && typeof id !== "string") ||
    typeof qrCode !== "string" ||
    !qrCode.startsWith("000201") ||
    typeof qrBase64 !== "string" ||
    !/^[A-Za-z0-9+/=]+$/.test(qrBase64)
  )
    throw new Error("pix_unexpected_response");
  return {
    paymentId: String(id),
    qrCode,
    qrBase64,
    expiresAt: typeof expiresAt === "string" ? expiresAt : "",
  };
}

/** Um QR por pedido a cada janela de validade (a mesma chave devolve o mesmo Pix). */
export const pixIdempotencyKey = (orderId: string, now = Date.now()) =>
  `${orderId}:pix:${Math.floor(now / (PIX_MINUTES * 60000))}`;

export async function createPixPayment(
  accessToken: string,
  body: ReturnType<typeof buildPixPayment>,
  idempotencyKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PixCharge> {
  const res = await fetchImpl(`${MP_API}/v1/payments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as unknown;
  if (!res.ok)
    throw new MercadoPagoError(`mercadopago_http_${res.status}`, res.status, "pix_create_failed");
  return pixFrom(json);
}
