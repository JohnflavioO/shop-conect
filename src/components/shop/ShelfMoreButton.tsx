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
        className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-graphite/20 bg-white px-6 py-3 text-sm font-semibold text-graphite shadow-sm transition hover:border-brand hover:bg-brand hover:text-white sm:w-auto"
      >
        Ver todos <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}
