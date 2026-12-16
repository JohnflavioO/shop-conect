/** Modelo usado pelas telas. `inStock` null = estoque não informado. */
export type CatalogProduct = {
  slug: string;
  name: string;
  brand: string | null;
  sku: string | null;
  category: string;
  description: string | null;
  specs: { label: string; value: string }[];
  images: string[];
  inStock: boolean | null;
  /** Unidades disponíveis; null = origem não informa estoque. */
  stock: number | null;
  customerPrice: number | null;
  /** Preço sem a promoção ativa (riscado); ausente quando o produto não está em promoção. */
  originalPrice?: number | null;
  currency: string | null;
  /** Escolha de cor ligada no cadastro (como em lojas de óculos). */
  colorsEnabled: boolean;
  colors: ProductColor[];
};

/** Uma cor do produto. `available: false` aparece riscada; `image` troca a foto ao escolher. */
export type ProductColor = { name: string; hex: string; available: boolean; image: string | null };

export type CatalogList = { products: CatalogProduct[] };
export type CatalogItem = { product: CatalogProduct | null };

/** Catálogo da loja, lido do Supabase. Erros reais propagam (sem dados de demonstração). */
export const catalogService = {
  list: async (): Promise<CatalogList> => {
    const { createSupabaseCatalog } = await import("./supabaseCatalog");
    return { products: await createSupabaseCatalog().listPublished() };
  },
  get: async (slug: string): Promise<CatalogItem> => {
    const { createSupabaseCatalog } = await import("./supabaseCatalog");
    return { product: await createSupabaseCatalog().get(slug) };
  },
};

/** Gera um caminho legível para a página pública do produto. */
export const slugifyProductName = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * Categorias dos produtos exibidos. `order` é a ordem do cadastro (Admin → Categorias):
 * as que estão nele vêm primeiro, nessa ordem; as demais, em ordem alfabética.
 */
export const categoriesOf = (list: CatalogProduct[], order: string[] = []) => {
  const rank = new Map(order.map((name, index) => [name.trim().toLowerCase(), index]));
  const pos = (name: string) => rank.get(name.trim().toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
  return [...new Set(list.map((p) => p.category).filter(Boolean))].sort(
    (a, b) => pos(a) - pos(b) || a.localeCompare(b, "pt-BR"),
  );
};

export const formatPrice = (value: number, currency: string | null) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: currency ?? "BRL" }).format(value);

export const filterCatalog = (
  list: CatalogProduct[],
  f: {
    q?: string | undefined;
    categoria?: string | undefined;
    disponivel?: boolean | undefined;
    promocao?: boolean | undefined;
  },
) => {
  const term = (f.q ?? "").toLowerCase();
  return list.filter(
    (p) =>
      (!term ||
        p.name.toLowerCase().includes(term) ||
        (p.sku ?? "").toLowerCase().includes(term)) &&
      (!f.categoria || p.category === f.categoria) &&
      (!f.disponivel || p.inStock !== false) &&
      (!f.promocao || p.originalPrice != null),
  );
};
