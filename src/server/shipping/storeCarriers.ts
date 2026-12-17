import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptCredentials, encryptCredentials, last4 } from "@/server/payments/credentials";
import { carrierCacheKey, type CarrierQuote, type CarrierQuoter } from "./storeShipping";

/**
 * Transportadora da PRÓPRIA loja. Cada lojista conecta a conta dele; sem conexão, a loja não
 * cota transportadora (sem conta global, sem reserva).
 *
 * Melhor Envio: o lojista gera um token em melhorenvio.com.br > Integrações > Permissões de
 * acesso (escopo shipping-calculate) e cola no painel. Conferimos o token antes de gravar.
 */
export type CarrierProvider = "melhor_envio";
export const CARRIER_PROVIDERS: CarrierProvider[] = ["melhor_envio"];

export type CarrierConnection = {
  id: string;
  storeId: string;
  provider: CarrierProvider;
  environment: "production" | "sandbox";
  tokenLast4: string;
  accountLabel: string | null;
  services: string[];
  connectedAt: string;
  updatedAt: string;
};

const BASE = {
  production: "https://melhorenvio.com.br",
  sandbox: "https://sandbox.melhorenvio.com.br",
};
const userAgent = () =>
  process.env["MELHOR_ENVIO_USER_AGENT"] || "Shopconect (contato@shopconect.com.br)";
const headers = (token: string) => ({
  Authorization: "Bearer " + token,
  "Content-Type": "application/json",
  Accept: "application/json",
  "User-Agent": userAgent(),
});

type Row = Record<string, unknown>;
const toConnection = (r: Row): CarrierConnection => ({
  id: String(r["id"]),
  storeId: String(r["store_id"]),
  provider: r["provider"] as CarrierProvider,
  environment: r["environment"] === "sandbox" ? "sandbox" : "production",
  tokenLast4: String(r["token_last4"] ?? ""),
  accountLabel: (r["account_label"] as string | null) ?? null,
  services: Array.isArray(r["services"]) ? (r["services"] as string[]) : [],
  connectedAt: String(r["connected_at"]),
  updatedAt: String(r["updated_at"]),
});

export async function loadCarrierConnection(
  db: SupabaseClient,
  storeId: string,
): Promise<{ connection: CarrierConnection; token: string } | null> {
  const { data, error } = await db
    .from("store_carrier_connections")
    .select("*")
    .eq("store_id", storeId)
    .eq("provider", "melhor_envio")
    .maybeSingle();
  if (error || !data) return null;
  const r = data as Row;
  const connection = toConnection(r);
  try {
    const plain = decryptCredentials(
      {
        ciphertext: String(r["ciphertext"]),
        iv: String(r["iv"]),
        tag: String(r["tag"]),
        keyVersion: Number(r["key_version"]),
      },
      { connectionId: connection.id, storeId, provider: connection.provider },
    );
    return plain["token"] ? { connection, token: plain["token"] } : null;
  } catch {
    return null;
  }
}

/** Confere o token na conta do lojista: devolve o nome da conta ou o motivo da recusa. */
export async function checkMelhorEnvioToken(
  token: string,
  environment: "production" | "sandbox",
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true; label: string | null } | { ok: false; error: string }> {
  try {
    const r = await fetcher(BASE[environment] + "/api/v2/me", {
      headers: headers(token),
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 401 || r.status === 403)
      return { ok: false, error: "O Melhor Envio recusou o token. Gere um novo e cole de novo." };
    if (!r.ok) return { ok: false, error: "O Melhor Envio não respondeu. Tente de novo." };
    const me = (await r.json().catch(() => ({}))) as Row;
    const name = [me["firstname"], me["lastname"]].filter(Boolean).join(" ").trim();
    return {
      ok: true,
      label: name || (typeof me["email"] === "string" ? maskEmail(me["email"]) : null),
    };
  } catch {
    return { ok: false, error: "O Melhor Envio não respondeu. Tente de novo." };
  }
}

const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, "$1…$2");

export function sealToken(token: string, scope: { connectionId: string; storeId: string }) {
  const enc = encryptCredentials({ token }, { ...scope, provider: "melhor_envio" });
  return {
    ciphertext: enc.ciphertext,
    iv: enc.iv,
    tag: enc.tag,
    key_version: enc.keyVersion,
    token_last4: last4(token),
  };
}

/** Serviços que o lojista escolheu (vazio = todos os que a conta cotar). */
export const serviceKey = (q: Pick<CarrierQuote, "company" | "service">) =>
  `${q.company} ${q.service}`.trim();

export function parseMelhorEnvioQuotes(body: unknown): CarrierQuote[] {
  return (Array.isArray(body) ? body : [])
    .map((s) => s as Row)
    .filter((s) => s["has_error"] !== true && s["has_error"] !== "true" && !s["error"])
    .map((s) => {
      const price = Number(s["custom_price"] ?? s["price"]);
      const days = Number(s["custom_delivery_time"] ?? s["delivery_time"]);
      const company = (s["company"] as { name?: string } | undefined)?.name || "Transportadora";
      return {
        company,
        service: String(s["name"] ?? "Frete")
          .replace(/^[.]/, "")
          .trim(),
        price: Number.isFinite(price) ? Math.round(price * 100) / 100 : NaN,
        businessDays: Number.isFinite(days) && days > 0 ? days : 0,
      };
    })
    .filter((q) => Number.isFinite(q.price) && q.price > 0);
}

/** Cotação pela conta da loja, com cache de 10 min (protege a conta do lojista). */
export function storeCarrierQuoter(
  db: SupabaseClient,
  conn: { connection: CarrierConnection; token: string },
  fetcher: typeof fetch = fetch,
  /** false: devolve todos os serviços (teste do painel, para o lojista escolher). */
  onlyChosen = true,
): CarrierQuoter {
  const { connection, token } = conn;
  const allowed = new Set(connection.services);
  const pick = (qs: CarrierQuote[]) =>
    onlyChosen && allowed.size ? qs.filter((q) => allowed.has(serviceKey(q))) : qs;
  return async ({ originCep, destinationCep, products, signal }) => {
    const key =
      carrierCacheKey(connection.storeId, originCep, destinationCep, products) +
      ":" +
      connection.id;
    const cached = await db
      .from("shipping_quote_cache")
      .select("payload,expires_at")
      .eq("key", key)
      .maybeSingle();
    if (cached.data && new Date(String(cached.data.expires_at)).getTime() > Date.now())
      return pick(cached.data.payload as CarrierQuote[]);
    const response = await fetcher(BASE[connection.environment] + "/api/v2/me/shipment/calculate", {
      method: "POST",
      headers: headers(token),
      body: JSON.stringify({
        from: { postal_code: originCep },
        to: { postal_code: destinationCep },
        products,
        options: { receipt: false, own_hand: false },
      }),
      signal,
    });
    if (!response.ok) throw new Error(`melhor_envio_http_${response.status}`);
    const quotes = parseMelhorEnvioQuotes(await response.json().catch(() => null));
    await db.from("shipping_quote_cache").upsert({
      key,
      store_id: connection.storeId,
      payload: quotes,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    return pick(quotes);
  };
}
