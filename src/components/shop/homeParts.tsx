import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { splitInternalUrl } from "@/lib/bannerLink";

export type HeroSlide = {
  id: string;
  eyebrow: string;
  title: string;
  description: string | null;
  image_url: string;
  mobile_image_url: string | null;
  button_label: string;
  button_url: string;
  open_in_new_tab: boolean;
  sort_order: number;
  is_mini_banner: boolean;
  is_active: boolean;
  /** Título e botão por cima da arte. Ausente antes da migração 20261213120000. */
  show_text?: boolean;
};

/** Link do banner: página da loja (com filtro de categoria) ou endereço externo. */
export function BannerLink({
  slide,
  className,
  children,
  "aria-label": ariaLabel,
}: {
  slide: HeroSlide;
  className: string;
  children: ReactNode;
  "aria-label"?: string;
}) {
  const newTab = slide.open_in_new_tab ? { target: "_blank", rel: "noreferrer" } : {};
  const internal = splitInternalUrl(slide.button_url);
  if (!internal)
    return (
      <a
        href={slide.button_url}
        className={className}
        aria-label={ariaLabel}
        data-banner={slide.id}
        {...newTab}
      >
        {children}
      </a>
    );
  return (
    <Link
      to={internal.to as "/catalogo"}
      search={internal.search}
      className={className}
      aria-label={ariaLabel}
      data-banner={slide.id}
      {...newTab}
    >
      {children}
    </Link>
  );
}
