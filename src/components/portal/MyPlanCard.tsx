import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CreditCard, Headset, Loader2, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMyStorePlan, daysUntil } from "@/lib/myStorePlan";
import { brl, semiannualTotal, SUBSCRIPTION, usePlans } from "@/lib/plans";
import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import { adminStoreId } from "@/lib/currentStore";
import {
  openShopconectPayment,
  openShopconectRenewal,
  syncShopconectPayment,
} from "@/lib/billingApi";

const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/** Cartão "Seu plano" na visão geral do painel da loja. Some se não houver plano a mostrar. */
export function MyPlanCard() {
  const { data: plan, refetch } = useMyStorePlan();
  const [paying, setPaying] = useState<
    "setup" | "subscribe" | "semiannual" | "renew1" | "renew6" | null
  >(null);
  const plans = usePlans();
  // Ciclo da assinatura (mensal ou semestral); antes da migração 20270110120000, mensal.
  const cycle = useQuery({
    queryKey: ["admin", "billing-cycle"],
    queryFn: async () => {
      const { data } = await getSupabase()
        .from("store_subscriptions")
        .select("billing_cycle")
        .eq("store_id", await adminStoreId())
        .maybeSingle();
      return (data?.billing_cycle as string | undefined) === "semiannual"
        ? "semiannual"
        : "monthly";
    },
  });
  const pendingSetup = plan?.setup_fee_status === "pending";

  // Implantação ainda a pagar: confere uma vez na Stone (pode ter sido paga em outra aba).
  useEffect(() => {
    if (!pendingSetup || new URLSearchParams(window.location.search).has("pagamento")) return;
    void syncShopconectPayment()
      .then((r) => (r.setup || r.subscription ? refetch() : null))
      .catch(() => null);
  }, [pendingSetup, refetch]);

  // Volta do pagamento da Stone (?pagamento=...): avisa e atualiza a situação.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const back = params.get("pagamento");
    if (!back) return;
    toast.success(
      back === "implantacao"
        ? "Pagamento da implantação enviado. A confirmação chega em instantes."
        : back === "renovacao"
          ? "Pagamento enviado. Pix confirma em instantes; boleto, em até 3 dias úteis após o pagamento."
          : "Assinatura enviada. A confirmação chega em instantes.",
    );
    params.delete("pagamento");
    const query = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : ""));
    // Confere direto na Stone (não depende só do aviso automático).
    void syncShopconectPayment()
      .catch(() => null)
      .then(() => refetch());
  }, [refetch]);

  if (!plan || !plan.subscription_status) return null;

  const pay = async (action: "setup" | "subscribe" | "semiannual" | "renew1" | "renew6") => {
    setPaying(action);
    try {
      if (action === "renew1" || action === "renew6")
        await openShopconectRenewal(action === "renew6" ? 6 : 1);
      else if (action === "semiannual") await openShopconectPayment("subscribe", "semiannual");
      else await openShopconectPayment(action);
    } catch (e) {
      toast.error((e as Error).message);
      setPaying(null);
    }
  };
  const canSubscribe =
    plan.subscribed === false &&
    plan.subscription_status !== "courtesy" &&
    plan.price_monthly !== null &&
    plan.price_monthly > 0;
  const setupPending = plan.setup_fee_status === "pending" && !!plan.setup_fee_amount;
  const current = (plans.data ?? []).find((p) => p.name === plan.plan_name);
  const offer = current && current.semiannual_discount_pct > 0 ? current : null;
  const semiannual = cycle.data === "semiannual" && plan.subscribed;
  // Pix ou boleto: para quem não tem assinatura no cartão (paga 1 ou 6 meses de uma vez).
  const canRenew = canSubscribe;
  const sixMonths = current
    ? current.semiannual_discount_pct > 0
      ? semiannualTotal(current)
      : current.price_monthly * 6
    : null;

  const status = SUBSCRIPTION[plan.subscription_status];
  const trialDays = daysUntil(plan.trial_ends_at);
  const usage = plan.max_products ? Math.min(100, (plan.products / plan.max_products) * 100) : 0;
  const detail =
    plan.subscription_status === "trialing" && plan.trial_ends_at
      ? trialDays !== null && trialDays >= 0
        ? `Teste grátis até ${date(plan.trial_ends_at)} (${trialDays} dia${trialDays === 1 ? "" : "s"})`
        : `Teste grátis terminou em ${date(plan.trial_ends_at)}`
      : plan.subscribed && plan.next_billing_at
        ? `Próxima cobrança em ${date(plan.next_billing_at)}${plan.card_last_digits ? ` no cartão final ${plan.card_last_digits}` : ""}`
        : plan.subscription_status === "active" && plan.current_period_end
          ? `Pago até ${date(plan.current_period_end)}`
          : plan.subscription_status === "courtesy"
            ? "Sem cobrança"
            : null;

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex items-center gap-4">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#0b1220]">
            <img src="/shopconect-icone.svg" alt="" width={24} height={24} className="size-6" />
          </span>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Seu plano Shopconect
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-lg font-bold tracking-tight">
              {plan.plan_name ?? "Sem plano definido"}
              {plan.price_monthly !== null && plan.subscription_status !== "courtesy" && (
                <span className="text-sm font-medium text-muted-foreground">
                  {semiannual && offer
                    ? `${brl(semiannualTotal(offer))} a cada 6 meses (semestral)`
                    : `${brl(plan.price_monthly)}/mês`}
                </span>
              )}
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${status.tone}`}
              >
                {status.label}
              </span>
            </p>
            {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
          </div>
        </div>
        <div className="w-full min-w-[200px] sm:w-64">
          <p className="flex justify-between text-sm">
            <span className="text-muted-foreground">Produtos</span>
            <span className="font-semibold tabular-nums">
              {plan.products}
              {plan.max_products ? ` de ${plan.max_products}` : " · ilimitados"}
            </span>
          </p>
          {plan.max_products && (
            <div
              className="mt-2 h-2 overflow-hidden rounded-full bg-secondary"
              role="progressbar"
              aria-valuenow={plan.products}
              aria-valuemax={plan.max_products}
              aria-label="Produtos usados do plano"
            >
              <div
                className={`h-full rounded-full ${usage >= 90 ? "bg-amber-500" : "bg-[#1fcf96]"}`}
                style={{ width: `${usage}%` }}
              />
            </div>
          )}
        </div>
      </div>
      {canRenew && (
        <div className="flex flex-wrap items-center gap-3 border-t px-5 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <QrCode className="size-4 text-[#0a7d57]" /> Prefere Pix ou boleto?
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={paying !== null}
            onClick={() => void pay("renew1")}
          >
            {paying === "renew1" && <Loader2 className="size-4 animate-spin" />}
            Pagar 1 mês · {brl(plan.price_monthly!)}
          </Button>
          {sixMonths !== null && (
            <Button
              size="sm"
              variant="outline"
              disabled={paying !== null}
              onClick={() => void pay("renew6")}
            >
              {paying === "renew6" && <Loader2 className="size-4 animate-spin" />}
              Pagar 6 meses · {brl(sixMonths)}
              {offer ? ` (${offer.semiannual_discount_pct}% off)` : ""}
            </Button>
          )}
          <p className="text-xs text-muted-foreground">
            Pagamento único pela Stone. O plano é renovado assim que o pagamento é confirmado
            {plan.current_period_end && plan.subscription_status === "active"
              ? `, somando ao período atual (pago até ${date(plan.current_period_end)})`
              : ""}
            .
          </p>
        </div>
      )}
      {(setupPending || canSubscribe) && (
        <div className="flex flex-wrap items-center gap-3 border-t bg-secondary/40 px-5 py-3">
          {canSubscribe && (
            <Button
              size="sm"
              className="gap-2"
              disabled={paying !== null}
              onClick={() => void pay("subscribe")}
            >
              {paying === "subscribe" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CreditCard className="size-4" />
              )}
              {offer ? "Assinar mensal" : "Assinar plano"}
            </Button>
          )}
          {canSubscribe && offer && (
            <Button
              size="sm"
              className="gap-2 bg-[#1fcf96] text-[#0b1220] hover:bg-[#19b884]"
              disabled={paying !== null}
              onClick={() => void pay("semiannual")}
            >
              {paying === "semiannual" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CreditCard className="size-4" />
              )}
              Assinar semestral · {offer.semiannual_discount_pct}% off ·{" "}
              {brl(semiannualTotal(offer))} a cada 6 meses
            </Button>
          )}
          {setupPending && (
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={paying !== null}
              onClick={() => void pay("setup")}
            >
              {paying === "setup" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Headset className="size-4" />
              )}
              Pagar implantação · {brl(plan.setup_fee_amount!)}
            </Button>
          )}
          <p className="text-xs text-muted-foreground">
            {canSubscribe && plan.subscription_status === "trialing"
              ? "Assinando agora, a primeira cobrança só acontece quando o teste grátis acabar."
              : "Pagamento seguro pela Stone, com cartão de crédito."}
          </p>
        </div>
      )}
    </section>
  );
}
