import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { BEWE_STORE_ID, currentStoreId } from "@/lib/currentStore";

export type Template = "classico" | "moderno" | "minimalista";
const TEMPLATES: readonly string[] = ["classico", "moderno", "minimalista"];

/** Quem é a loja da vitrine: nome, se é a Bewê (marca e textos próprios), template e Clube. */
export type StoreIdentity = {
  id: string;
  name: string;
  isBewe: boolean;
  /** Template que a vitrine mostra (o padrão quando o plano não libera a escolha). */
  template: Template;
  /** A loja tem o Clube de pontos. */
  loyalty: boolean;
  /** Comparar produtos: a partir do Venda+ (o Essencial não tem). */
  comparison: boolean;
};

export const STORE_IDENTITY_KEY = ["store-identity"] as const;

const BEWE: StoreIdentity = {
  id: BEWE_STORE_ID,
  name: "Bewê Acessórios",
  isBewe: true,
  template: "classico",
  loyalty: false,
  comparison: false,
};

/** Recursos pelo plano ou liberação da Central. Qualquer erro = nenhum recurso. */
async function featuresOf(
  id: string,
): Promise<Pick<StoreIdentity, "template" | "loyalty" | "comparison">> {
  const fallback = {
    template: "classico" as const,
    loyalty: false,
    comparison: false,
  };
  try {
    const { data, error } = await getSupabase()
      .rpc("store_features", { p_store: id })
      .maybeSingle();
    const f = data as {
      templates?: boolean;
      template?: string;
      loyalty?: boolean;
      comparison?: boolean;
    } | null;
    if (error || !f) return fallback;
    return {
      template: (TEMPLATES.includes(f.template ?? "") ? f.template : "classico") as Template,
      loyalty: f.loyalty === true,
      // Plano (Venda+) ou liberação explícita na Central.
      comparison: f.comparison === true,
    };
  } catch {
    return fallback;
  }
}

/** Lê a loja do endereço aberto. Qualquer falha cai num nome genérico (nunca na Bewê). */
export async function fetchStoreIdentity(): Promise<StoreIdentity> {
  if (!isSupabaseConfigured())
    return {
      id: "",
      name: "Loja",
      isBewe: false,
      template: "classico",
      loyalty: false,
      comparison: false,
    };
  const id = await currentStoreId();
  const features = await featuresOf(id);
  if (id === BEWE_STORE_ID) return { ...BEWE, ...features };
  try {
    const { data } = await getSupabase().from("stores").select("name").eq("id", id).maybeSingle();
    const name = (data as { name?: unknown } | null)?.name;
    return {
      id,
      name: typeof name === "string" && name.trim() ? name.trim() : "Loja",
      isBewe: false,
      ...features,
    };
  } catch {
    return { id, name: "Loja", isBewe: false, ...features };
  }
}

/** Identidade da loja já carregada pela raiz (sem piscar o nome da Bewê). */
/** Prévia de template fora de uma loja (landing): força o template sem tocar no banco. */
export const TemplatePreview = createContext<Template | null>(null);

export function useStoreIdentity(): StoreIdentity {
  const preview = useContext(TemplatePreview);
  const { data } = useQuery({
    queryKey: STORE_IDENTITY_KEY,
    queryFn: fetchStoreIdentity,
    staleTime: 5 * 60_000,
  });
  const identity = data ?? {
    id: "",
    name: "",
    isBewe: false,
    template: "classico" as Template,
    loyalty: false,
    comparison: false,
  };
  return preview ? { ...identity, template: preview } : identity;
}

/** Nome da loja para os títulos das páginas (a raiz devolve a identidade no loader). */
export function storeNameFrom(matches: readonly { loaderData?: unknown }[] | undefined): string {
  const data = matches?.[0]?.loaderData as { store?: StoreIdentity } | undefined;
  return data?.store?.name ?? "";
}

/** Título de página: "Carrinho | Nome da loja". */
export function pageTitle(page: string, matches: readonly { loaderData?: unknown }[] | undefined) {
  const name = storeNameFrom(matches);
  return name ? `${page} | ${name}` : page;
}

/** Nome da loja em texto (para usar no meio do JSX). */
export function StoreName() {
  return <>{useStoreIdentity().name}</>;
}

/** Nome do programa de pontos: "Bewê Pontos" na Bewê, genérico nas outras lojas. */
export function LoyaltyName() {
  return <>{useStoreIdentity().isBewe ? "Bewê Pontos" : "Programa de pontos"}</>;
}
