import { useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { ProductCard } from "@/components/shop/ProductCard";
import { ShelfMoreButton } from "@/components/shop/ShelfMoreButton";
import type { CatalogProduct } from "@/services/catalog";

/** Avança (ou volta) um card; no fim volta ao começo. */
function step(el: HTMLDivElement | null, dir: 1 | -1) {
  const card = el?.firstElementChild as HTMLElement | null;
  if (!el || !card) return;
  const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
  const atStart = el.scrollLeft <= 4;
  if (dir === 1 && atEnd) el.scrollTo({ left: 0, behavior: "smooth" });
  else if (dir === -1 && atStart) el.scrollTo({ left: el.scrollWidth, behavior: "smooth" });
  else el.scrollBy({ left: dir * (card.offsetWidth + 16), behavior: "smooth" });
}

/**
 * Vitrine de promoções da página inicial (todos os templates): uma linha de até 8 produtos
 * que passa sozinha. Para ao passar o mouse ou focar, e fica parada com "reduzir movimento".
 */
export function PromoCarousel({
  title,
  items,
  headingId,
}: {
  title: string;
  items: CatalogProduct[];
  headingId: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const paused = useRef(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      if (!paused.current && !document.hidden) step(track.current, 1);
    }, 4000);
    return () => window.clearInterval(timer);
  }, []);

  if (items.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="bg-brand-soft">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:py-12">
        <div className="flex items-end justify-between gap-4">
          <h2
            id={headingId}
            className="border-b-2 border-brand pb-1.5 text-xl font-semibold tracking-tight text-graphite sm:text-2xl"
          >
            {title}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Produtos anteriores"
              onClick={() => step(track.current, -1)}
              className="hidden size-9 place-items-center rounded-full border border-graphite/15 bg-white text-graphite transition hover:border-brand hover:text-brand sm:grid"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              aria-label="Próximos produtos"
              onClick={() => step(track.current, 1)}
              className="hidden size-9 place-items-center rounded-full border border-graphite/15 bg-white text-graphite transition hover:border-brand hover:text-brand sm:grid"
            >
              <ChevronRight className="size-4" />
            </button>
            <Link
              to="/catalogo"
              search={{ promocao: true }}
              className="ml-2 inline-flex items-center gap-1.5 text-sm font-semibold text-graphite hover:text-brand"
            >
              Ver todos <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
        <div
          ref={track}
          onMouseEnter={() => (paused.current = true)}
          onMouseLeave={() => (paused.current = false)}
          onFocus={() => (paused.current = true)}
          onBlur={() => (paused.current = false)}
          onTouchStart={() => (paused.current = true)}
          className="-mx-4 mt-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:mt-7 sm:px-0"
        >
          {items.slice(0, 8).map((product) => (
            <div
              key={product.slug}
              className="w-[46%] shrink-0 snap-start sm:w-[calc((100%-2rem)/3)] lg:w-[calc((100%-3rem)/4)]"
            >
              <ProductCard product={product} />
            </div>
          ))}
        </div>
        <ShelfMoreButton title={title} promo />
      </div>
    </section>
  );
}
