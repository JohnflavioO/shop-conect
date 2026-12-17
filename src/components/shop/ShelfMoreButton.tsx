import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

/**
 * Botão no fim de cada vitrine da página inicial. No celular, o "Ver todos" do título fica
 * pequeno e lá em cima; quem rola até o último produto encontra aqui o caminho para o resto.
 */
export function ShelfMoreButton({
  title,
  category,
  promo,
}: {
  title: string;
  category?: string | null;
  promo?: boolean;
}) {
  const search = promo ? { promocao: true } : category ? { categoria: category } : undefined;
  return (
    <div className="mt-6 flex justify-center sm:mt-8">
      <Link
        to="/catalogo"
        {...(search ? { search } : {})}
        aria-label={`Ver todos os produtos de ${title}`}
        className="group inline-flex h-11 items-center gap-3 rounded-full bg-graphite py-1 pl-5 pr-1 text-sm font-semibold tracking-wide text-graphite-foreground shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)] transition hover:bg-brand active:scale-[0.98] sm:h-12 sm:pl-6 sm:pr-1.5"
      >
        Ver todos
        <span className="grid size-9 place-items-center rounded-full bg-white/15 transition-transform group-hover:translate-x-0.5">
          <ArrowRight className="size-4" />
        </span>
      </Link>
    </div>
  );
}
