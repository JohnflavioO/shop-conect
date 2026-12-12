import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";

/**
 * Produtos para a comparação da loja do endereço. Só para loja com o recurso (plano Venda+ ou
 * liberação explícita na Central). Nenhuma exceção por loja.
 */
export async function comparisonProducts(
  db: SupabaseClient,
  host: string,
): Promise<{ status: number; body: object }> {
  const found = await db.rpc("storefront_store_id", { p_host: host.toLowerCase() });
  const storeId = typeof found.data === "string" ? found.data : "";
  if (!storeId) return { status: 404, body: { error: "Loja não encontrada." } };
  const features = await db.rpc("store_features", { p_store: storeId }).maybeSingle();
  if (features.error || (features.data as { comparison?: boolean } | null)?.comparison !== true)
    return {
      status: 403,
      body: { error: "A comparação de produtos não está disponível nesta loja." },
    };
  try {
    const products = await createSupabaseCatalog(() => db).listPublished(storeId);
    return { status: 200, body: { products } };
  } catch {
    return { status: 503, body: { error: "Não foi possível carregar os produtos." } };
  }
}
