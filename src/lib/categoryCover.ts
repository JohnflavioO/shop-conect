/** Capa do círculo da categoria: a escolhida pelo lojista; sem escolha, a do primeiro produto. */
export function categoryCover(
  category: string,
  chosen: Map<string, string>,
  products: { category: string; images: string[] }[],
): string | undefined {
  const picked = chosen.get(category.trim().toLowerCase());
  if (picked) return picked;
  return products.find((p) => p.category === category && p.images[0])?.images[0];
}

export const coverMap = (list: { name: string; cover_image_url?: string | null }[]) =>
  new Map(
    list
      .filter((c) => c.cover_image_url)
      .map((c) => [c.name.trim().toLowerCase(), c.cover_image_url!] as const),
  );
