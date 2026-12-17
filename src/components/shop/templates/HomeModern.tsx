import { Link } from "@tanstack/react-router";
import { ArrowRight, Package } from "lucide-react";
import { BannerLink } from "@/components/shop/homeParts";
import { ProductCard } from "@/components/shop/ProductCard";
import { PromoCarousel } from "@/components/shop/PromoCarousel";
import { CATEGORY_CIRCLE, CategoryCover } from "@/components/shop/CategoryCover";
import { ShelfMoreButton } from "@/components/shop/ShelfMoreButton";
import type { HomeData } from "./homeData";

/** Template Moderno: banner em caixa arredondada, categorias em pílulas, vitrines largas. */
export function HomeModern(d: HomeData) {
  const { store, slides, activeSlide, slideIndex, setSlideIndex, categories, coverOf } = d;
  const blocks = categories.filter((c) => coverOf(c)).slice(0, 2);
  const [first, ...rest] = d.shelves;

  const shelf = (s: HomeData["shelves"][number], index: number) =>
    s.promo ? (
      <PromoCarousel key="promo" title={s.title} items={s.items} headingId={`m-shelf-${index}`} />
    ) : (
      <section
        key={s.title}
        aria-labelledby={`m-shelf-${index}`}
        className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10"
      >
        <div className="flex items-center justify-between gap-4">
          <h2
            id={`m-shelf-${index}`}
            className="text-2xl font-bold tracking-tight text-graphite sm:text-3xl"
          >
            {s.title}
          </h2>
          <Link
            to="/catalogo"
            {...(s.category ? { search: { categoria: s.category } } : {})}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-graphite/15 px-4 py-2 text-sm font-semibold text-graphite transition hover:border-brand hover:text-brand"
          >
            Ver todos <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="-mx-4 mt-6 flex snap-x gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-6 sm:overflow-visible sm:px-0">
          {s.items.slice(0, 3).map((product) => (
            <div key={product.slug} className="w-[72%] shrink-0 snap-start sm:w-auto">
              <ProductCard product={product} />
            </div>
          ))}
        </div>
        <ShelfMoreButton title={s.title} category={s.category} />
      </section>
    );

  return (
    <>
      <section aria-label="Destaques" className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-8">
        {activeSlide ? (
          <div className="relative isolate overflow-hidden rounded-3xl bg-secondary">
            <BannerLink slide={activeSlide} className="block" aria-label={activeSlide.title}>
              <picture>
                {activeSlide.mobile_image_url && (
                  <source media="(max-width: 639px)" srcSet={activeSlide.mobile_image_url} />
                )}
                <img
                  src={activeSlide.image_url}
                  alt={activeSlide.title}
                  fetchPriority="high"
                  className={`block w-full object-cover sm:aspect-[4/1] ${activeSlide.mobile_image_url ? "aspect-[4/5]" : "aspect-[4/1]"}`}
                />
              </picture>
            </BannerLink>
            {activeSlide.show_text && (
              <div className="pointer-events-none absolute bottom-4 left-4 hidden max-w-sm rounded-2xl bg-background/95 p-5 shadow-lg sm:block">
                {activeSlide.eyebrow && (
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand">
                    {activeSlide.eyebrow}
                  </p>
                )}
                <h2 className="mt-1 text-xl font-bold leading-tight text-graphite">
                  {activeSlide.title}
                </h2>
                <BannerLink
                  slide={activeSlide}
                  className="pointer-events-auto mt-3 inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
                >
                  {activeSlide.button_label} <ArrowRight className="size-4" />
                </BannerLink>
              </div>
            )}
          </div>
        ) : (
          <div className="grid overflow-hidden rounded-3xl bg-secondary sm:grid-cols-2">
            <div className="flex flex-col justify-center p-8 sm:p-12">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">
                {store.name}
              </p>
              <h2 className="mt-3 text-3xl font-bold leading-tight text-graphite sm:text-4xl">
                Boas-vindas à nossa loja.
              </h2>
              <p className="mt-3 text-sm leading-6 text-graphite/70">
                Compra segura e entrega para todo o Brasil.
              </p>
              <Link
                to="/catalogo"
                className="mt-6 inline-flex w-fit items-center gap-2 rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white hover:bg-brand-strong"
              >
                Ver produtos <ArrowRight className="size-4" />
              </Link>
            </div>
            <div className="hidden min-h-[260px] items-center justify-center bg-background/50 sm:flex">
              {categories[0] && coverOf(categories[0]) ? (
                <img
                  src={coverOf(categories[0])}
                  alt=""
                  className="max-h-[300px] object-contain p-6"
                />
              ) : (
                <span className="text-[8rem] font-bold leading-none text-graphite/10">
                  {store.name.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
          </div>
        )}
        {slides.length > 1 && (
          <div className="mt-3 flex justify-center gap-1.5">
            {slides.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                aria-label={`Mostrar banner ${index + 1}`}
                onClick={() => setSlideIndex(index)}
                className={`h-2 rounded-full transition-all ${index === slideIndex ? "w-8 bg-brand" : "w-2 bg-graphite/20"}`}
              />
            ))}
          </div>
        )}
      </section>

      {categories.length > 0 && (
        <nav
          aria-label="Categorias"
          className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-4 pt-8 [scrollbar-width:none] sm:flex-wrap sm:justify-center sm:px-6"
        >
          {categories.slice(0, 10).map((category) => (
            <Link
              key={category}
              to="/catalogo"
              search={{ categoria: category }}
              className="flex shrink-0 items-center gap-2 rounded-full border border-graphite/15 bg-background py-1.5 pl-1.5 pr-4 text-sm font-medium text-graphite transition hover:border-brand hover:text-brand"
            >
              <span
                className={`grid size-8 place-items-center overflow-hidden rounded-full ${CATEGORY_CIRCLE}`}
              >
                <CategoryCover
                  chosen={d.chosenCoverOf(category)}
                  sources={d.photosOf(category)}
                  fallback={<Package className="size-4 text-graphite/40" />}
                />
              </span>
              {category}
            </Link>
          ))}
        </nav>
      )}

      {d.loading ? (
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-10 sm:grid-cols-3 sm:px-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="aspect-[3/4] animate-pulse rounded-3xl bg-secondary" />
          ))}
        </div>
      ) : d.shelves.length === 0 ? (
        <p className="mx-auto max-w-7xl px-4 py-16 text-center text-muted-foreground">
          Estamos preparando a vitrine. Volte em breve.
        </p>
      ) : (
        <>
          {first && shelf(first, 0)}
          {blocks.length === 2 && (
            <section className="mx-auto grid max-w-7xl gap-4 px-4 py-4 sm:grid-cols-2 sm:gap-6 sm:px-6">
              {blocks.map((category) => (
                <Link
                  key={category}
                  to="/catalogo"
                  search={{ categoria: category }}
                  className="group relative flex min-h-[220px] items-end overflow-hidden rounded-3xl bg-secondary p-6"
                >
                  <img
                    src={coverOf(category)}
                    alt=""
                    loading="lazy"
                    className="absolute inset-0 size-full object-contain p-6 transition-transform duration-500 group-hover:scale-105"
                  />
                  <span className="relative inline-flex items-center gap-2 rounded-full bg-background px-5 py-2.5 text-sm font-semibold text-graphite shadow">
                    {category} <ArrowRight className="size-4" />
                  </span>
                </Link>
              ))}
            </section>
          )}
          {rest.map((s, i) => shelf(s, i + 1))}
        </>
      )}

      {d.miniBanner && (
        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          <a
            href={d.miniBanner.button_url}
            target={d.miniBanner.open_in_new_tab ? "_blank" : undefined}
            rel={d.miniBanner.open_in_new_tab ? "noreferrer" : undefined}
            className="block overflow-hidden rounded-3xl"
          >
            <img
              src={d.miniBanner.image_url}
              alt={d.miniBanner.title}
              loading="lazy"
              className="w-full object-cover"
            />
          </a>
        </section>
      )}
    </>
  );
}
