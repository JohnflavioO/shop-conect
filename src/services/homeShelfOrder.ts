import { adminStoreId, currentStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";

/** Chave da vitrine de promoções na lista de ordem (as outras são nomes de categoria). */
export const PROMO_SHELF = "__promocao__";
const KEY = "home_shelf_order";

/** Lê a ordem gravada, descartando o que não for texto. */
export function shelfOrderOf(value: unknown): string[] {
  const order = (value as { order?: unknown } | null)?.order;
  return Array.isArray(order) ? order.filter((k): k is string => typeof k === "string") : [];
}

/**
 * Ordena as vitrines: primeiro as que estão na ordem gravada, na ordem dela; depois as que
 * ainda não estão (categoria nova, por exemplo), na ordem natural recebida.
 */
export function orderShelves(keys: string[], saved: string[]): string[] {
  const rank = new Map(saved.map((k, i) => [k, i]));
  return keys
    .map((key, i) => ({ key, at: rank.get(key) ?? saved.length + i }))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.key);
}

async function read(store: string) {
  const { data, error } = await getSupabase()
    .from("platform_settings")
    .select("setting_value")
    .eq("store_id", store)
    .eq("setting_key", KEY)
    .maybeSingle();
  // Sem a migration (ou com erro) vale a ordem padrão: promoções e depois as categorias.
  return error ? [] : shelfOrderOf(data?.setting_value);
}

export const homeShelfOrderService = {
  get: async () => read(await currentStoreId()),
  getAdmin: async () => read(await adminStoreId()),
  save: async (order: string[]) => {
    const { error } = await getSupabase()
      .from("platform_settings")
      .upsert(
        { store_id: await adminStoreId(), setting_key: KEY, setting_value: { order } },
        { onConflict: "store_id,setting_key" },
      );
    if (error) throw new Error("Não foi possível salvar a ordem. Tente de novo.");
  },
};
