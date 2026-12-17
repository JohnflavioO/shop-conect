import { coverMap } from "@/lib/categoryCover";
import { useQuery } from "@tanstack/react-query";
import { isSupabaseConfigured } from "@/lib/supabase";
import { CATEGORIES_KEY, listCategories } from "@/services/productCategories";

/** Nomes das categorias na ordem do cadastro. Vazio se o cadastro não existe ou falhar. */
export function useCategoryOrder(): string[] {
  const q = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: listCategories,
    enabled: isSupabaseConfigured(),
    retry: false,
    staleTime: 5 * 60_000,
  });
  return q.data?.map((c) => c.name) ?? [];
}

/** Capas escolhidas pelo lojista, por nome da categoria (minúsculo). */
export function useCategoryCovers(): Map<string, string> {
  const q = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: listCategories,
    enabled: isSupabaseConfigured(),
    retry: false,
    staleTime: 5 * 60_000,
  });
  return coverMap(q.data ?? []);
}
