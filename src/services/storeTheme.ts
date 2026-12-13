import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { BEWE_STORE_ID, currentStoreId } from "@/lib/currentStore";
import { DEFAULT_THEME, NEUTRAL_THEME, parseTheme, type StoreTheme } from "@/lib/storeTheme";

/** Tema de quem ainda não escolheu cores: a Bewê mantém o dela; loja nova nasce neutra. */
export const fallbackTheme = (storeId: string) =>
  storeId === BEWE_STORE_ID ? DEFAULT_THEME : NEUTRAL_THEME;

export const STORE_THEME_KEY = ["store-theme"] as const;

/**
 * Lê o tema da loja. Qualquer falha (tabela ainda não criada, rede) volta às cores
 * padrão: a vitrine nunca deixa de abrir por causa do tema.
 */
export async function fetchStoreTheme(): Promise<StoreTheme> {
  if (!isSupabaseConfigured()) return NEUTRAL_THEME;
  let storeId = "";
  try {
    storeId = await currentStoreId();
    const { data, error } = await getSupabase()
      .from("storefront_theme")
      .select("colors")
      .eq("store_id", storeId)
      .maybeSingle();
    if (error || !data) return fallbackTheme(storeId);
    return parseTheme((data as { colors: unknown }).colors);
  } catch {
    return fallbackTheme(storeId);
  }
}
