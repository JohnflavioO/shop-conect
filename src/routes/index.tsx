import { createFileRoute, Link } from "@tanstack/react-router";
import type { Plan } from "@/lib/plans";
import { onPlatformHost } from "@/lib/platformHost";
import {
  fetchLandingPlans,
  LANDING_PLANS_KEY,
  PlatformLanding,
} from "@/components/platform/PlatformLanding";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight, Package } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchHomeBanners } from "@/lib/homeBanners";
import { SiteShell } from "@/components/shop/SiteShell";
import { ProductCard } from "@/components/shop/ProductCard";
import { HomeModern } from "@/components/shop/templates/HomeModern";
import { HomeMinimal } from "@/components/shop/templates/HomeMinimal";
import { catalogService } from "@/services";
import { categoriesOf } from "@/services/catalog";
import { useCategoryCovers, useCategoryOrder } from "@/lib/useCategoryOrder";
import { categoryCover } from "@/lib/categoryCover";
import { PromoCarousel } from "@/components/shop/PromoCarousel";
import type { HomeData } from "@/components/shop/templates/homeData";
import { homeShelfOrderService, orderShelves, PROMO_SHELF } from "@/services/homeShelfOrder";
import {
  DEFAULT_PROMOTION_MENU_LABEL,
  promotionMenuLabelService,
} from "@/services/promotionMenuLabel";
import { BannerLink, type HeroSlide } from "@/components/shop/homeParts";
import { CATEGORY_CIRCLE, CategoryCover } from "@/components/shop/CategoryCover";
import { ShelfMoreButton } from "@/components/shop/ShelfMoreButton";
import { storeNameFrom, useStoreIdentity } from "@/services/storeIdentity";

const PLATFORM_META = [
  { title: "Shopconect | Loja própria para vender além do Instagram e do WhatsApp" },
  {
    name: "description",
    content:
      "Crie sua loja online com catálogo, cupons, retirada na loja e painel de pedidos. 14 dias grátis, sem cartão.",
  },
  { property: "og:title", content: "Shopconect | Sua loja própria, pronta para vender" },
  {
    property: "og:description",
    content: "Catálogo, cupons, retirada na loja e painel de pedidos. 14 dias grátis, sem cartão.",
  },
  { property: "og:type", content: "website" },
  {
    property: "og:image",
    content: "https://www.shopconect.com.br/shopconect/capturas/bewe-computador.png",
  },
  { name: "twitter:card", content: "summary_large_image" },
];

export const Route = createFileRoute("/")({
  // No domínio da plataforma, a página inicial é a landing da Shopconect.
  // Planos já no HTML do servidor: a tabela não chega atrasada deslocando a página.
  loader: async ({ context }) => {
    const platform = onPlatformHost();
    // Os planos vão junto com os dados da rota: o navegador começa com o mesmo HTML do servidor.
    const plans = platform
      ? await context.queryClient
          .ensureQueryData({ queryKey: LANDING_PLANS_KEY, queryFn: fetchLandingPlans })
          .catch(() => undefined)
      : undefined;
    return { platform, plans };
  },
  head: (ctx) => {
    if ((ctx.loaderData as { platform?: boolean } | undefined)?.platform)
      return { meta: PLATFORM_META };
    const name = storeNameFrom(ctx.matches);
    if (name && name !== "Bewê Acessórios")
      return {
        meta: [
          { title: name },
          { name: "description", content: `${name}: compra segura e entrega para todo o Brasil.` },
          { property: "og:title", content: name },
          { property: "og:type", content: "website" },
          { name: "twitter:card", content: "summary" },
        ],
      };
    return {
      meta: [
        { title: "Bewê Acessórios | Acessórios para compor o seu estilo" },
        {
          name: "description",
          content: "Acessórios Bewê com compra segura e entrega para todo o Brasil.",
        },
        { property: "og:title", content: "Bewê Acessórios" },
        {
          property: "og:description",
          content: "Acessórios para compor o seu estilo, com entrega para todo o Brasil.",
        },
        { property: "og:type", content: "website" },
        { property: "og:image", content: "/bewe-compartilhar.jpg" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
    };
  },
  component: HomePage,
});

function HomePage() {
  const data = Route.useLoaderData() as { platform?: boolean; plans?: Plan[] } | undefined;
  return data?.platform ? <PlatformLanding initialPlans={data.plans} /> : <Index />;
}

function Index() {
  const [slideIndex, setSlideIndex] = useState(0);
  const store = useStoreIdentity();
  const heroSlides = useQuery({
    queryKey: ["homepage-hero-slides"],
    queryFn: async () => (await fetchHomeBanners()) as unknown as HeroSlide[],
    retry: false,
  });
  const allHomepageBanners = heroSlides.data ?? [];
  const slides = allHomepageBanners.filter((slide) => !slide.is_mini_banner);
  const miniBanner = allHomepageBanners.find(
    (slide) => slide.is_mini_banner && slide.is_active !== false,
  );
  const activeSlide = slides.length ? slides[Math.min(slideIndex, slides.length - 1)] : undefined;
  useEffect(() => {
    setSlideIndex(0);
  }, [slides.length]);
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = window.setInterval(
      () => setSlideIndex((index) => (index + 1) % slides.length),
      6000,
    );
    return () => window.clearInterval(timer);
  }, [slides.length]);
  const catalog = useQuery({ queryKey: ["catalog"], queryFn: catalogService.list });
  const products = catalog.data?.products ?? [];
  const categories = categoriesOf(products, useCategoryOrder());
  const chosenCovers = useCategoryCovers();
  const promoLabel = useQuery({
    queryKey: ["promotion-menu-label"],
    queryFn: promotionMenuLabelService.get,
    retry: false,
  }).data;
  const shelfOrder = useQuery({
    queryKey: ["home-shelf-order"],
    queryFn: homeShelfOrderService.get,
    retry: false,
  }).data;
  /**
   * Vitrines: as promoções (carrossel de até 8) e uma por categoria (como nas óticas), na ordem
   * escolhida em Aparência; sem ordem salva, promoções primeiro. Sem categorias, os destaques.
   */
  const promoItems = products.filter((p) => p.originalPrice != null).slice(0, 8);
  const shelves: HomeData["shelves"] = (
    categories.length > 0
      ? orderShelves([PROMO_SHELF, ...categories], shelfOrder ?? []).map((key) =>
          key === PROMO_SHELF
            ? {
                title: promoLabel ?? DEFAULT_PROMOTION_MENU_LABEL,
                category: null,
                promo: true,
                items: promoItems,
              }
            : {
                title: key,
                category: key,
                items: products.filter((p) => p.category === key).slice(0, 6),
              },
        )
      : [{ title: "Produtos em destaque", category: null, items: products.slice(0, 8) }]
  )
    .filter((shelf) => shelf.items.length > 0)
    .slice(0, 7);
  const coverOf = (category: string) => categoryCover(category, chosenCovers, products);
  const chosenCoverOf = (category: string) => chosenCovers.get(category.trim().toLowerCase());
  const photosOf = (category: string) => [
    ...new Set(products.filter((p) => p.category === category).flatMap((p) => p.images)),
  ];

  if (store.template !== "classico") {
    const data = {
      store,
      slides,
      activeSlide,
      slideIndex,
      setSlideIndex,
      miniBanner,
      categories,
      coverOf,
      chosenCoverOf,
      photosOf,
      shelves,
      loading: catalog.isPending,
    };
    return (
      <SiteShell>
        {store.template === "moderno" ? <HomeModern {...data} /> : <HomeMinimal {...data} />}
      </SiteShell>
    );
  }

  return (
    <SiteShell>
      <section aria-label="Destaques" className="bg-white">
        <div className="relative isolate overflow-hidden bg-sand">
          {activeSlide ? (
            <>
              {/* A arte inteira leva ao destino do banner. */}
              <BannerLink slide={activeSlide} className="block" aria-label={activeSlide.title}>
                <picture>
                  {activeSlide.mobile_image_url && (
                    <source media="(max-width: 639px)" srcSet={activeSlide.mobile_image_url} />
                  )}
                  <img
                    src={activeSlide.image_url}
                    alt={activeSlide.title}
                    fetchPriority="high"
                    // Exibe na proporção exata do envio (ver lib/bannerSizes): sem cortes nem faixas.
                    // Sem arte de celular, o celular mostra a arte do computador inteira.
                    className={`block w-full object-cover sm:aspect-[4/1] ${activeSlide.mobile_image_url ? "aspect-[4/5]" : "aspect-[4/1]"}`}
                  />
                </picture>
              </BannerLink>
              {activeSlide.show_text && (
                // Texto opcional no canto inferior esquerdo, longe do centro da arte.
                // No celular só aparece sobre a arte vertical (a horizontal fica pequena demais).
                <div className={activeSlide.mobile_image_url ? "contents" : "hidden sm:contents"}>
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-black/60 via-black/5 to-transparent" />
                  <div className="pointer-events-none absolute bottom-0 left-0 max-w-[88%] p-5 sm:max-w-[40%] sm:p-6 lg:p-8">
                    {activeSlide.eyebrow && (
                      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/80 sm:text-[11px]">
                        {activeSlide.eyebrow}
                      </p>
                    )}
                    <h2 className="mt-1 text-lg font-semibold leading-tight tracking-tight text-white lg:text-2xl">
                      {activeSlide.title}
                    </h2>
                    {activeSlide.description && (
                      <p className="mt-1.5 max-w-md text-xs leading-5 text-white/85 sm:hidden lg:block lg:text-sm">
                        {activeSlide.description}
                      </p>
                    )}
                    <BannerLink
                      slide={activeSlide}
                      className="pointer-events-auto mt-3 inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-brand-strong sm:text-sm"
                    >
                      {activeSlide.button_label}
                      <ArrowRight className="size-4" />
                    </BannerLink>
                  </div>
                </div>
              )}
              {slides.length > 1 && (
                <div className="absolute right-3 top-3 flex items-center gap-1.5 sm:right-4 sm:top-4">
                  <button
                    type="button"
                    aria-label="Banner anterior"
                    onClick={() => setSlideIndex((i) => (i - 1 + slides.length) % slides.length)}
                    className="grid size-8 place-items-center rounded-full border border-white/30 bg-black/30 text-white backdrop-blur transition hover:bg-black/60"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Próximo banner"
                    onClick={() => setSlideIndex((i) => (i + 1) % slides.length)}
                    className="grid size-8 place-items-center rounded-full border border-white/30 bg-black/30 text-white backdrop-blur transition hover:bg-black/60"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              )}
              {slides.length > 1 && (
                <div className="absolute bottom-3 right-4 flex gap-1.5">
                  {slides.map((slide, index) => (
                    <button
                      key={slide.id}
                      type="button"
                      aria-label={`Mostrar banner ${index + 1}`}
                      onClick={() => setSlideIndex(index)}
                      className={`h-1.5 rounded-full transition-all ${index === slideIndex ? "w-6 bg-brand" : "w-2 bg-white/70"}`}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            // Sem banner cadastrado: arte da marca, de ponta a ponta e na mesma proporção do banner.
            <div className="relative flex min-h-[220px] w-full flex-col justify-center overflow-hidden sm:aspect-[4/1]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-[-6%] top-1/2 hidden aspect-square h-[118%] -translate-y-1/2 place-items-center rounded-full bg-background/60 ring-1 ring-graphite/10 sm:grid"
              >
                {store.isBewe ? (
                  <img src="/bewe-logo-oficial.png" alt="" className="w-[42%]" />
                ) : (
                  <span className="text-[7rem] font-bold leading-none text-graphite/15">
                    {store.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="relative mx-auto w-full max-w-7xl px-5 py-6 sm:px-10 lg:px-12">
                <p className="relative text-xs font-bold uppercase tracking-[0.18em] text-brand-strong">
                  {store.isBewe ? "Bewê · Nova coleção" : store.name}
                </p>
                <h2 className="relative mt-2 max-w-xl text-2xl font-semibold leading-tight text-graphite lg:text-3xl">
                  {store.isBewe
                    ? "Óculos e acessórios para o seu estilo."
                    : "Boas-vindas à nossa loja."}
                </h2>
                <p className="relative mt-2 hidden max-w-lg text-sm leading-6 text-graphite/75 lg:block">
                  {store.isBewe
                    ? "Armações, óculos de sol e acessórios escolhidos com carinho, com entrega para todo o Brasil."
                    : "Confira os nossos produtos, com compra segura e entrega para todo o Brasil."}
                </p>
                <Link
                  to="/catalogo"
                  className="relative mt-4 inline-flex w-fit items-center gap-2 rounded-md bg-graphite px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-strong"
                >
                  Explorar produtos <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {categories.length > 0 && (
        <section aria-labelledby="home-categories" className="bg-white">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:py-12">
            <h2 id="home-categories" className="sr-only">
              Categorias
            </h2>
            <nav className="-mx-4 flex gap-5 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:justify-center sm:gap-8 sm:px-0">
              {categories.slice(0, 8).map((category) => (
                <Link
                  key={category}
                  to="/catalogo"
                  search={{ categoria: category }}
                  className="group flex w-24 shrink-0 flex-col items-center gap-3 text-center sm:w-32"
                >
                  <span
                    className={`grid size-24 place-items-center overflow-hidden rounded-full transition group-hover:ring-2 group-hover:ring-brand sm:size-32 ${CATEGORY_CIRCLE}`}
                  >
                    <CategoryCover
                      chosen={chosenCoverOf(category)}
                      sources={photosOf(category)}
                      className="transition-transform duration-500 group-hover:scale-105"
                      fallback={
                        store.isBewe ? (
                          <img
                            src="/bewe-monograma-oficial.png"
                            alt=""
                            className="w-1/2 opacity-60"
                          />
                        ) : (
                          <Package className="size-1/3 text-graphite/30" />
                        )
                      }
                    />
                  </span>
                  <span className="text-sm font-medium text-graphite group-hover:text-brand">
                    {category}
                  </span>
                </Link>
              ))}
            </nav>
          </div>
        </section>
      )}

      {catalog.isPending ? (
        <section className="mx-auto max-w-7xl px-4 py-8">
          <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4 xl:gap-6">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="animate-pulse rounded-2xl bg-white p-3">
                <div className="aspect-square rounded-xl bg-slate-200" />
                <div className="mt-4 h-3 w-1/3 rounded bg-slate-200" />
                <div className="mt-2 h-4 w-3/4 rounded bg-slate-200" />
              </div>
            ))}
          </div>
        </section>
      ) : shelves.length > 0 ? (
        shelves.map((shelf, index) =>
          shelf.promo ? (
            <PromoCarousel
              key="promo"
              title={shelf.title}
              items={shelf.items}
              headingId={`shelf-${index}`}
            />
          ) : (
            <section
              key={shelf.title}
              aria-labelledby={`shelf-${index}`}
              className={index % 2 === 0 ? "bg-secondary" : "bg-white"}
            >
              <div className="mx-auto max-w-7xl px-4 py-8 sm:py-12">
                <div className="flex items-end justify-between gap-4">
                  <h2
                    id={`shelf-${index}`}
                    className="border-b-2 border-brand pb-1.5 text-xl font-medium tracking-tight text-graphite sm:text-2xl"
                  >
                    {shelf.title}
                  </h2>
                  <Link
                    to="/catalogo"
                    {...(shelf.category ? { search: { categoria: shelf.category } } : {})}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-graphite hover:text-brand"
                  >
                    Ver todos <ArrowRight className="size-4" />
                  </Link>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-7 sm:gap-5 lg:grid-cols-4 xl:gap-6">
                  {shelf.items.slice(0, 4).map((product) => (
                    <ProductCard key={product.slug} product={product} />
                  ))}
                </div>
                <ShelfMoreButton title={shelf.title} category={shelf.category} />
              </div>
            </section>
          ),
        )
      ) : (
        <section className="mx-auto max-w-7xl px-4 py-10">
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <Package className="mx-auto size-8 text-slate-400" />
            <p className="mt-3 font-semibold">Novidades em breve</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Estamos preparando a vitrine. Volte em breve para conhecer os modelos.
            </p>
          </div>
        </section>
      )}

      {miniBanner && (
        <section className="bg-white">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:py-12">
            <a
              href={miniBanner.button_url}
              target={miniBanner.open_in_new_tab ? "_blank" : undefined}
              rel={miniBanner.open_in_new_tab ? "noreferrer" : undefined}
              className="group relative isolate flex min-h-[200px] overflow-hidden rounded-2xl bg-graphite text-white sm:min-h-[260px]"
            >
              <img
                src={miniBanner.image_url}
                alt=""
                loading="lazy"
                className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-graphite/90 via-graphite/55 to-transparent" />
              <div className="relative z-10 flex max-w-xl flex-col items-start justify-center p-6 sm:p-10">
                {miniBanner.eyebrow && (
                  <span className="text-xs font-bold uppercase tracking-[0.18em] text-orange-200">
                    {miniBanner.eyebrow}
                  </span>
                )}
                <h3 className="mt-2 text-2xl font-semibold leading-tight sm:text-3xl">
                  {miniBanner.title}
                </h3>
                {miniBanner.description && (
                  <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-white/80">
                    {miniBanner.description}
                  </p>
                )}
                <span className="mt-5 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-graphite transition group-hover:bg-sand">
                  {miniBanner.button_label || "Saiba mais"} <ArrowRight className="size-4" />
                </span>
              </div>
            </a>
          </div>
        </section>
      )}
    </SiteShell>
  );
}
