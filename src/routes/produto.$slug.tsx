import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  ZoomIn,
  Ruler,
  ShoppingCart,
  ArrowRight,
  ShoppingBag,
  Coins,
} from "lucide-react";
import { useLoyalty } from "@/hooks/useLoyalty";
import { pointsForAmount } from "@/lib/loyalty";
import { toast } from "sonner";
import { SiteShell } from "@/components/shop/SiteShell";
import { ProductComparison } from "@/components/shop/ProductComparison";
import { ShippingEstimate } from "@/components/shop/ShippingEstimate";
import { trackAddToCart, trackViewItem } from "@/lib/analytics";
import { availabilityLabel, PriceWithPromo, ProductImage } from "@/components/shop/ProductCard";
import { EmptyState, ErrorState, LoadingState } from "@/components/shop/states";
import { Button } from "@/components/ui/button";
import { useCart } from "@/lib/cart";
import { canSell } from "@/lib/cart";
import { catalogService } from "@/services";
import { formatPrice, slugifyProductName, type ProductColor } from "@/services/catalog";
import { LoyaltyName, storeNameFrom, useStoreIdentity } from "@/services/storeIdentity";

const productQueryKey = (slug: string) => ["product", slug] as const;

/** Resolve o produto pelo slug legível (ou UUID antigo). */
async function fetchProduct(slug: string) {
  // URLs antigas com UUID continuam funcionando. Slugs legíveis são resolvidos pelo nome público.
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
  if (isUuid) return catalogService.get(slug);
  const listing = await catalogService.list();
  const match = listing.products.find((product) => slugifyProductName(product.name) === slug);
  return match ? catalogService.get(match.slug) : { product: null };
}

const plainText = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
/** Corta no limite sem quebrar palavra ao meio. */
const clip = (value: string, max: number) => {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[ ,;:.]+$/, "") + "…";
};
/** JSON dentro de <script> não pode conter "<" literal (evita fechar a tag com conteúdo do cadastro). */
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

type ProductMeta = {
  name: string;
  description: string;
  image: string | null;
  sku: string | null;
  brand: string | null;
  price: number | null;
  currency: string;
  available: boolean;
};

export const Route = createFileRoute("/produto/$slug")({
  // Carrega no servidor para que Google e WhatsApp vejam nome, descrição e foto do produto.
  // Falhas aqui nunca quebram a página: o componente refaz a consulta no navegador.
  loader: async ({ params, context }): Promise<ProductMeta | null> => {
    try {
      const data = await context.queryClient.ensureQueryData({
        queryKey: productQueryKey(params.slug),
        queryFn: () => fetchProduct(params.slug),
      });
      const product = data.product;
      if (!product) return null;
      return {
        name: product.name,
        description: clip(plainText(product.description), 160),
        image: product.images[0] ?? null,
        sku: product.sku,
        brand: product.brand,
        price: product.customerPrice,
        currency: product.currency ?? "BRL",
        available: canSell(product),
      };
    } catch {
      return null;
    }
  },
  head: ({ loaderData, matches }) => {
    const meta = loaderData ?? null;
    const SITE_NAME = storeNameFrom(matches) || "Loja";
    const title = meta ? `${meta.name} | ${SITE_NAME}` : `Produto | ${SITE_NAME}`;
    const priceText = meta?.price != null ? formatPrice(meta.price, meta.currency) : null;
    const description = meta
      ? clip(
          [
            meta.description || `${meta.name} com envio do Brasil e nota fiscal.`,
            priceText ? `Por ${priceText}.` : "",
          ]
            .filter(Boolean)
            .join(" "),
          200,
        )
      : "Detalhes técnicos, disponibilidade e condições do produto.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:site_name", content: SITE_NAME },
        ...(meta?.image ? [{ property: "og:image", content: meta.image }] : []),
        ...(meta?.price != null
          ? [
              { property: "product:price:amount", content: meta.price.toFixed(2) },
              { property: "product:price:currency", content: meta.currency },
            ]
          : []),
        { name: "twitter:card", content: meta?.image ? "summary_large_image" : "summary" },
      ],
      scripts: meta
        ? [
            {
              type: "application/ld+json",
              children: safeJson({
                "@context": "https://schema.org",
                "@type": "Product",
                name: meta.name,
                ...(meta.description ? { description: meta.description } : {}),
                ...(meta.image ? { image: [meta.image] } : {}),
                ...(meta.sku ? { sku: meta.sku } : {}),
                ...(meta.brand ? { brand: { "@type": "Brand", name: meta.brand } } : {}),
                ...(meta.price != null
                  ? {
                      offers: {
                        "@type": "Offer",
                        price: meta.price.toFixed(2),
                        priceCurrency: meta.currency,
                        availability: meta.available
                          ? "https://schema.org/InStock"
                          : "https://schema.org/OutOfStock",
                        itemCondition: "https://schema.org/NewCondition",
                      },
                    }
                  : {}),
              }),
            },
          ]
        : [],
    };
  },
  component: ProductPage,
});

function ProductPage() {
  const store = useStoreIdentity();
  const { slug } = Route.useParams();
  const q = useQuery({ queryKey: productQueryKey(slug), queryFn: () => fetchProduct(slug) });
  const cart = useCart();
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [purchaseQty, setPurchaseQty] = useState(1);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  /** Cor escolhida (produtos com escolha de cor) e a foto dela, quando não está na galeria. */
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [colorImage, setColorImage] = useState<string | null>(null);
  /** Posição inicial do toque, para trocar de foto deslizando o dedo. */
  const touchX = useRef<number | null>(null);
  const images = q.data?.product?.images?.filter(Boolean) ?? [];
  const activeImage = colorImage ?? images[activeImageIndex] ?? images[0];
  const colorOptions: ProductColor[] = q.data?.product?.colorsEnabled
    ? (q.data.product.colors ?? [])
    : [];
  /** Navegar pela galeria volta às fotos do produto. */
  const clearColorImageThen = (next: (i: number) => number) => {
    setColorImage(null);
    setActiveImageIndex(next);
  };
  const chooseColor = (color: ProductColor) => {
    if (!color.available) return;
    setSelectedColor(color.name);
    if (color.image) {
      const index = images.indexOf(color.image);
      if (index >= 0) {
        setActiveImageIndex(index);
        setColorImage(null);
      } else setColorImage(color.image);
    }
  };
  useEffect(() => {
    setActiveImageIndex(0);
    setLightboxOpen(false);
    setPurchaseQty(1);
    setSelectedColor(null);
    setColorImage(null);
  }, [slug]);
  // Já começa com a primeira cor disponível marcada, como nas lojas de óculos.
  useEffect(() => {
    if (selectedColor || colorOptions.length === 0) return;
    const first = colorOptions.find((c) => c.available);
    if (first) chooseColor(first);
  }, [colorOptions.length, slug]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewed = q.data?.product ?? null;
  useEffect(() => {
    if (viewed)
      trackViewItem(
        {
          id: viewed.slug,
          name: viewed.name,
          price: viewed.customerPrice,
          category: viewed.category,
          brand: viewed.brand,
        },
        viewed.currency ?? "BRL",
      );
  }, [viewed?.slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxOpen(false);
      if (event.key === "ArrowRight")
        clearColorImageThen((index) => (index + 1) % Math.max(images.length, 1));
      if (event.key === "ArrowLeft")
        clearColorImageThen(
          (index) => (index - 1 + Math.max(images.length, 1)) % Math.max(images.length, 1),
        );
    };
    window.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [lightboxOpen, images.length]);
  // Programa de pontos: selo "Ganhe X pontos".
  const loyaltySettings = useLoyalty().data?.settings;
  const loyaltyEarn =
    loyaltySettings?.enabled && q.data?.product?.customerPrice != null
      ? pointsForAmount(
          Number(q.data?.product?.customerPrice) * purchaseQty,
          loyaltySettings.points_per_real,
        )
      : 0;
  const p = q.data?.product;
  const relatedQuery = useQuery({
    queryKey: ["related-products", p?.slug, p?.category, p?.brand],
    enabled: !!p,
    staleTime: 60_000,
    queryFn: async () => {
      const listing = await catalogService.list();
      const products = listing.products.filter((item) => item.slug !== p?.slug);
      const sameCategory = products.filter(
        (item) =>
          item.category?.toLocaleLowerCase("pt-BR") === p?.category?.toLocaleLowerCase("pt-BR"),
      );
      const sameBrand = products.filter(
        (item) =>
          item.brand &&
          item.brand.toLocaleLowerCase("pt-BR") === p?.brand?.toLocaleLowerCase("pt-BR"),
      );
      const ranked = [...sameCategory, ...sameBrand, ...products].filter(
        (item, index, all) => all.findIndex((candidate) => candidate.slug === item.slug) === index,
      );
      return { products: ranked.slice(0, 4) };
    },
  });
  // Ficha técnica: medidas e materiais cadastrados como especificações (ex.: "Largura da lente").
  const specs = (p?.specs ?? []).filter((item) => item.label.trim() && item.value.trim());
  const needsColor = colorOptions.length > 0;
  const colorChoice = colorOptions.find((c) => c.name === selectedColor) ?? null;
  const addToCart = () => {
    if (!p) return;
    if (needsColor && !colorChoice) {
      toast.error("Escolha a cor antes de adicionar ao carrinho.");
      return;
    }
    if (
      cart.add({
        slug: p.slug,
        name: p.name,
        image: colorChoice?.image ?? p.images[0] ?? null,
        maxQty: p.stock,
        qty: purchaseQty,
        color: colorChoice?.name ?? null,
      })
    ) {
      toast.success(
        `${purchaseQty} ${purchaseQty === 1 ? "unidade adicionada" : "unidades adicionadas"} ao carrinho${colorChoice ? ` (cor ${colorChoice.name})` : ""}`,
      );
      trackAddToCart(
        {
          id: p.slug,
          name: p.name,
          price: p.customerPrice,
          quantity: purchaseQty,
          category: p.category,
          brand: p.brand,
        },
        p.currency ?? "BRL",
      );
    } else toast.error("A quantidade solicitada ultrapassa o estoque disponível.");
  };

  return (
    <SiteShell>
      <div className="mx-auto max-w-7xl px-4 pb-28 pt-3 sm:py-12">
        <nav
          aria-label="Trilha"
          className="mb-3 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground sm:mb-6 sm:text-sm"
        >
          <Link to="/catalogo" className="transition hover:text-brand">
            Catálogo
          </Link>
          {p?.category && (
            <>
              <span>/</span>
              <Link
                to="/catalogo"
                search={{ categoria: p.category }}
                className="transition hover:text-brand"
              >
                {p.category}
              </Link>
            </>
          )}
          <span>/</span>
          <span className="min-w-0 truncate text-foreground">
            {p?.name ?? "Detalhes do produto"}
          </span>
        </nav>
        {q.isPending ? (
          <LoadingState />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : !p ? (
          <EmptyState title="Produto não encontrado">
            <Link to="/catalogo" className="underline">
              Voltar ao catálogo
            </Link>
          </EmptyState>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(360px,.92fr)] lg:gap-x-12 lg:gap-y-0">
            <section className="min-w-0 lg:col-start-1 lg:row-start-1">
              <div className="group relative overflow-hidden rounded-2xl bg-white shadow-[0_12px_36px_-28px_rgba(15,23,42,.35)]">
                <button
                  type="button"
                  onClick={() => activeImage && setLightboxOpen(true)}
                  onTouchStart={(event) => {
                    touchX.current = event.touches[0]?.clientX ?? null;
                  }}
                  onTouchEnd={(event) => {
                    const start = touchX.current;
                    const end = event.changedTouches[0]?.clientX;
                    touchX.current = null;
                    if (
                      start == null ||
                      end == null ||
                      images.length < 2 ||
                      Math.abs(end - start) < 40
                    )
                      return;
                    event.preventDefault();
                    clearColorImageThen(
                      (i) => (i + (end < start ? 1 : -1) + images.length) % images.length,
                    );
                  }}
                  className="relative flex aspect-square w-full items-center justify-center overflow-hidden bg-gradient-to-br from-white via-white to-slate-50 p-5 sm:p-10"
                  aria-label="Ampliar imagem do produto"
                  disabled={!activeImage}
                >
                  {activeImage ? (
                    <ProductImage
                      src={activeImage}
                      alt={p.name}
                      className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.025]"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                      Imagem indisponível
                    </div>
                  )}
                  <span className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition group-hover:bg-white">
                    <ZoomIn className="h-4 w-4" />{" "}
                    <span className="hidden sm:inline">Ampliar imagem</span>
                  </span>
                  {images.length > 1 && (
                    <span className="absolute left-4 top-4 rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-white">
                      {activeImageIndex + 1} / {images.length}
                    </span>
                  )}
                </button>
                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        clearColorImageThen((i) => (i - 1 + images.length) % images.length)
                      }
                      aria-label="Imagem anterior"
                      className="absolute left-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-white/95 text-slate-800 shadow-md transition hover:scale-105 hover:bg-white"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => clearColorImageThen((i) => (i + 1) % images.length)}
                      aria-label="Próxima imagem"
                      className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-white/95 text-slate-800 shadow-md transition hover:scale-105 hover:bg-white"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>
              {images.length > 0 && (
                <div className="mt-4">
                  <div className="mb-2 hidden items-center justify-between gap-3 sm:flex">
                    <p className="text-sm font-semibold text-foreground">Galeria do produto</p>
                    <p className="text-xs text-muted-foreground">
                      {images.length} {images.length === 1 ? "imagem" : "imagens"}
                    </p>
                  </div>
                  <div className="flex gap-3 overflow-x-auto pb-2">
                    {images.map((src, index) => (
                      <button
                        key={src + index}
                        type="button"
                        onClick={() => {
                          setColorImage(null);
                          setActiveImageIndex(index);
                        }}
                        aria-label={`Ver imagem ${index + 1}`}
                        aria-pressed={!colorImage && activeImageIndex === index}
                        className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-xl sm:h-24 sm:w-24 sm:rounded-2xl bg-muted/35 p-1 transition sm:h-24 sm:w-24 ${!colorImage && activeImageIndex === index ? "ring-2 ring-brand ring-offset-2 ring-offset-background" : "opacity-75 hover:opacity-100"}`}
                      >
                        <ProductImage
                          src={src}
                          alt={`${p.name} — imagem ${index + 1}`}
                          className="h-full w-full rounded-lg object-contain"
                        />
                        {!colorImage && activeImageIndex === index && (
                          <span className="absolute inset-x-1 bottom-1 h-0.5 rounded-full bg-brand" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-4 hidden flex-wrap items-center gap-x-5 gap-y-2 px-1 py-2 text-xs text-muted-foreground sm:flex">
                <span className="inline-flex items-center gap-2">
                  <Maximize2 className="h-4 w-4 text-brand" /> Imagens ampliáveis
                </span>
                <span>Fotos do produto e detalhes visuais</span>
              </div>
            </section>
            <section
              aria-label="Detalhes do produto"
              className="order-last min-w-0 lg:order-none lg:col-start-1 lg:row-start-2"
            >
              <section className="rounded-2xl bg-card/60 p-4 sm:p-6 lg:mt-6">
                <div className="flex items-center gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
                      Sobre o produto
                    </p>
                    <h2 className="mt-1 text-xl font-bold">Descrição</h2>
                  </div>
                </div>
                <div className="mt-5 space-y-4 text-sm leading-7 text-foreground/80">
                  {(
                    p.description ||
                    "Fale com a nossa equipe para mais informações sobre este produto."
                  )
                    .split(/\n\s*\n/)
                    .map((paragraph, index) =>
                      paragraph.trim() ? (
                        <p key={index} className="whitespace-pre-line">
                          {paragraph.trim()}
                        </p>
                      ) : null,
                    )}
                </div>
              </section>

              {specs.length > 0 && (
                <section
                  className="mt-6 rounded-2xl bg-card/60 p-4 sm:p-6"
                  aria-labelledby="product-specs-heading"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand/10 text-brand">
                      <Ruler className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.15em] text-brand">
                        Ficha técnica
                      </p>
                      <h2 id="product-specs-heading" className="mt-1 text-lg font-bold">
                        Medidas e detalhes
                      </h2>
                    </div>
                  </div>
                  <dl className="mt-4 divide-y divide-border/70">
                    {specs.map((item) => (
                      <div
                        key={item.label}
                        className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 py-2.5 text-sm"
                      >
                        <dt className="font-semibold text-foreground">{item.label}</dt>
                        <dd className="text-muted-foreground">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
            </section>
            <div className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
              <div className="rounded-2xl bg-transparent p-0 sm:p-1">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                  {p.category}
                </div>
                <h1 className="mt-2 text-2xl font-bold leading-tight tracking-tight sm:mt-3 sm:text-4xl">
                  {p.name}
                </h1>
                {(p.brand || p.sku) && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[p.brand, p.sku && `SKU ${p.sku}`].filter(Boolean).join(" · ")}
                  </p>
                )}
                <div className="mt-5 border-b border-border/70 pb-5 pt-3">
                  <>
                    <p className="font-display text-4xl font-bold text-foreground">
                      <PriceWithPromo p={p} />
                    </p>
                    {loyaltyEarn > 0 && (
                      <Link
                        to="/meus-pontos"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-sm font-semibold text-brand hover:bg-orange-100"
                      >
                        <Coins className="size-4" />
                        Ganhe {loyaltyEarn.toLocaleString("pt-BR")} pontos no <LoyaltyName />
                      </Link>
                    )}
                  </>
                </div>
                {p.customerPrice == null && (
                  <p className="text-sm text-muted-foreground">Preço sob consulta.</p>
                )}
                <p className="mt-4 text-sm font-medium">{availabilityLabel(p)}</p>
                {p.stock == null && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Estoque a confirmar — venda indisponível no momento
                  </p>
                )}
                {p.stock != null && (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {p.stock <= 0
                      ? "Sem estoque no momento"
                      : `${p.stock} ${p.stock === 1 ? "unidade disponível" : "unidades disponíveis"}`}
                  </p>
                )}
                {needsColor && (
                  <fieldset className="mt-5">
                    <legend className="text-sm font-semibold">
                      Cor:{" "}
                      <span className="font-normal text-muted-foreground">
                        {colorChoice?.name ?? "escolha uma opção"}
                      </span>
                    </legend>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {colorOptions.map((color) => {
                        const active = color.name === selectedColor;
                        return (
                          <button
                            key={color.name}
                            type="button"
                            onClick={() => chooseColor(color)}
                            disabled={!color.available}
                            aria-pressed={active}
                            title={color.available ? color.name : `${color.name} (esgotada)`}
                            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                              active
                                ? "border-brand bg-brand-soft font-semibold text-foreground ring-1 ring-brand"
                                : color.available
                                  ? "border-border bg-white text-foreground hover:border-brand"
                                  : "cursor-not-allowed border-border bg-muted/40 text-muted-foreground line-through opacity-70"
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="size-5 shrink-0 rounded-full border border-black/15 shadow-inner"
                              style={{ backgroundColor: color.hex }}
                            />
                            {color.name}
                            {!color.available && <span className="sr-only"> (esgotada)</span>}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="w-full sm:w-32">
                    <label htmlFor="product-quantity" className="mb-1.5 block text-sm font-medium">
                      Quantidade
                    </label>
                    <div className="flex h-12 items-center overflow-hidden rounded-xl bg-muted/55 ring-1 ring-inset ring-border/70">
                      <button
                        type="button"
                        aria-label="Diminuir quantidade"
                        disabled={purchaseQty <= 1}
                        onClick={() => setPurchaseQty((qty) => Math.max(1, qty - 1))}
                        className="h-full w-10 text-lg font-medium hover:bg-muted disabled:opacity-40"
                      >
                        −
                      </button>
                      <input
                        id="product-quantity"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={p.stock ?? undefined}
                        step={1}
                        value={purchaseQty}
                        onChange={(event) => {
                          const parsed = Number.parseInt(event.target.value, 10);
                          if (!Number.isFinite(parsed)) {
                            setPurchaseQty(1);
                            return;
                          }
                          setPurchaseQty(Math.max(1, Math.min(p.stock ?? 999, parsed)));
                        }}
                        className="h-full min-w-0 w-full bg-transparent text-center font-semibold outline-none"
                        aria-describedby="product-quantity-help"
                      />
                      <button
                        type="button"
                        aria-label="Aumentar quantidade"
                        disabled={p.stock == null || purchaseQty >= p.stock}
                        onClick={() => setPurchaseQty((qty) => Math.min(p.stock ?? qty, qty + 1))}
                        className="h-full w-10 text-lg font-medium hover:bg-muted disabled:opacity-40"
                      >
                        +
                      </button>
                    </div>
                    <p id="product-quantity-help" className="mt-1 text-xs text-muted-foreground">
                      {p.stock != null ? `Máximo: ${p.stock}` : "Estoque a confirmar"}
                    </p>
                  </div>
                  <Button
                    className="h-12 min-h-12 w-full min-w-0 flex-1 whitespace-normal rounded-xl px-4 text-center text-sm font-bold leading-tight shadow-sm transition-all hover:-translate-y-0.5 sm:mt-[1.625rem] bg-graphite text-graphite-foreground hover:bg-brand hover:text-brand-foreground sm:text-base"
                    size="lg"
                    disabled={
                      !canSell(p) ||
                      purchaseQty < 1 ||
                      (p.stock != null && purchaseQty > p.stock) ||
                      (needsColor && !colorChoice)
                    }
                    onClick={addToCart}
                  >
                    {!canSell(p) ? (
                      "Indisponível"
                    ) : (
                      <>
                        <ShoppingCart className="mr-2 size-4" />
                        Adicionar ao carrinho
                        <ArrowRight className="ml-2 size-4" />
                      </>
                    )}
                  </Button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <Button
                    asChild
                    variant="outline"
                    className="h-10 min-w-0 rounded-xl border-border/70 bg-muted/35 text-xs font-semibold hover:bg-muted/70 sm:text-sm"
                  >
                    <Link to="/carrinho">
                      <ShoppingBag className="mr-1.5 size-3.5" />
                      Carrinho
                    </Link>
                  </Button>
                  <Button
                    asChild
                    className="h-10 min-w-0 rounded-xl bg-brand text-xs font-semibold text-brand-foreground hover:bg-brand/90 sm:text-sm"
                  >
                    <Link to="/checkout">
                      Finalizar compra
                      <ArrowRight className="ml-1.5 size-3.5" />
                    </Link>
                  </Button>
                </div>
                {canSell(p) && <ShippingEstimate productId={p.slug} qty={purchaseQty} />}
                {store.comparison && (
                  <div className="mt-3">
                    <ProductComparison product={p} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {p && (relatedQuery.data?.products.length ?? 0) > 0 && (
          <section
            className="mt-12 border-t border-border/70 pt-9 sm:mt-16 sm:pt-12"
            aria-labelledby="related-products-heading"
          >
            <div className="mb-6 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
                  Continue explorando
                </p>
                <h2
                  id="related-products-heading"
                  className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl"
                >
                  Produtos relacionados
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Outros modelos que combinam com você.
                </p>
              </div>
              <Link
                to="/catalogo"
                className="hidden shrink-0 text-sm font-semibold text-foreground transition hover:text-brand sm:inline-flex"
              >
                Ver catálogo{" "}
                <span aria-hidden="true" className="ml-1">
                  →
                </span>
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5">
              {(relatedQuery.data?.products ?? []).map((item) => (
                <Link
                  key={item.slug}
                  to="/produto/$slug"
                  params={{ slug: slugifyProductName(item.name) }}
                  className="group min-w-0 overflow-hidden rounded-2xl bg-card transition-all hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <div className="aspect-[4/3] overflow-hidden bg-white p-3 sm:p-4">
                    <ProductImage
                      src={item.images[0]}
                      alt={item.name}
                      className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  </div>
                  <div className="p-3 sm:p-4">
                    <p className="line-clamp-2 min-h-10 text-sm font-semibold leading-5 text-foreground">
                      {item.name}
                    </p>
                    <p className="mt-2 text-base font-bold">
                      <PriceWithPromo p={item} />
                    </p>
                    <span className="mt-3 inline-flex items-center text-xs font-semibold text-muted-foreground group-hover:text-brand">
                      Ver produto{" "}
                      <span aria-hidden="true" className="ml-1">
                        →
                      </span>
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
        {lightboxOpen && activeImage && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 p-3 backdrop-blur-sm sm:p-8"
            role="dialog"
            aria-modal="true"
            aria-label={`Galeria de imagens de ${p?.name ?? "produto"}`}
            onClick={() => setLightboxOpen(false)}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Fechar visualização"
              className="absolute right-4 top-4 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
            >
              <X className="h-6 w-6" />
            </button>
            <div className="absolute left-5 top-5 text-sm font-medium text-white/75">
              {p?.name}{" "}
              <span className="ml-2 text-white/50">
                {activeImageIndex + 1} / {images.length}
              </span>
            </div>
            {images.length > 1 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  clearColorImageThen((i) => (i - 1 + images.length) % images.length);
                }}
                aria-label="Imagem anterior"
                className="absolute left-3 top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:left-6"
              >
                <ChevronLeft className="h-7 w-7" />
              </button>
            )}
            <div
              className="flex h-full w-full max-w-6xl items-center justify-center"
              onClick={(event) => event.stopPropagation()}
            >
              <ProductImage
                src={activeImage}
                alt={p?.name ?? "Imagem do produto"}
                className="max-h-[82vh] w-full object-contain"
              />
            </div>
            {images.length > 1 && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  clearColorImageThen((i) => (i + 1) % images.length);
                }}
                aria-label="Próxima imagem"
                className="absolute right-3 top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:right-6"
              >
                <ChevronRight className="h-7 w-7" />
              </button>
            )}
            {images.length > 1 && (
              <div className="absolute inset-x-0 bottom-3 flex justify-center gap-2 overflow-x-auto px-4">
                {images.map((src, index) => (
                  <button
                    key={src + index}
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setActiveImageIndex(index);
                    }}
                    aria-label={`Selecionar imagem ${index + 1}`}
                    className={`h-12 w-12 shrink-0 overflow-hidden rounded-lg border-2 bg-white p-0.5 ${activeImageIndex === index ? "border-brand" : "border-white/25"}`}
                  >
                    <ProductImage src={src} alt="" className="h-full w-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {p && !lightboxOpen && canSell(p) && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/80 bg-background/95 p-3 pb-[calc(.75rem+env(safe-area-inset-bottom))] shadow-[0_-10px_30px_-18px_rgba(0,0,0,.35)] backdrop-blur-md sm:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-muted-foreground">
                {purchaseQty} {purchaseQty === 1 ? "unidade" : "unidades"} · total estimado
              </p>
              <p className="truncate text-lg font-extrabold leading-tight">
                {p.customerPrice != null
                  ? formatPrice(Number(p.customerPrice) * purchaseQty, p.currency)
                  : "Preço sob consulta"}
              </p>
            </div>
            <Button
              className="h-12 shrink-0 rounded-xl bg-graphite px-5 text-graphite-foreground hover:bg-brand hover:text-brand-foreground"
              disabled={
                !canSell(p) ||
                purchaseQty < 1 ||
                (p.stock != null && purchaseQty > p.stock) ||
                (needsColor && !colorChoice)
              }
              onClick={addToCart}
            >
              Adicionar ao carrinho
            </Button>
          </div>
        </div>
      )}
    </SiteShell>
  );
}
