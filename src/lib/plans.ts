import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";

export type Plan = {
  id: string;
  name: string;
  description: string;
  price_monthly: number;
  max_products: number | null;
  trial_days: number;
  is_active: boolean;
  sort_order: number;
  /** Taxa de implantação (única, opcional para o lojista). 0 = o plano não oferece. */
  setup_fee: number;
  /** Plano já publicado na Stone (Pagar.me). */
  pagarme_plan_id: string | null;
  /** O lojista escolhe o template da vitrine. */
  allow_templates: boolean;
  /** O plano inclui o Clube de pontos. */
  allow_loyalty: boolean;
  /** O plano inclui a comparação de produtos na vitrine. */
  allow_comparison: boolean;
  /** O plano inclui o Financeiro (balcão, clientes, custo e margem). */
  allow_finance: boolean;
  /** O plano inclui o e-mail automático de carrinho abandonado. */
  allow_cart_email: boolean;
  /** O plano inclui o Desempenho completo (campanhas, cidades, cliques, buscas e visitas). */
  allow_full_performance: boolean;
  /** Suporte com IA no chat. */
  support_ai: boolean;
  /** Suporte humano no chat. */
  support_human_chat: boolean;
  /** Desconto (%) da assinatura semestral. 0 = sem semestral. */
  semiannual_discount_pct: number;
  /** Plano semestral publicado na Stone. */
  pagarme_plan_semiannual_id: string | null;
};

/** Valor cobrado a cada 6 meses no semestral (6 mensalidades com desconto). */
export const semiannualTotal = (p: Pick<Plan, "price_monthly" | "semiannual_discount_pct">) =>
  Math.round(p.price_monthly * 6 * (100 - p.semiannual_discount_pct)) / 100;

export const PLANS_KEY = ["central", "plans"] as const;
const MIGRATION = "20261224120000_venda_mais_e_templates";

export const brl = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

/** Todos os planos (ativos e inativos): o super admin enxerga todos pelas regras do banco. */
export async function fetchPlans(): Promise<Plan[]> {
  const { data, error } = await getSupabase()
    .from("plans")
    // Todas as colunas: uma coluna nova ainda não criada no banco não derruba a lista.
    .select("*")
    .order("sort_order")
    .order("price_monthly");
  if (error)
    throw new Error(
      error.code === "42P01" || error.code === "PGRST205" || error.code === "42703"
        ? `Rode a atualização ${MIGRATION} no Supabase antes.`
        : error.message,
    );
  return ((data ?? []) as Partial<Plan>[]).map((p) => ({
    ...(p as Plan),
    price_monthly: Number(p.price_monthly),
    setup_fee: Number(p.setup_fee ?? 0),
    allow_templates: p.allow_templates === true,
    allow_loyalty: p.allow_loyalty === true,
    allow_comparison: p.allow_comparison === true,
    allow_finance: p.allow_finance === true,
    allow_cart_email: p.allow_cart_email === true,
    allow_full_performance: p.allow_full_performance === true,
    support_ai: p.support_ai !== false,
    support_human_chat: p.support_human_chat === true,
    semiannual_discount_pct: Number(p.semiannual_discount_pct ?? 0),
    pagarme_plan_semiannual_id: p.pagarme_plan_semiannual_id ?? null,
  }));
}

export function usePlans() {
  return useQuery({ queryKey: PLANS_KEY, queryFn: fetchPlans, retry: false });
}

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled" | "courtesy";

export const SUBSCRIPTION: Record<SubscriptionStatus, { label: string; tone: string }> = {
  trialing: { label: "Em teste", tone: "bg-sky-50 text-sky-700 ring-sky-200" },
  active: { label: "Em dia", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  past_due: { label: "Pagamento atrasado", tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  canceled: { label: "Assinatura cancelada", tone: "bg-slate-100 text-slate-600 ring-slate-200" },
  courtesy: { label: "Cortesia", tone: "bg-violet-50 text-violet-700 ring-violet-200" },
};

export type SetupFeeStatus = "none" | "pending" | "paid" | "waived";

export const SETUP_FEE: Record<Exclude<SetupFeeStatus, "none">, { label: string; tone: string }> = {
  pending: { label: "Implantação a pagar", tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  paid: { label: "Implantação paga", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  waived: { label: "Implantação dispensada", tone: "bg-slate-100 text-slate-600 ring-slate-200" },
};
