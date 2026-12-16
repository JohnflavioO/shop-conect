import { Link } from "@tanstack/react-router";
import { BannerLink } from "@/components/shop/homeParts";
import { ProductCard } from "@/components/shop/ProductCard";
import { PromoCarousel } from "@/components/shop/PromoCarousel";
import type { HomeData } from "./homeData";

/** Template Minimalista: banner editorial com margens, categorias em texto, fotos grandes. */
export function HomeMinimal(d: HomeData) {
  const { store, slides, activeSlide, slideIndex, setSlideIndex, categories, coverOf } = d;
  const caps = "text-[12px] uppercase tracking-[0.2em]";

  return (
    <>
      <section aria-label="Destaques" className="mx-auto max-w-6xl px-4 pt-6 sm:px-8 sm:pt-10">
        {activeSlide ? (
          <>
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
              <div className="mx-auto max-w-xl py-8 text-center">
                {activeSlide.eyebrow && (
                  <p className={`${caps} text-graphite/60`}>{activeSlide.eyebrow}</p>
                )}
                <h2 className="mt-3 text-3xl font-light leading-tight text-graphite sm:text-4xl">
                  {activeSlide.title}
                </h2>
                <BannerLink
                  slide={activeSlide}
                  className={`${caps} mt-5 inline-block border-b border-graphite pb-1 text-graphite`}
                >
                  {activeSlide.button_label || "Ver coleção"}
                </BannerLink>
              </div>
            )}
            {slides.length > 1 && (
              <div className="mt-4 flex justify-center gap-2">
                {slides.map((slide, index) => (
                  <button
                    key={slide.id}
                    type="button"
                    aria-label={`Mostrar banner ${index + 1}`}
                    onClick={() => setSlideIndex(index)}
                    className={`h-px w-10 transition-colors ${index === slideIndex ? "bg-graphite" : "bg-graphite/20"}`}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="grid items-center gap-8 sm:grid-cols-2 sm:gap-14">
            <div className="flex aspect-[4/5] items-center justify-center bg-secondary">
              {categories[0] && coverOf(categories[0]) ? (
                <img
                  src={coverOf(categories[0])}
                  alt=""
                  className="max-h-full object-contain p-10"
                />
              ) : (
                <span className="text-[8rem] font-light leading-none text-graphite/15">
                  {store.name.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div>
              <p className={`${caps} text-graphite/60`}>{store.name}</p>
              <h2 className="mt-4 text-4xl font-light leading-tight text-graphite sm:text-5xl">
                Feito para o seu dia a dia.
              </h2>
              <Link
                to="/catalogo"
                className={`${caps} mt-8 inline-block border-b border-graphite pb-1 text-graphite`}
              >
                Ver coleção
              </Link>
            </div>
          </div>
        )}
      </section>

      {categories.length > 0 && (
        <nav
          aria-label="Categorias"
          className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-8 gap-y-3 px-4 pt-12 sm:px-8"
        >
          {categories.slice(0, 10).map((category) => (
            <Link
              key={category}
              to="/catalogo"
              search={{ categoria: category }}
              className={`${caps} text-graphite/70 transition hover:text-graphite`}
            >
              {category}
            </Link>
          ))}
        </nav>
      )}

      {d.loading ? (
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-14 sm:grid-cols-3 sm:px-8">
          {[0, 1, 2].map((i) => (
            <div key={i} className="aspect-[4/5] animate-pulse bg-secondary" />
          ))}
        </div>
      ) : d.shelves.length === 0 ? (
        <p className="mx-auto max-w-6xl px-4 py-20 text-center text-muted-foreground">
          Estamos preparando a vitrine. Volte em breve.
        </p>
      ) : (
        d.shelves.map((s, index) =>
          s.promo ? (
            <PromoCarousel
              key="promo"
              title={s.title}
              items={s.items}
              headingId={`n-shelf-${index}`}
            />
          ) : (
            <section
              key={s.title}
              aria-labelledby={`n-shelf-${index}`}
              className="mx-auto max-w-6xl px-4 py-14 sm:px-8 sm:py-20"
            >
              <h2 id={`n-shelf-${index}`} className={`${caps} text-center text-graphite`}>
                {s.title}
              </h2>
              <div className="mt-10 grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 sm:gap-x-8">
                {s.items.slice(0, s.items.length >= 6 ? 6 : 3).map((product) => (
                  <ProductCard key={product.slug} product={product} />
                ))}
              </div>
              <div className="mt-10 text-center">
                <Link
                  to="/catalogo"
                  {...(s.category ? { search: { categoria: s.category } } : {})}
                  className={`${caps} inline-block border-b border-graphite pb-1 text-graphite`}
                >
                  Ver todos
                </Link>
              </div>
            </section>
          ),
        )
      )}

      {d.miniBanner && (
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-8">
          <a
            href={d.miniBanner.button_url}
            target={d.miniBanner.open_in_new_tab ? "_blank" : undefined}
            rel={d.miniBanner.open_in_new_tab ? "noreferrer" : undefined}
            className="block"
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
