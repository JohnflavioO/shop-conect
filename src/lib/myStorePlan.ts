import { useQuery } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { SetupFeeStatus, SubscriptionStatus } from "@/lib/plans";
import { onPlatformHost, storeAddress } from "@/lib/platformHost";

export type MyStorePlan = {
  store_id: string;
  store_name: string;
  store_slug: string;
  plan_name: string | null;
  price_monthly: number | null;
  max_products: number | null;
  products: number;
  subscription_status: SubscriptionStatus | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
  /** Campos da cobrança Stone (migração 20261222120000); ausentes antes dela. */
  setup_fee_status?: SetupFeeStatus;
  setup_fee_amount?: number | null;
  subscribed?: boolean;
  next_billing_at?: string | null;
  card_brand?: string | null;
  card_last_digits?: string | null;
};

/** Loja e plano de quem está no painel. Sem a atualização do banco, devolve null (painel segue normal). */
export function useMyStorePlan() {
  return useQuery({
    queryKey: ["admin", "my-store-plan"],
    enabled: isSupabaseConfigured(),
    queryFn: async (): Promise<MyStorePlan | null> => {
      const { data, error } = await getSupabase().rpc("my_store_plan");
      if (error) return null;
      const row = (data as MyStorePlan[] | null)?.[0];
      return row
        ? {
            ...row,
            price_monthly: row.price_monthly === null ? null : Number(row.price_monthly),
            setup_fee_amount:
              row.setup_fee_amount === null || row.setup_fee_amount === undefined
                ? null
                : Number(row.setup_fee_amount),
          }
        : null;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

const DAY = 86_400_000;

/** Dias inteiros até a data (negativo = já passou). */
export const daysUntil = (iso: string | null, now = Date.now()) =>
  iso ? Math.ceil((new Date(iso).getTime() - now) / DAY) : null;

export type PlanAlert = { tone: "info" | "warn" | "danger"; text: string };

/** Aviso do topo do painel: teste acabando ou vencido, pagamento atrasado, assinatura cancelada. */
export function planAlert(
  plan: MyStorePlan | null | undefined,
  now = Date.now(),
): PlanAlert | null {
  if (!plan) return null;
  switch (plan.subscription_status) {
    case "past_due":
      return {
        tone: "danger",
        text: "O pagamento do seu plano está atrasado. Regularize para manter a loja no ar.",
      };
    case "canceled":
      return {
        tone: "danger",
        text: "A assinatura da sua loja foi cancelada. Fale com a equipe Shopconect para reativar.",
      };
    case "trialing": {
      const days = daysUntil(plan.trial_ends_at, now);
      if (days === null || days > 7) return null;
      if (days < 0)
        return {
          tone: "danger",
          text: "Seu teste grátis terminou. Assine o plano na visão geral do painel para manter a loja no ar.",
        };
      return {
        tone: "warn",
        text:
          days === 0
            ? "Seu teste grátis termina hoje."
            : `Seu teste grátis termina em ${days} dia${days === 1 ? "" : "s"}.`,
      };
    }
    default:
      return null;
  }
}

/**
 * Início dos links do painel para o site da loja. No site da própria loja, links relativos
 * (""); na Shopconect, o endereço automático da loja (https://<endereço>.shopconect.com.br).
 */
export function useStoreSiteUrl(): string {
  const { data } = useMyStorePlan();
  if (!onPlatformHost()) return "";
  return data?.store_slug ? `https://${storeAddress(data.store_slug)}` : "";
}

export type StoreFeatures = {
  /** O plano deixa escolher o template da vitrine. */
  templates: boolean;
  /** A loja tem o Clube de pontos. */
  loyalty: boolean;
  /** Template que a vitrine mostra (o padrão quando o plano não libera a escolha). */
  template: Template;
  /** Template escolhido pelo lojista (guardado mesmo sem o plano liberar). */
  chosen: Template;
  /** Comparação de produtos na vitrine (Venda+ ou liberação na Central). */
  comparison: boolean;
  /** Financeiro (custos e margem): só por liberação do Super admin na Central. */
  finance: boolean;
};
export type Template = "classico" | "moderno" | "minimalista";

export const MY_FEATURES_KEY = ["admin", "store-features"] as const;

/** Recursos da loja do painel: plano ou liberação explícita na Central. Erro = nenhum recurso. */
export function useMyStoreFeatures() {
  return useQuery({
    queryKey: MY_FEATURES_KEY,
    enabled: isSupabaseConfigured(),
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<StoreFeatures> => {
      const { adminStoreId } = await import("@/lib/currentStore");
      const storeId = await adminStoreId();
      const sb = getSupabase();
      const [features, store, finance] = await Promise.all([
        sb.rpc("store_features", { p_store: storeId }).maybeSingle(),
        sb.from("stores").select("template").eq("id", storeId).maybeSingle(),
        sb.rpc("store_feature_granted", { p_store: storeId, p_feature: "finance" }),
      ]);
      const f = features.data as {
        templates?: boolean;
        loyalty?: boolean;
        template?: string;
        comparison?: boolean;
      } | null;
      const chosen = ((store.data as { template?: string } | null)?.template ??
        "classico") as Template;
      if (features.error || !f)
        return {
          templates: false,
          loyalty: false,
          template: "classico",
          chosen: "classico",
          comparison: false,
          finance: false,
        };
      return {
        templates: f.templates === true,
        loyalty: f.loyalty === true,
        template: (f.template ?? "classico") as Template,
        chosen,
        comparison: f.comparison === true,
        finance: !finance.error && finance.data === true,
      };
    },
  });
}

/** Texto do Clube bloqueado (menu e seção do painel). */
export const LOYALTY_LOCKED_TEXT =
  "O Clube de pontos faz parte do plano Venda+: seus clientes juntam pontos nas compras e trocam por desconto.";
