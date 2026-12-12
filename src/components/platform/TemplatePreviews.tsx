import type { CSSProperties } from "react";
import { ProductCard } from "@/components/shop/ProductCard";
import { CartProvider } from "@/lib/cart";
import type { CatalogProduct } from "@/services/catalog";
import { TemplatePreview, type Template } from "@/services/storeIdentity";

/**
 * Prévias dos templates na landing: o cartão de produto REAL da vitrine, com produtos de
 * exemplo definidos aqui (fotos da licença gratuita do Unsplash, ver public/demo/CREDITS.md).
 * Nada vem do banco; a prévia não é clicável.
 */
const sample = (
  slug: string,
  name: string,
  category: string,
  price: number,
  image: string,
): CatalogProduct => ({
  slug,
  name,
  brand: null,
  sku: null,
  category,
  description: null,
  specs: [],
  images: [`/demo/produtos/${image}.webp`],
  inStock: true,
  stock: 10,
  customerPrice: price,
  currency: "BRL",
  colorsEnabled: false,
  colors: [],
});

export const SAMPLE_PRODUCTS: CatalogProduct[] = [
  sample("exemplo-manta", "Manta com franjas", "Casa", 129.9, "manta-azul"),
  sample("exemplo-vaso", "Vaso de cerâmica fosca", "Decoração", 54.9, "vaso-ceramica"),
  sample("exemplo-cesto", "Cesto de fibra trançada", "Organização", 69.9, "cesto-fibra"),
  sample("exemplo-luminaria", "Luminária articulada", "Decoração", 149.9, "luminaria-articulada"),
];

/** Cores neutras de uma loja qualquer: nunca as de um cliente. */
const SAMPLE_THEME = {
  "--background": "#ffffff",
  "--foreground": "#1f2937",
  "--card": "#ffffff",
  "--card-foreground": "#1f2937",
  "--primary": "#1f2937",
  "--primary-foreground": "#ffffff",
  "--secondary": "#f1f3f5",
  "--muted": "#f1f3f5",
  "--muted-foreground": "#6b7280",
  "--border": "#e5e7eb",
  "--graphite": "#1f2937",
  "--graphite-soft": "#374151",
  "--graphite-foreground": "#ffffff",
  "--graphite-muted": "#9ca3af",
  "--brand": "#2f4858",
  "--brand-strong": "#243a47",
  "--brand-light": "#7d93a1",
  "--brand-soft": "#eef2f4",
  "--brand-foreground": "#ffffff",
} as CSSProperties;

export const TEMPLATES: { id: Template; name: string }[] = [
  { id: "classico", name: "Clássico" },
  { id: "moderno", name: "Moderno" },
  { id: "minimalista", name: "Minimalista" },
];

export function TemplatePreviewCard({ template }: { template: Template }) {
  return (
    // Carrinho só para o cartão montar; a prévia é inerte e nunca adiciona nada.
    <CartProvider>
      <TemplatePreview.Provider value={template}>
        <div
          inert
          aria-hidden="true"
          data-template={template}
          style={SAMPLE_THEME}
          className="sc-shop overflow-hidden rounded-md border border-slate-300 bg-[var(--background)] text-[var(--foreground)]"
        >
          <div className="sc-topbar bg-graphite px-3 py-1.5 text-center text-[10px] text-graphite-foreground">
            Prévia com produtos de exemplo
          </div>
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <span className="font-display text-base font-semibold tracking-tight">Sua Loja</span>
            <span className="text-xs text-[var(--muted-foreground)]">Casa · Decoração</span>
          </div>
          <div className="grid grid-cols-2 gap-3 p-3">
            {SAMPLE_PRODUCTS.map((p) => (
              <ProductCard key={p.slug} product={p} />
            ))}
          </div>
        </div>
      </TemplatePreview.Provider>
    </CartProvider>
  );
}
