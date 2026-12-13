import type { SetupFeeStatus, SubscriptionStatus } from "@/lib/plans";
import { SUSPENSION_LABEL, type SuspensionReason } from "@/lib/centralOps";

/**
 * Uma só situação por loja, juntando o estado da loja (no ar, suspensa, cancelada) e o da
 * assinatura (teste, em dia, atrasada, cortesia). O motivo vai embaixo, em texto curto.
 */
export type SituationKey =
  | "canceled"
  | "suspended"
  | "courtesy"
  | "past_due"
  | "trial_over"
  | "trialing"
  | "active"
  | "no_plan";

export type Situation = {
  key: SituationKey;
  label: string;
  /** Classes de cor do selo. */
  tone: string;
  /** Explicação curta: o motivo ou o próximo marco. */
  detail: string;
  /** Pede ação do super admin. */
  attention: boolean;
};

export type SituationInput = {
  status: "active" | "suspended" | "canceled";
  subscription_status: SubscriptionStatus | null;
  trial_ends_at: string | null;
  current_period_end: string | null;
  setup_fee_status?: SetupFeeStatus;
  /** Motivo gravado quando a loja foi suspensa. */
  suspension_reason?: SuspensionReason | null;
};

const DAY = 86_400_000;
const days = (iso: string | null, now: number) =>
  iso ? Math.ceil((new Date(iso).getTime() - now) / DAY) : null;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });

const TONE = {
  red: "bg-red-50 text-red-700 ring-red-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  sky: "bg-sky-50 text-sky-700 ring-sky-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
};

/** Motivo gravado na suspensão (fonte única; nada deduzido na tela). */
function offlineReason(s: SituationInput): string {
  return s.suspension_reason ? SUSPENSION_LABEL[s.suspension_reason] : "motivo não registrado";
}

export function storeSituation(s: SituationInput, now = Date.now()): Situation {
  if (s.status === "canceled")
    return {
      key: "canceled",
      label: "Cancelada",
      tone: TONE.slate,
      detail: "fora do ar, sem acesso ao painel",
      attention: false,
    };
  if (s.status === "suspended")
    return {
      key: "suspended",
      label: "Suspensa",
      tone: TONE.amber,
      detail: `fora do ar: ${offlineReason(s)}`,
      attention: true,
    };
  if (s.subscription_status === "courtesy")
    return {
      key: "courtesy",
      label: "Cortesia",
      tone: TONE.violet,
      detail: "no ar, sem cobrança",
      attention: false,
    };
  if (s.subscription_status === "past_due") {
    const d = days(s.current_period_end, now);
    return {
      key: "past_due",
      label: "Atrasada",
      tone: TONE.red,
      detail: d !== null && d < 0 ? `venceu há ${plural(-d, "dia")}` : "pagamento não confirmado",
      attention: true,
    };
  }
  if (s.subscription_status === "trialing") {
    const d = days(s.trial_ends_at, now);
    if (d !== null && d < 0)
      return {
        key: "trial_over",
        label: "Teste vencido",
        tone: TONE.red,
        detail: `acabou há ${plural(-d, "dia")}, sem pagamento`,
        attention: true,
      };
    return {
      key: "trialing",
      label: "Em teste",
      tone: TONE.sky,
      detail:
        d === null ? "sem data de fim" : d === 0 ? "acaba hoje" : `acaba em ${plural(d, "dia")}`,
      attention: d !== null && d <= 3,
    };
  }
  if (s.subscription_status === "active") {
    const d = days(s.current_period_end, now);
    return {
      key: "active",
      label: "Em dia",
      tone: TONE.green,
      detail: s.current_period_end
        ? `renova em ${shortDate(s.current_period_end)}`
        : "assinatura paga",
      attention: d !== null && d < 0,
    };
  }
  return {
    key: "no_plan",
    label: s.subscription_status === "canceled" ? "Assinatura cancelada" : "Sem assinatura",
    tone: TONE.slate,
    detail: "no ar, sem cobrança definida",
    attention: true,
  };
}
