import { adminStoreId, currentStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";

/** Nome do item de promoções no menu da loja, escolhido na Central. */
export const DEFAULT_PROMOTION_MENU_LABEL = "Promoção";
export const PROMOTION_MENU_LABEL_MAX = 30;
const KEY = "promotion_menu_label";

/** Lê o nome gravado; vazio ou malformado volta ao padrão. */
export function promotionMenuLabelOf(value: unknown) {
  const label = (value as { label?: unknown } | null)?.label;
  return typeof label === "string" && label.trim()
    ? label.trim().slice(0, PROMOTION_MENU_LABEL_MAX)
    : DEFAULT_PROMOTION_MENU_LABEL;
}

async function read(store: string) {
  const { data, error } = await getSupabase()
    .from("platform_settings")
    .select("setting_value")
    .eq("store_id", store)
    .eq("setting_key", KEY)
    .maybeSingle();
  // Sem a migration (ou com erro) a loja segue com o nome padrão.
  return error ? DEFAULT_PROMOTION_MENU_LABEL : promotionMenuLabelOf(data?.setting_value);
}

export const promotionMenuLabelService = {
  get: async () => read(await currentStoreId()),
  getAdmin: async () => read(await adminStoreId()),
  save: async (label: string) => {
    const clean = label.trim();
    if (!clean || clean.length > PROMOTION_MENU_LABEL_MAX)
      throw new Error(`O nome deve ter de 1 a ${PROMOTION_MENU_LABEL_MAX} caracteres.`);
    const { error } = await getSupabase()
      .from("platform_settings")
      .upsert(
        { store_id: await adminStoreId(), setting_key: KEY, setting_value: { label: clean } },
        { onConflict: "store_id,setting_key" },
      );
    if (error) throw new Error("Não foi possível salvar o nome. Tente de novo.");
  },
};
