/** Quando o painel do lojista fica bloqueado e por quê. Vale para toda loja. */
export type BlockInput = {
  store_status: string | null;
  suspension_reason: string | null;
  subscription_status: string | null;
  trial_ends_at: string | null;
  subscribed: boolean;
};

export type StoreBlock =
  | { blocked: false }
  | { blocked: true; reason: "trial_ended" | "past_due" | "manual"; canPay: boolean };

/** Rotas que continuam abertas com a loja bloqueada (pagar e cuidar da própria conta). */
export const OPEN_WHEN_BLOCKED = ["/admin/plano", "/admin/conta"];

export function storeBlock(i: BlockInput, now = Date.now()): StoreBlock {
  const trialOver =
    i.subscription_status === "trialing" &&
    !!i.trial_ends_at &&
    new Date(i.trial_ends_at).getTime() <= now &&
    !i.subscribed;
  if (i.store_status === "suspended") {
    if (i.suspension_reason === "manual" || i.suspension_reason === "setup_fee_pending")
      return { blocked: true, reason: "manual", canPay: false };
    if (i.suspension_reason === "past_due")
      return { blocked: true, reason: "past_due", canPay: true };
    return { blocked: true, reason: "trial_ended", canPay: true };
  }
  // No minuto exato em que o teste vence, antes mesmo da varredura do servidor.
  if (trialOver) return { blocked: true, reason: "trial_ended", canPay: true };
  return { blocked: false };
}
