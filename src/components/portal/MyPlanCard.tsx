import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CreditCard, Headset, Loader2, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  const [choosing, setChoosing] = useState(false);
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
      {(setupPending || canSubscribe) && (
        <div className="flex flex-wrap items-center gap-3 border-t bg-secondary/40 px-5 py-3">
          {canSubscribe && (
            <Button size="sm" className="gap-2" onClick={() => setChoosing(true)}>
              <CreditCard className="size-4" />
              Assinar plano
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
          {canSubscribe && plan.subscription_status === "trialing" && (
            <p className="text-xs text-muted-foreground">
              Assinando agora, a primeira cobrança só acontece quando o teste grátis acabar.
            </p>
          )}
        </div>
      )}
      <Dialog open={choosing} onOpenChange={(open) => paying === null && setChoosing(open)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Assinar o plano {plan.plan_name}</DialogTitle>
            <DialogDescription>
              Escolha como prefere pagar. Pagamento seguro pela Stone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-xl border p-4">
              <p className="flex items-center gap-2 font-semibold">
                <CreditCard className="size-4" /> Cartão de crédito
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Cobrança automática, sem precisar lembrar de pagar.
              </p>
              <div className="mt-3 grid gap-2">
                <PayOption
                  busy={paying === "subscribe"}
                  disabled={paying !== null}
                  onClick={() => void pay("subscribe")}
                  label="Mensal"
                  price={`${brl(plan.price_monthly!)}/mês`}
                />
                {offer && (
                  <PayOption
                    busy={paying === "semiannual"}
                    disabled={paying !== null}
                    onClick={() => void pay("semiannual")}
                    label={`Semestral · ${offer.semiannual_discount_pct}% off`}
                    price={`${brl(semiannualTotal(offer))} a cada 6 meses`}
                  />
                )}
              </div>
            </div>
            <div className="rounded-xl border p-4">
              <p className="flex items-center gap-2 font-semibold">
                <QrCode className="size-4" /> Pix ou boleto
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pagamento único. O plano renova quando o pagamento é confirmado
                {plan.current_period_end && plan.subscription_status === "active"
                  ? `, somando ao período atual (pago até ${date(plan.current_period_end)})`
                  : ""}
                .
              </p>
              <div className="mt-3 grid gap-2">
                <PayOption
                  busy={paying === "renew1"}
                  disabled={paying !== null}
                  onClick={() => void pay("renew1")}
                  label="1 mês"
                  price={brl(plan.price_monthly!)}
                />
                {sixMonths !== null && (
                  <PayOption
                    busy={paying === "renew6"}
                    disabled={paying !== null}
                    onClick={() => void pay("renew6")}
                    label={`6 meses${offer ? ` · ${offer.semiannual_discount_pct}% off` : ""}`}
                    price={brl(sixMonths)}
                  />
                )}
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function PayOption(props: {
  label: string;
  price: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className="flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left text-sm transition hover:border-[#1fcf96] hover:bg-secondary/50 disabled:opacity-60"
    >
      <span className="font-semibold">{props.label}</span>
      <span className="flex items-center gap-2 tabular-nums text-muted-foreground">
        {props.busy && <Loader2 className="size-4 animate-spin" />}
        {props.price}
      </span>
    </button>
  );
}
