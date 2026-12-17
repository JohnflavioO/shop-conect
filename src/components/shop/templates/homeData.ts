import type { HeroSlide } from "@/components/shop/homeParts";
import type { CatalogProduct } from "@/services/catalog";
import type { StoreIdentity } from "@/services/storeIdentity";

/** Tudo que a página inicial já calculou; cada template só decide como mostrar. */
export type HomeData = {
  store: StoreIdentity;
  slides: HeroSlide[];
  activeSlide: HeroSlide | undefined;
  slideIndex: number;
  setSlideIndex: (i: number) => void;
  miniBanner: HeroSlide | undefined;
  categories: string[];
  coverOf: (category: string) => string | undefined;
  /** Foto escolhida pelo lojista em Categorias (vence a escolha automática). */
  chosenCoverOf: (category: string) => string | undefined;
  /** Todas as fotos dos produtos da categoria, para o círculo escolher uma de fundo branco. */
  photosOf: (category: string) => string[];
  /** `promo`: vitrine de promoções, mostrada em carrossel (PromoCarousel). */
  shelves: { title: string; category: string | null; promo?: boolean; items: CatalogProduct[] }[];
  loading: boolean;
};
