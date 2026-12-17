import { Link, useNavigate } from "@tanstack/react-router";
import { Heart, Package } from "lucide-react";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";
import { toast } from "sonner";
import { useCart } from "@/lib/cart";
import { trackAddToCart } from "@/lib/analytics";
import { canSell } from "@/lib/cart";
import { formatPrice, slugifyProductName, type CatalogProduct } from "@/services/catalog";
import { useStoreIdentity } from "@/services/storeIdentity";

export function ProductImage({
  src,
  alt = "",
  className = "",
}: {
  src?: string | undefined;
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (src && !failed)
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`bg-white object-contain ${className}`}
      />
    );
  return (
    <div
      data-testid="image-fallback"
      className={`flex items-center justify-center bg-secondary text-muted-foreground ${className}`}
    >
      <Package className="size-10 opacity-40" aria-hidden />
    </div>
  );
}

export const availabilityLabel = (p: CatalogProduct) =>
  p.inStock === false || p.stock === 0
    ? "Indisponível"
    : p.stock == null
      ? "Estoque a confirmar"
      : "Disponível";

export const priceLabel = (p: CatalogProduct) =>
  p.customerPrice != null ? formatPrice(p.customerPrice, p.currency) : "Preço sob consulta";

/** % de desconto da promoção ativa (0 = sem promoção). */
const discountPercent = (p: CatalogProduct) =>
  p.originalPrice && p.customerPrice != null
    ? Math.round((1 - p.customerPrice / p.originalPrice) * 100)
    : 0;

/** Selo com o % de desconto, no canto da foto. */
function DiscountBadge({ p }: { p: CatalogProduct }) {
  const pct = discountPercent(p);
  if (pct < 1) return null;
  return (
    <span
      aria-label={`${pct}% de desconto`}
      className="absolute right-2 top-2 z-10 rounded-full bg-red-600 px-3 py-1.5 text-sm font-extrabold text-white shadow-md sm:right-3 sm:top-3 sm:px-3.5 sm:text-base"
    >
      -{pct}%
    </span>
  );
}

/** Preço com o valor cheio riscado antes, quando o produto está em promoção. */
export function PriceWithPromo({ p }: { p: CatalogProduct }) {
  if (p.originalPrice == null) return <>{priceLabel(p)}</>;
  return (
    <>
      <s className="mr-2 text-[0.65em] font-normal opacity-60">
        <span className="sr-only">De </span>
        {formatPrice(p.originalPrice, p.currency)}
      </s>
      <span className="sr-only">por </span>
      {priceLabel(p)}
    </>
  );
}

export function ProductCard({ product }: { product: CatalogProduct }) {
  const cart = useCart();
  const navigate = useNavigate();
  const unavailable = !canSell(product);
  const productParams = { slug: slugifyProductName(product.name) };
  /** Com escolha de cor, o cliente escolhe a cor na página do produto antes de comprar. */
  const needsColor = product.colorsEnabled && product.colors.length > 0;
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string | null>(null);

  // A sessão faz parte da chave para que os preços sejam recalculados ao entrar/sair
  // da conta, inclusive ao voltar à home sem recarregar a aplicação.
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const supabase = getSupabase();
    void supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const favoriteQuery = useQuery({
    queryKey: ["storefront-favorite", userId, product.slug],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("user_favorites")
        .select("product_id")
        .eq("product_id", product.slug)
        .maybeSingle();
      if (error) throw error;
      return !!data;
    },
    staleTime: 15_000,
  });
  const favoriteMutation = useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error("Entre na sua conta para salvar produtos favoritos.");
      if (favoriteQuery.data) {
        const { error } = await getSupabase()
          .from("user_favorites")
          .delete()
          .eq("user_id", userId)
          .eq("product_id", product.slug);
        if (error) throw error;
        return false;
      }
      const { error } = await getSupabase()
        .from("user_favorites")
        .insert({ user_id: userId, product_id: product.slug });
      if (error) throw error;
      return true;
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ["storefront-favorite", userId] });
      await queryClient.invalidateQueries({ queryKey: ["storefront-favorites", userId] });
      toast.success(saved ? "Produto salvo nos favoritos." : "Produto removido dos favoritos.");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const favorite = favoriteQuery.data === true;
  const template = useStoreIdentity().template;

  const secondImage = product.images.length > 1 ? product.images[1] : undefined;
  const addToCart = () => {
    if (needsColor) {
      void navigate({ to: "/produto/$slug", params: productParams });
      return;
    }
    if (
      cart.add({
        slug: product.slug,
        name: product.name,
        image: product.images[0] ?? null,
        maxQty: product.stock,
      })
    ) {
      toast.success("Adicionado ao carrinho");
      trackAddToCart(
        {
          id: product.slug,
          name: product.name,
          price: product.customerPrice,
          quantity: 1,
          category: product.category,
          brand: product.brand,
        },
        product.currency ?? "BRL",
      );
    } else toast.error("Quantidade máxima em estoque já está no carrinho.");
  };

  if (template === "minimalista")
    return (
      <article className="group relative flex h-full flex-col">
        <Link
          to="/produto/$slug"
          params={productParams}
          className="flex flex-1 flex-col outline-none"
        >
          <div className="relative overflow-hidden bg-secondary">
            <ProductImage
              src={product.images[0]}
              alt={product.name}
              className="aspect-[4/5] w-full object-contain p-6 mix-blend-multiply transition-opacity duration-500"
            />
            {secondImage && (
              <ProductImage
                src={secondImage}
                alt={product.name + " — segunda imagem"}
                className="pointer-events-none absolute inset-0 aspect-[4/5] w-full bg-secondary object-contain p-6 opacity-0 mix-blend-multiply transition-opacity duration-500 group-hover:opacity-100"
              />
            )}
            <DiscountBadge p={product} />
            {unavailable && (
              <span className="absolute left-3 top-3 text-[11px] uppercase tracking-[0.16em] text-graphite/70">
                Esgotado
              </span>
            )}
          </div>
          <p className="mt-4 text-sm font-normal text-graphite">{product.name}</p>
          <p className="mt-1 text-sm text-graphite/60">
            <PriceWithPromo p={product} />
          </p>
        </Link>
        <button
          type="button"
          disabled={!canSell(product)}
          onClick={addToCart}
          className="mt-3 w-fit border-b border-graphite pb-0.5 text-[11px] uppercase tracking-[0.18em] text-graphite opacity-100 transition-opacity disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
        >
          {unavailable ? "Esgotado" : needsColor ? "Escolher cor" : "Adicionar à sacola"}
        </button>
      </article>
    );

  if (template === "moderno")
    return (
      <article className="group relative flex h-full flex-col overflow-hidden rounded-3xl bg-card p-3 shadow-[0_10px_30px_-15px_rgba(0,0,0,0.25)] transition-transform duration-300 hover:-translate-y-1">
        <Link
          to="/produto/$slug"
          params={productParams}
          className="flex flex-1 flex-col outline-none"
        >
          <div className="relative overflow-hidden rounded-2xl bg-secondary">
            <ProductImage
              src={product.images[0]}
              alt={product.name}
              className="aspect-square w-full object-contain p-5 mix-blend-multiply transition-transform duration-500 group-hover:scale-105"
            />
            <DiscountBadge p={product} />
            {unavailable && (
              <span className="absolute left-3 top-3 rounded-full bg-graphite px-3 py-1 text-[10px] font-bold uppercase text-graphite-foreground">
                Esgotado
              </span>
            )}
          </div>
          <div className="flex flex-1 flex-col px-1 pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">
              {product.category}
            </p>
            <p className="mt-1 line-clamp-2 font-semibold leading-snug text-graphite">
              {product.name}
            </p>
            <p className="mt-auto pt-3 text-xl font-bold text-graphite">
              <PriceWithPromo p={product} />
            </p>
          </div>
        </Link>
        <button
          type="button"
          disabled={!canSell(product)}
          onClick={addToCart}
          className="mt-3 h-11 w-full rounded-full bg-brand text-sm font-semibold text-white transition hover:bg-brand-strong disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
        >
          {unavailable ? "Esgotado" : needsColor ? "Escolher cor" : "Adicionar ao carrinho"}
        </button>
      </article>
    );

  return (
    <article className="sc-card group relative flex h-full flex-col overflow-hidden rounded-xl border border-border/70 bg-card p-2 shadow-sm sm:min-h-[420px] sm:p-3 transition-all duration-300 hover:-translate-y-1 hover:border-brand/40 hover:shadow-lg focus-within:border-brand/50">
      <Link
        to="/produto/$slug"
        params={productParams}
        className="flex flex-1 flex-col outline-none"
      >
        <div className="sc-card-media relative isolate overflow-hidden rounded-lg bg-white">
          <ProductImage
            src={product.images[0]}
            alt={product.name}
            className="aspect-square w-full object-contain p-2 transition-all sm:p-3 duration-500 group-hover:scale-[1.035] group-hover:brightness-[0.96]"
          />
          {secondImage && (
            <ProductImage
              src={secondImage}
              alt={product.name + " — segunda imagem"}
              className="pointer-events-none absolute inset-0 aspect-square w-full bg-white p-2 opacity-0 sm:p-3 transition-opacity duration-300 group-hover:opacity-100"
            />
          )}
          {!unavailable && <DiscountBadge p={product} />}
          {unavailable && (
            <span
              className={`absolute right-2 z-10 rounded-md bg-foreground/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-background shadow-sm top-2`}
            >
              Esgotado
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col px-0.5 pt-2.5 sm:px-1 sm:pt-4">
          <p className="mb-1 truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:text-[10px]">
            {product.category}
          </p>
          <p className="line-clamp-2 min-h-[2.5rem] font-display text-sm font-medium leading-snug text-foreground sm:min-h-[2.75rem] sm:text-[15px] transition-colors group-hover:text-brand">
            {product.name}
          </p>
          {needsColor && (
            <div
              className="mt-1.5 flex items-center gap-1.5"
              aria-label={`${product.colors.length} ${product.colors.length === 1 ? "cor" : "cores"}: ${product.colors.map((c) => c.name).join(", ")}`}
            >
              {product.colors.slice(0, 5).map((color) => (
                <span
                  key={color.name}
                  title={color.name}
                  className={`size-3.5 rounded-full border border-black/15 ${color.available ? "" : "opacity-35"}`}
                  style={{ backgroundColor: color.hex }}
                />
              ))}
              {product.colors.length > 5 && (
                <span className="text-[11px] text-muted-foreground">
                  +{product.colors.length - 5}
                </span>
              )}
            </div>
          )}
          <div className="mt-auto flex flex-col pt-2 sm:min-h-[5.25rem] sm:pt-3">
            <p className="font-display text-lg font-bold tracking-tight sm:text-xl">
              <PriceWithPromo p={product} />
            </p>
            <p
              className={`mt-1 text-[11px] sm:mt-2 ${unavailable ? "text-destructive" : "text-muted-foreground"}`}
            >
              {availabilityLabel(product)}
            </p>
          </div>
        </div>
      </Link>
      <button
        type="button"
        onClick={() => {
          if (!userId) {
            toast.info("Entre na sua conta para salvar seus favoritos.");
            window.location.assign("/entrar");
            return;
          }
          favoriteMutation.mutate();
        }}
        disabled={favoriteMutation.isPending}
        aria-label={favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
        title={favorite ? "Remover dos favoritos" : "Salvar nos favoritos"}
        className="absolute left-3.5 top-3.5 z-20 grid size-8 place-items-center sm:left-5 sm:top-5 sm:size-9 rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-sm transition hover:scale-105 hover:text-brand disabled:opacity-50"
      >
        <Heart className={favorite ? "size-4 fill-brand text-brand" : "size-4"} />
      </button>
      <button
        type="button"
        disabled={!canSell(product)}
        onClick={addToCart}
        className="mt-2.5 h-10 w-full shrink-0 rounded-lg bg-graphite text-sm font-semibold text-graphite-foreground shadow-sm transition-colors duration-200 hover:bg-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground sm:mt-3 sm:h-11"
      >
        {unavailable ? "Esgotado" : needsColor ? "Escolher cor" : "Adicionar ao carrinho"}
      </button>
    </article>
  );
}
