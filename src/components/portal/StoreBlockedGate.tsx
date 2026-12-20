import type { ReactNode } from "react";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { useMyStorePlan } from "@/lib/myStorePlan";
import { OPEN_WHEN_BLOCKED, storeBlock } from "@/lib/storeBlock";
import { syncShopconectPayment } from "@/lib/billingApi";
import { MyPlanCard } from "@/components/portal/MyPlanCard";

const TEXT = {
  trial_ended: {
    title: "Seu teste grátis acabou",
    body: "A loja está fora do ar e o painel está bloqueado. Assine o plano para liberar tudo na hora: assim que o pagamento é confirmado, a loja volta ao ar sozinha, com produtos, pedidos e configurações do jeito que você deixou.",
  },
  past_due: {
    title: "Pagamento do plano em atraso",
    body: "A loja está fora do ar até o pagamento ser confirmado. Pague abaixo e tudo é liberado automaticamente, sem perder nada.",
  },
  manual: {
    title: "Loja suspensa",
    body: "Esta loja foi suspensa pela Shopconect. Fale com o suporte para entender o motivo e reativar.",
  },
} as const;

/** Envolve as telas do painel: com a loja bloqueada, mostra o aviso e a assinatura. */
export function StoreBlockedGate({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const plan = useMyStorePlan();
  const block = useQuery({
    queryKey: ["admin", "store-block"],
    enabled: isSupabaseConfigured(),
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("my_store_block");
      if (error) return null; // antes da migração 20270202120000: segue pelo plano
      return (
        (data as { store_status: string; suspension_reason: string | null }[] | null)?.[0] ?? null
      );
    },
  });

  const state = plan.data
    ? storeBlock({
        store_status: block.data?.store_status ?? null,
        suspension_reason: block.data?.suspension_reason ?? null,
        subscription_status: plan.data.subscription_status,
        trial_ends_at: plan.data.trial_ends_at,
        subscribed: plan.data.subscribed === true,
      })
    : { blocked: false as const };

  // Enquanto bloqueada: confere o pagamento e libera sozinho quando a confirmação chegar.
  const blocked = state.blocked;
  const { refetch: refetchPlan } = plan;
  const { refetch: refetchBlock } = block;
  useEffect(() => {
    if (!blocked) return;
    const tick = () => {
      void syncShopconectPayment()
        .catch(() => null)
        .then(() => Promise.all([refetchPlan(), refetchBlock()]));
    };
    const timer = setInterval(tick, 20_000);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [blocked, refetchPlan, refetchBlock]);

  if (!state.blocked || OPEN_WHEN_BLOCKED.some((p) => path.startsWith(p))) return <>{children}</>;
  const text = TEXT[state.reason];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="rounded-2xl border bg-card p-6 shadow-sm">
        <span className="grid size-11 place-items-center rounded-xl bg-secondary">
          <Lock className="size-5" />
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight">{text.title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{text.body}</p>
      </section>
      {state.canPay && <MyPlanCard />}
    </div>
  );
}
