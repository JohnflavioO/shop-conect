import type { SupabaseClient } from "@supabase/supabase-js";
import { getValidMelhorEnvioAccessToken, melhorEnvioConfig } from "./melhorEnvio";
import {
  carrierCacheKey,
  legacyCarriersAllowed,
  type CarrierQuote,
  type CarrierQuoter,
} from "./storeShipping";

/**
 * TRANSIÇÃO — REMOVER NO PR ENTREGAS 2. Cotação pela conta GLOBAL do Melhor Envio, que só
 * existe para a Bewê (ID dela no banco). Para qualquer outra loja devolve null: a loja não cota
 * transportadora, sem reserva.
 *
 * Reaproveita a cotação igual por 10 min (cache no banco) para ninguém esgotar a conta.
 */
export function legacyCarrierQuoterFor(storeId: string, db: SupabaseClient): CarrierQuoter | null {
  if (!legacyCarriersAllowed(storeId)) return null;
  return async ({ originCep, destinationCep, products, signal }) => {
    const key = carrierCacheKey(storeId, originCep, destinationCep, products);
    const cached = await db
      .from("shipping_quote_cache")
      .select("payload,expires_at")
      .eq("key", key)
      .maybeSingle();
    if (cached.data && new Date(String(cached.data.expires_at)).getTime() > Date.now())
      return cached.data.payload as CarrierQuote[];

    const token = await getValidMelhorEnvioAccessToken();
    const me = melhorEnvioConfig();
    const response = await fetch(me.baseUrl + "/api/v2/me/shipment/calculate", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": me.userAgent,
      },
      body: JSON.stringify({
        from: { postal_code: originCep },
        to: { postal_code: destinationCep },
        products,
        options: { receipt: false, own_hand: false },
      }),
      signal,
    });
    const body = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) throw new Error(`melhor_envio_http_${response.status}`);
    const quotes: CarrierQuote[] = (Array.isArray(body) ? body : [])
      .map((s) => s as Record<string, unknown>)
      .filter((s) => s["has_error"] !== true && s["has_error"] !== "true")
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
    await db.from("shipping_quote_cache").upsert({
      key,
      store_id: storeId,
      payload: quotes,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
    return quotes;
  };
}
