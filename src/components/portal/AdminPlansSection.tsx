import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, CreditCard, Crown, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { adminStoreId } from "@/lib/currentStore";
import { brl, semiannualTotal, usePlans, type Plan } from "@/lib/plans";
import { MY_FEATURES_KEY, useMyStorePlan } from "@/lib/myStorePlan";
import { MyPlanCard } from "@/components/portal/MyPlanCard";
import { STORE_IDENTITY_KEY } from "@/services/storeIdentity";

/** O que cada plano inclui, na ordem em que o lojista compara. */
const FEATURES: { label: string; value: (p: Plan) => string | boolean }[] = [
  { label: "Produtos", value: (p) => (p.max_products ? `até ${p.max_products}` : "sem limite") },
  {
    label: "Templates da vitrine",
    value: (p) => (p.allow_templates ? "Clássico, Moderno e Minimalista" : "Clássico"),
  },
  { label: "Clube de pontos", value: (p) => p.allow_loyalty },
  { label: "Comparação de produtos", value: (p) => p.allow_comparison },
  { label: "Financeiro (balcão, custo e margem)", value: (p) => p.allow_finance },
  { label: "E-mail automático de carrinho abandonado", value: (p) => p.allow_cart_email },
  {
    label: "Desempenho da loja",
    value: (p) => (p.allow_full_performance ? "completo" : "básico"),
  },
  { label: "Suporte com IA no chat", value: (p) => p.support_ai },
  { label: "Suporte humano no painel", value: (p) => p.support_human_chat },
  { label: "Domínio próprio", value: () => true },
];

const MY_PLAN_ID_KEY = ["admin", "my-plan-id"] as const;

/** Planos e assinatura: o plano atual e os planos da Shopconect para escolher. */
export function AdminPlansSection() {
  const qc = useQueryClient();
  const plans = usePlans();
  const myPlan = useMyStorePlan();
  const [saving, setSaving] = useState<string | null>(null);
  const current = useQuery({
    queryKey: MY_PLAN_ID_KEY,
    queryFn: async () => {
      const storeId = await adminStoreId();
      const { data } = await getSupabase()
        .from("store_subscriptions")
        .select("plan_id")
        .eq("store_id", storeId)
        .maybeSingle();
      return (data?.plan_id as string | null | undefined) ?? null;
    },
  });

  const active = (plans.data ?? []).filter((p) => p.is_active || p.id === current.data);
  const info = myPlan.data;
  const locked = info?.subscription_status === "courtesy" || info?.subscribed === true;

  const choose = async (plan: Plan) => {
    setSaving(plan.id);
    const { error } = await getSupabase().rpc("choose_my_store_plan", { p_plan: plan.id });
    setSaving(null);
    if (error) return void toast.error(error.message);
    toast.success(`Plano ${plan.name} escolhido. Agora é só assinar.`);
    await Promise.all(
      [MY_PLAN_ID_KEY, ["admin", "my-store-plan"], MY_FEATURES_KEY, STORE_IDENTITY_KEY].map(
        (queryKey) => qc.invalidateQueries({ queryKey }),
      ),
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <MyPlanCard />

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
            <CreditCard className="size-5" />
          </span>
          <div>
            <h3 className="font-semibold">Planos da Shopconect</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {locked
                ? "Sua assinatura já está ativa. Para trocar de plano, fale com a Shopconect pelo Suporte."
                : "Escolha o plano da sua loja. Depois de escolher, use o botão Assinar plano acima para cadastrar o cartão."}
            </p>
          </div>
        </div>

        {plans.isPending || current.isPending ? (
          <p className="mt-6 text-sm text-muted-foreground">Carregando os planos…</p>
        ) : plans.isError ? (
          <p className="mt-6 text-sm text-destructive">{(plans.error as Error).message}</p>
        ) : (
          <div className={`mt-6 grid gap-4 ${active.length > 1 ? "md:grid-cols-2" : ""}`}>
            {active.map((plan) => {
              const isCurrent = plan.id === current.data;
              const top = active.every((p) => p.price_monthly <= plan.price_monthly);
              return (
                <article
                  key={plan.id}
                  className={`relative flex flex-col rounded-2xl border-2 p-5 ${isCurrent ? "border-emerald-500 bg-emerald-50/40" : "border-border"}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-lg font-bold">{plan.name}</h4>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-0.5 text-xs font-bold text-white">
                        <Check className="size-3.5" /> Seu plano
                      </span>
                    )}
                    {top && !isCurrent && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0b1220] px-2.5 py-0.5 text-xs font-bold text-white">
                        <Crown className="size-3.5" /> Mais completo
                      </span>
                    )}
                  </div>
                  <p className="mt-2">
                    <span className="text-3xl font-bold">{brl(plan.price_monthly)}</span>
                    <span className="text-sm text-muted-foreground">/mês</span>
                  </p>
                  {plan.semiannual_discount_pct > 0 && (
                    <p className="mt-1 inline-flex w-fit rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                      Semestral: {plan.semiannual_discount_pct}% off · {brl(semiannualTotal(plan))}{" "}
                      a cada 6 meses
                    </p>
                  )}
                  {plan.description && (
                    <p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
                  )}
                  <ul className="mt-4 flex-1 space-y-2 text-sm">
                    {FEATURES.map((f) => {
                      const v = f.value(plan);
                      return (
                        <li key={f.label} className="flex items-start gap-2">
                          {v === false ? (
                            <Minus className="mt-0.5 size-4 shrink-0 text-slate-400" />
                          ) : (
                            <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                          )}
                          <span className={v === false ? "text-muted-foreground line-through" : ""}>
                            {f.label}
                            {typeof v === "string" && (
                              <span className="text-muted-foreground">: {v}</span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-5">
                    {isCurrent ? (
                      <p className="text-sm font-semibold text-emerald-700">
                        Este é o plano da sua loja.
                      </p>
                    ) : locked ? (
                      <p className="text-sm text-muted-foreground">
                        Para mudar para o {plan.name}, fale com a Shopconect pelo Suporte.
                      </p>
                    ) : (
                      <Button
                        className="w-full"
                        disabled={saving !== null}
                        onClick={() => void choose(plan)}
                      >
                        {saving === plan.id ? "Trocando…" : `Escolher o ${plan.name}`}
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
