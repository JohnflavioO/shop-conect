import { getSupabase } from "@/lib/supabase";

/** Chama uma rota de cobrança do servidor com a sessão de quem está logado. */
export async function billingFetch<T>(path: string, body?: object): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sua sessão expirou. Entre de novo.");
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : null,
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok)
    throw new Error(json.error ?? `O servidor respondeu com erro ${res.status} sem detalhes.`);
  return json as T;
}

/** Abre o pagamento hospedado pela Stone (implantação ou assinatura). */
export async function openShopconectPayment(
  action: "setup" | "subscribe",
  cycle: "monthly" | "semiannual" = "monthly",
) {
  const { url } = await billingFetch<{ url: string }>("/api/cobranca", { action, cycle });
  window.location.assign(url);
}

/** Abre o pagamento do plano por Pix ou boleto (1 ou 6 meses), sem assinatura no cartão. */
export async function openShopconectRenewal(months: 1 | 6) {
  const { url } = await billingFetch<{ url: string }>("/api/cobranca", { action: "renew", months });
  window.location.assign(url);
}

/** Pede ao servidor para conferir na Stone se a implantação ou a assinatura já foram pagas. */
export async function syncShopconectPayment() {
  return billingFetch<{
    setup: string | null;
    subscription: string | null;
    renewal?: string | null;
  }>("/api/cobranca", {
    action: "sync",
  });
}
