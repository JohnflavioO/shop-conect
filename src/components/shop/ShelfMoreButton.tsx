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
        className="group inline-flex h-12 w-full items-center justify-center gap-3 rounded-full bg-graphite px-1.5 sm:pl-6 text-sm font-semibold tracking-wide text-graphite-foreground shadow-[0_8px_20px_-8px_rgba(0,0,0,0.45)] transition hover:bg-brand active:scale-[0.98] sm:w-auto sm:min-w-[240px]"
      >
        {/* Espaço do mesmo tamanho da seta, para o texto ficar no centro no celular. */}
        <span aria-hidden className="size-9 sm:hidden" />
        <span className="flex-1 text-center sm:flex-none">Ver todos</span>
        <span className="grid size-9 place-items-center rounded-full bg-white/15 transition-transform group-hover:translate-x-0.5">
          <ArrowRight className="size-4" />
        </span>
      </Link>
    </div>
  );
}
