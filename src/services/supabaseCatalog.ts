import { ApiError } from "@/lib/api";
import { adminStoreId, currentStoreId } from "@/lib/currentStore";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/supabase";
import type { CatalogProduct, ProductColor } from "./catalog";

/** Adaptador Supabase para catálogo público e administração de produtos. */
export type SbProductRow = {
  id: string;
  name: string;
  brand: string | null;
  sku: string | null;
  category: string | null;
  description: string | null;
  status: "draft" | "published";
  row_version: number;
  /** Só existe após a proposta 0004 (estoque). */
  stock_quantity?: number | null;
  stock_confirmed?: boolean | null;
  weight_kg?: number | string | null;
  height_cm?: number | string | null;
  width_cm?: number | string | null;
  length_cm?: number | string | null;
  product_prices?:
    | { currency: string; customer_price: number | string | null }
    | { currency: string; customer_price: number | string | null }[]
    | null;
  product_specs?: { label: string; value: string | null }[] | null;
  product_images?: { url: string; position: number }[] | null;
  /** Só existem após a migration de cores. */
  colors_enabled?: boolean | null;
  color_options?: unknown;
};

export type SupabaseCatalogProduct = CatalogProduct & {
  status: "draft" | "published";
  rowVersion: number;
  stockConfirmed: boolean;
  weightKg: number | null;
  heightCm: number | null;
  widthCm: number | null;
  lengthCm: number | null;
};

const one = <T>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null);

/** numeric chega como string no PostgREST; só aceita valores finitos e positivos. */
const toPrice = (v: number | string | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const isHttpsUrl = (u: unknown): u is string => {
  if (typeof u !== "string") return false;
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};

/** Lê a lista de cores do banco, descartando entradas malformadas. */
export function parseColors(value: unknown): ProductColor[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const c = entry as { name?: unknown; hex?: unknown; available?: unknown; image?: unknown };
    if (typeof c?.name !== "string" || !c.name.trim()) return [];
    if (typeof c.hex !== "string" || !/^#[0-9a-f]{6}$/i.test(c.hex)) return [];
    return [
      {
        name: c.name.trim(),
        hex: c.hex,
        available: c.available !== false,
        image: isHttpsUrl(c.image) ? c.image : null,
      },
    ];
  });
}

export function fromSupabase(row: SbProductRow): SupabaseCatalogProduct {
  const colors = parseColors(row.color_options);
  const price = one(row.product_prices);
  return {
    slug: row.id,
    name: row.name,
    brand: row.brand ? row.brand : null,
    sku: row.sku,
    category: row.category ?? "",
    description: row.description,
    specs: (row.product_specs ?? [])
      .filter((s) => s.value != null && s.value !== "")
      .map((s) => ({ label: s.label, value: s.value as string })),
    images: [...(row.product_images ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((i) => i.url)
      .filter(isHttpsUrl),
    inStock: row.stock_quantity == null ? null : row.stock_quantity > 0,
    stock: row.stock_quantity ?? null,
    stockConfirmed: row.stock_confirmed === true,
    weightKg: row.weight_kg == null ? null : Number(row.weight_kg),
    heightCm: row.height_cm == null ? null : Number(row.height_cm),
    widthCm: row.width_cm == null ? null : Number(row.width_cm),
    lengthCm: row.length_cm == null ? null : Number(row.length_cm),
    customerPrice: toPrice(price?.customer_price),
    currency: price?.currency?.trim() || null,
    status: row.status,
    rowVersion: row.row_version,
    colorsEnabled: row.colors_enabled === true && colors.length > 0,
    colors,
  };
}

const BASE_SELECT =
  "id,name,brand,sku,category,description,status,row_version,product_prices(currency,customer_price),product_specs(label,value),product_images(url,position)";
/** Com estoque (proposta 0004). Antes dela a coluna não existe e cai no BASE_SELECT. */
const PUBLIC_SELECT = `${BASE_SELECT},stock_quantity,stock_confirmed,weight_kg,height_cm,width_cm,length_cm`;
/** Com cores. Antes da migration de cores as colunas não existem e cai no PUBLIC_SELECT. */
const COLOR_SELECT = `${PUBLIC_SELECT},colors_enabled,color_options`;

/** 42703 = coluna inexistente (0004 ainda não aplicada). */
export const isMissingStockColumn = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42703" || /stock_quantity/.test(e.message ?? ""));

/** Aplica o preço da promoção ativa: o preço cheio vira `originalPrice` (riscado). */
export function withPromotions<T extends CatalogProduct>(
  products: T[],
  promos: { product_id: string; promo_price: number | string }[],
): T[] {
  const byId = new Map(promos.map((p) => [p.product_id, toPrice(p.promo_price)]));
  return products.map((p) => {
    const promo = byId.get(p.slug);
    return promo != null && p.customerPrice != null && promo < p.customerPrice
      ? { ...p, originalPrice: p.customerPrice, customerPrice: promo }
      : p;
  });
}

/** Promoções ativas da loja; sem a migration ou com erro, a loja segue com o preço cheio. */
async function promotionPrices(client: SupabaseClient, store: string) {
  try {
    const { data, error } = await client.rpc("storefront_promotion_prices", { p_store: store });
    return error ? [] : ((data ?? []) as { product_id: string; promo_price: number | string }[]);
  } catch {
    return [];
  }
}

export function createSupabaseCatalog(sb: () => SupabaseClient = getSupabase) {
  const withStockFallback = async (
    run: (
      sel: string,
    ) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>,
    ...selects: string[]
  ) => {
    // Tenta do mais completo ao mais simples, enquanto faltar coluna no banco.
    let r = await run(selects[0]!);
    for (const sel of selects.slice(1)) {
      if (!isMissingStockColumn(r.error)) break;
      r = await run(sel);
    }
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  return {
    listPublished: async (storeId?: string): Promise<SupabaseCatalogProduct[]> => {
      const client = sb();
      const store = storeId ?? (await currentStoreId());
      const [data, setting, promos] = await Promise.all([
        withStockFallback(
          (s) =>
            client
              .from("products")
              .select(s)
              .eq("store_id", store)
              .eq("status", "published")
              .order("name"),
          COLOR_SELECT,
          PUBLIC_SELECT,
          BASE_SELECT,
        ),
        client
          .from("platform_settings")
          .select("setting_value")
          .eq("setting_key", "manual_stock_confirmation")
          .eq("store_id", store)
          .maybeSingle(),
        promotionPrices(client, store),
      ]);
      const manual = setting.error
        ? true
        : (setting.data?.setting_value as { enabled?: boolean } | null)?.enabled !== false;
      return withPromotions(
        ((data ?? []) as unknown as SbProductRow[])
          .map(fromSupabase)
          .map((p) => ({ ...p, stockConfirmed: manual ? p.stockConfirmed : true })),
        promos,
      );
    },
    get: async (id: string): Promise<SupabaseCatalogProduct | null> => {
      const client = sb();
      const store = await currentStoreId();
      const [data, setting, promos] = await Promise.all([
        withStockFallback(
          (s) =>
            client
              .from("products")
              .select(s)
              .eq("id", id)
              .eq("store_id", store)
              .eq("status", "published")
              .maybeSingle(),
          COLOR_SELECT,
          PUBLIC_SELECT,
          BASE_SELECT,
        ),
        client
          .from("platform_settings")
          .select("setting_value")
          .eq("setting_key", "manual_stock_confirmation")
          .eq("store_id", store)
          .maybeSingle(),
        promotionPrices(client, store),
      ]);
      if (!data) return null;
      const product = fromSupabase(data as unknown as SbProductRow);
      const manual = setting.error
        ? true
        : (setting.data?.setting_value as { enabled?: boolean } | null)?.enabled !== false;
      return withPromotions(
        [{ ...product, stockConfirmed: manual ? product.stockConfirmed : true }],
        promos,
      )[0]!;
    },
    listAdmin: async (): Promise<SupabaseCatalogProduct[]> => {
      const store = await adminStoreId();
      const data = await withStockFallback(
        (s) =>
          sb()
            .from("products")
            .select(s)
            .eq("store_id", store)
            .order("updated_at", { ascending: false }),
        COLOR_SELECT,
        PUBLIC_SELECT,
        BASE_SELECT,
      );
      return ((data ?? []) as unknown as SbProductRow[]).map(fromSupabase);
    },
    saveAdmin: async (input: {
      id?: string;
      name: string;
      brand: string;
      sku: string;
      category: string;
      description: string;
      status: "draft" | "published";
      customerPrice: number | null;
      imageUrl: string;
      weightKg: number | null;
      heightCm: number | null;
      widthCm: number | null;
      lengthCm: number | null;
    }): Promise<string> => {
      const { data, error } = await sb().rpc("admin_save_product", {
        p_id: input.id || null,
        p_name: input.name.trim(),
        p_brand: input.brand.trim(),
        p_sku: input.sku.trim() || null,
        p_category: input.category.trim() || null,
        p_description: input.description.trim() || null,
        p_status: input.status,
        p_customer_price: input.customerPrice,
        p_image_url: input.imageUrl.trim() || null,
        p_weight_kg: input.weightKg,
        p_height_cm: input.heightCm,
        p_width_cm: input.widthCm,
        p_length_cm: input.lengthCm,
      });
      if (error) {
        const status =
          error.code === "23505"
            ? 409
            : error.code === "42501"
              ? 403
              : error.code === "23514"
                ? 422
                : error.code === "PGRST202"
                  ? 404
                  : 400;
        throw new ApiError(
          status === 409
            ? "SKU já cadastrado."
            : status === 403
              ? "Sua conta não tem permissão de administrador."
              : error.message,
          status,
        );
      }
      return String(data);
    },
    /** Atualiza a galeria sem deixar um produto publicado temporariamente sem imagens. */
    saveProductImages: async (
      productId: string,
      existingUrls: string[],
      files: File[],
    ): Promise<string[]> => {
      const client = sb();
      const uploadedUrls: string[] = [];
      for (const file of files) {
        const extByType: Record<string, string> = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/avif": "avif",
        };
        const extensionFromName = file.name.split(".").pop()?.toLowerCase();
        const ext =
          extByType[file.type] ??
          (extensionFromName === "jpeg" || extensionFromName === "jpg"
            ? "jpg"
            : extensionFromName === "png"
              ? "png"
              : extensionFromName === "webp"
                ? "webp"
                : extensionFromName === "avif"
                  ? "avif"
                  : undefined);
        if (!ext)
          throw new Error(
            `Formato de imagem não permitido: "${file.name}" (tipo ${file.type || "não informado"}).`,
          );
        if (file.size > 8 * 1024 * 1024) throw new Error("Cada imagem deve ter no máximo 8 MB.");
        const path = `${productId}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await client.storage
          .from("product-images")
          .upload(path, file, {
            cacheControl: "31536000",
            contentType: file.type,
            upsert: false,
          });
        if (uploadError)
          throw new Error(`Falha ao enviar a imagem "${file.name}": ${uploadError.message}`);
        uploadedUrls.push(client.storage.from("product-images").getPublicUrl(path).data.publicUrl);
      }

      const urls = [...existingUrls, ...uploadedUrls].slice(0, 10);
      const { data: currentRows, error: readError } = await client
        .from("product_images")
        .select("id,url,position")
        .eq("product_id", productId)
        .order("position", { ascending: true });
      if (readError)
        throw new Error(`Não foi possível carregar a galeria atual: ${readError.message}`);

      const current = (currentRows ?? []) as { id: number; url: string; position: number }[];
      // Primeiro desloca posições para evitar colisões com a restrição UNIQUE(product_id, position)
      // ao reordenar fotos. Nenhuma linha é removida nesta etapa, evitando violar a regra
      // que exige imagens para produtos publicados.
      if (current.length) {
        const offset = Math.max(...current.map((row) => row.position), 0) + current.length + 1;
        // Desloca da maior posição para a menor para não colidir com a restrição UNIQUE.
        for (const row of [...current].sort((a, b) => b.position - a.position)) {
          const { error: shiftError } = await client
            .from("product_images")
            .update({ position: row.position + offset })
            .eq("id", row.id)
            .eq("product_id", productId);
          if (shiftError)
            throw new Error(`Não foi possível preparar a ordem das imagens: ${shiftError.message}`);
        }
      }

      // Atualiza as linhas existentes e insere as imagens adicionais antes de excluir qualquer
      // sobra; assim o produto publicado mantém imagens durante todo o processo.
      const sharedCount = Math.min(current.length, urls.length);
      for (let i = 0; i < sharedCount; i++) {
        const { error } = await client
          .from("product_images")
          .update({ url: urls[i], position: i })
          .eq("id", current[i]!.id)
          .eq("product_id", productId);
        if (error) throw new Error(`Não foi possível atualizar a foto ${i + 1}: ${error.message}`);
      }

      if (urls.length > current.length) {
        const additions = urls.slice(current.length).map((url, offset) => ({
          product_id: productId,
          url,
          position: current.length + offset,
        }));
        const { error } = await client.from("product_images").insert(additions);
        if (error)
          throw new Error(`Não foi possível salvar as imagens adicionais: ${error.message}`);
      }

      if (current.length > urls.length) {
        const idsToRemove = current.slice(urls.length).map((row) => row.id);
        const { error } = await client
          .from("product_images")
          .delete()
          .eq("product_id", productId)
          .in("id", idsToRemove);
        if (error)
          throw new Error(`Não foi possível remover as fotos excedentes: ${error.message}`);
      }
      return urls;
    },
    /** Lê a galeria diretamente da tabela, sem depender do relacionamento aninhado do catálogo. */
    getProductImages: async (productId: string): Promise<string[]> => {
      const { data, error } = await sb()
        .from("product_images")
        .select("url,position")
        .eq("product_id", productId)
        .order("position", { ascending: true });
      if (error)
        throw new Error(`Não foi possível carregar a galeria do produto: ${error.message}`);
      return ((data ?? []) as { url: string; position: number }[])
        .sort((a, b) => a.position - b.position)
        .map((row) => row.url)
        .filter(isHttpsUrl);
    },
    /** Requer proposta 0004. null = estoque não informado. */
    saveColors: async (id: string, enabled: boolean, colors: ProductColor[]): Promise<void> => {
      const { error } = await sb()
        .from("products")
        .update({ colors_enabled: enabled, color_options: colors })
        .eq("id", id);
      if (error)
        throw new Error(
          isMissingStockColumn(error)
            ? "As cores ainda não foram ativadas no banco. Rode a atualização de cores no Supabase."
            : error.message,
        );
    },
    setStock: async (id: string, stock: number | null, confirmed = false): Promise<void> => {
      const { error } = await sb().rpc("set_product_stock", {
        p_id: id,
        p_stock: stock,
        p_confirmed: confirmed,
      });
      if (error)
        throw new Error(
          error.code === "PGRST202"
            ? "O controle de estoque ainda não foi ativado no banco."
            : error.message,
        );
    },
    getStockConfirmationMode: async (): Promise<boolean> => {
      const { data, error } = await sb()
        .from("platform_settings")
        .select("setting_value")
        .eq("setting_key", "manual_stock_confirmation")
        .eq("store_id", await adminStoreId())
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.setting_value as { enabled?: boolean } | null)?.enabled !== false;
    },
    setStockConfirmationMode: async (enabled: boolean): Promise<void> => {
      const { error } = await sb().rpc("set_stock_confirmation_mode", { p_enabled: enabled });
      if (error) throw new Error(error.message);
    },
  };
}
