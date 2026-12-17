import { getSupabase } from "@/lib/supabase";
import { pageStoreId } from "@/lib/currentStore";

export type ProductCategory = {
  id: string;
  name: string;
  position: number;
  /** Foto do círculo na página inicial; null = automática. */
  cover_image_url?: string | null;
};

export const CATEGORIES_KEY = ["product-categories"] as const;
export const CATEGORIES_MIGRATION = "20261211120000_categorias_e_sku.sql";

/** Erro de tabela/função ainda não criada no banco (migration não aplicada). */
export const isMissingCategories = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    error.code === "PGRST202" ||
    /product_categories|admin_rename_category|admin_delete_category/.test(error.message ?? ""));

/** Lista as categorias em ordem. `null` = o banco ainda não tem o cadastro de categorias. */
export async function listCategories(): Promise<ProductCategory[] | null> {
  const store = await pageStoreId();
  const run = (columns: string) =>
    getSupabase()
      .from("product_categories")
      .select(columns)
      .eq("store_id", store)
      .order("position")
      .order("name");
  let { data, error } = await run("id,name,position,cover_image_url");
  // Antes da migration da capa (20270122), a coluna não existe: segue sem capa escolhida.
  if (error?.code === "42703" || /cover_image_url/.test(error?.message ?? ""))
    ({ data, error } = await run("id,name,position"));
  if (isMissingCategories(error)) return null;
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ProductCategory[];
}

/** Escolhe a foto do círculo da categoria (null = automática). Só HTTPS. */
export async function setCategoryCover(id: string, url: string | null) {
  if (url !== null && !/^https:\/\//i.test(url)) throw new Error("Use uma foto do catálogo.");
  const { error } = await getSupabase()
    .from("product_categories")
    .update({ cover_image_url: url })
    .eq("id", id);
  if (error)
    throw new Error(
      /cover_image_url/.test(error.message)
        ? "Falta aplicar a atualização 20270122120000_capa_da_categoria.sql no Supabase."
        : error.message,
    );
}

const clean = (name: string) => name.trim().replace(/\s+/g, " ");

export function validateCategoryName(name: string, existing: ProductCategory[], ignoreId?: string) {
  const value = clean(name);
  if (!value) return "Informe o nome da categoria.";
  if (value.length > 60) return "Use até 60 caracteres.";
  if (existing.some((c) => c.id !== ignoreId && c.name.toLowerCase() === value.toLowerCase()))
    return "Já existe uma categoria com esse nome.";
  return null;
}

export async function createCategory(name: string, position: number): Promise<ProductCategory> {
  const { data, error } = await getSupabase()
    .from("product_categories")
    .insert({ name: clean(name), position })
    .select("id,name,position")
    .single();
  if (error) {
    if (error.code === "23505") throw new Error("Já existe uma categoria com esse nome.");
    if (isMissingCategories(error))
      throw new Error(`Rode a atualização ${CATEGORIES_MIGRATION} no Supabase antes.`);
    throw new Error(error.message);
  }
  return data as ProductCategory;
}

export async function renameCategory(id: string, name: string) {
  const { error } = await getSupabase().rpc("admin_rename_category", {
    p_id: id,
    p_name: clean(name),
  });
  if (error) throw new Error(error.message);
}

export async function deleteCategory(id: string) {
  const { error } = await getSupabase().rpc("admin_delete_category", { p_id: id });
  if (error) throw new Error(error.message);
}

/** Grava a nova ordem (posição = índice na lista). */
export async function reorderCategories(ordered: ProductCategory[]) {
  const client = getSupabase();
  const results = await Promise.all(
    ordered.map((c, index) =>
      client
        .from("product_categories")
        .update({ position: index + 1 })
        .eq("id", c.id),
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
}
