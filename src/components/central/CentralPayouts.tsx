import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Check, Copy, Undo2 } from "lucide-react";
import { PartnerAvatar } from "@/components/platform/PartnerAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  accountChangedRecently,
  dateLabel,
  documentLabel,
  payoutReminders,
  payoutSituation,
  PIX_KEY_TYPES,
  pixKeyLabel,
  type OpenPayout,
  type PayoutAgenda,
} from "@/lib/partnerPayouts";
import { cents, monthLabel, pctLabel, whatsappLink } from "@/lib/partners";
import { getSupabase } from "@/lib/supabase";

const KEY = ["central", "parceiros", "pagamentos"] as const;
const TONE = {
  warn: "bg-amber-50 text-amber-800 ring-amber-200",
  danger: "bg-red-50 text-red-700 ring-red-200",
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
} as const;

export function usePayoutAgenda() {
  return useQuery({
    queryKey: KEY,
    retry: false,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("platform_partner_payouts");
      if (error)
        throw new Error(
          error.code === "PGRST202"
            ? "A agenda ainda não existe no banco: falta aplicar a migration 20270208120000_conta_e_pagamento_do_parceiro."
            : "Não foi possível ler as comissões a pagar.",
        );
      return data as PayoutAgenda;
    },
  });
}

/** Aviso na Visão geral: comissões vencidas ou que vencem nos próximos dias. */
export function PayoutReminder({ onOpen }: { onOpen: () => void }) {
  const q = usePayoutAgenda();
  if (!q.data) return null;
  const r = payoutReminders(q.data);
  if (r.count === 0) return null;
  return (
    <div
      className={`flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm ${r.late ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}
    >
      <CalendarClock className="size-5 shrink-0" />
      <p className="min-w-0 flex-1">
        <strong>
          {r.count === 1 ? "1 comissão de parceiro" : `${r.count} comissões de parceiros`} para
          pagar
        </strong>
        : {cents(r.total_cents)}
        {r.late > 0 && ` (${r.late} em atraso)`}
      </p>
      <Button size="sm" variant="outline" onClick={onOpen}>
        Ver comissões
      </Button>
    </div>
  );
}

/** Central > Parceiros: o que pagar, para quem e até quando. O Pix é feito no banco. */
export function CentralPayouts() {
  const qc = useQueryClient();
  const q = usePayoutAgenda();
  const [busy, setBusy] = useState(false);

  const run = async (fn: string, args: object, done: string) => {
    setBusy(true);
    try {
      const { error } = await getSupabase().rpc(fn, args);
      if (error)
        throw new Error(error.code === "22023" ? error.message : "Não foi possível concluir.");
      toast.success(done);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
      return false;
    } finally {
      await qc.invalidateQueries({ queryKey: KEY });
      setBusy(false);
    }
  };

  if (q.isPending)
    return <p className="text-sm text-muted-foreground">Carregando as comissões a pagar…</p>;
  if (q.isError)
    return (
      <p
        role="alert"
        className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
      >
        {q.error.message}
      </p>
    );
  const { open, paid, today, pay_day } = q.data;
  const toPay = open.filter((p) => p.closed);
  const current = open.filter((p) => !p.closed);
  const sum = (list: OpenPayout[]) => cents(list.reduce((s, p) => s + Number(p.amount_cents), 0));

  return (
    <section className="space-y-4 rounded-xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold">
            <CalendarClock className="size-4" /> Comissões a pagar
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            O mês fecha no último dia e vence no dia combinado do mês seguinte. Faça o Pix no banco
            e registre aqui: o parceiro vê a data do pagamento na área dele.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          Pagar todo dia
          <select
            value={pay_day}
            disabled={busy}
            onChange={(e) =>
              void run(
                "platform_set_partner_pay_day",
                { p_day: Number(e.target.value) },
                "Dia de pagamento salvo.",
              )
            }
            className="h-9 rounded-md border bg-card px-2 text-sm"
          >
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>

      {toPay.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma comissão de mês fechado em aberto.</p>
      ) : (
        <>
          <p className="text-sm">
            Total em aberto: <strong>{sum(toPay)}</strong>
          </p>
          <ul className="space-y-3">
            {toPay.map((p) => (
              <PayoutCard
                key={`${p.partner_id}-${p.month}`}
                payout={p}
                today={today}
                busy={busy}
                onPay={(paidOn, note) =>
                  run(
                    "platform_register_partner_payout",
                    {
                      p_partner: p.partner_id,
                      p_month: p.month,
                      p_amount_cents: p.amount_cents,
                      p_paid_on: paidOn,
                      p_note: note,
                    },
                    "Pagamento registrado.",
                  )
                }
              />
            ))}
          </ul>
        </>
      )}

      {current.length > 0 && (
        <div className="rounded-lg border">
          <p className="border-b px-4 py-2 text-sm font-semibold">
            Mês em andamento: {sum(current)} até agora
          </p>
          <ul className="divide-y text-sm">
            {current.map((p) => (
              <li key={p.partner_id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <PartnerAvatar name={p.name} path={p.avatar_path} className="size-7 text-xs" />
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                {!p.account && <span className="text-xs text-amber-800">sem chave Pix</span>}
                <span className="text-xs text-muted-foreground">
                  pagar em {dateLabel(p.due_on)}
                </span>
                <span className="font-semibold tabular-nums">{cents(p.amount_cents)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {paid.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Últimos pagamentos</summary>
          <ul className="mt-2 divide-y rounded-lg border">
            {paid.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <span className="w-24 text-xs text-muted-foreground">{dateLabel(p.paid_on)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted-foreground"> · {monthLabel(p.month)}</span>
                  {p.note && <span className="block text-xs text-muted-foreground">{p.note}</span>}
                </span>
                <span className="font-semibold tabular-nums">{cents(p.amount_cents)}</span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Desfazer pagamento de ${p.name}, ${monthLabel(p.month)}`}
                  onClick={() =>
                    window.confirm(
                      `Desfazer o registro de ${cents(p.amount_cents)} para ${p.name}? A comissão volta a ficar em aberto. O Pix já feito não é desfeito.`,
                    ) &&
                    void run(
                      "platform_undo_partner_payout",
                      { p_payout: p.id },
                      "Registro desfeito.",
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Undo2 className="size-3.5" /> Desfazer
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function PayoutCard({
  payout: p,
  today,
  busy,
  onPay,
}: {
  payout: OpenPayout;
  today: string;
  busy: boolean;
  onPay: (paidOn: string, note: string) => Promise<boolean>;
}) {
  const [paying, setPaying] = useState(false);
  const [paidOn, setPaidOn] = useState(today);
  const [note, setNote] = useState("");
  const sit = payoutSituation(p, today);
  const a = p.account;
  const id = `${p.partner_id}-${p.month}`;
  return (
    <li className="space-y-3 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <PartnerAvatar name={p.name} path={p.avatar_path} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {p.name}
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${TONE[sit.tone]}`}
            >
              {sit.label}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            Comissões de {monthLabel(p.month)} · vence em {dateLabel(p.due_on)}
          </p>
        </div>
        <p className="text-lg font-bold tabular-nums">{cents(p.amount_cents)}</p>
      </div>
      {a ? (
        <div className="rounded-md bg-secondary/60 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 break-all">
              Pix ({PIX_KEY_TYPES.find((t) => t.id === a.pix_key_type)?.label}):{" "}
              <strong>{pixKeyLabel(a.pix_key_type, a.pix_key)}</strong>
            </span>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() =>
                void navigator.clipboard.writeText(a.pix_key).then(
                  () => toast.success("Chave Pix copiada."),
                  () => toast.error("Não foi possível copiar."),
                )
              }
            >
              <Copy className="size-3.5" /> Copiar chave
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {a.holder_name} · {documentLabel(a.holder_document)} · {a.bank_name}
            {a.branch ? ` · ag. ${a.branch}` : ""}
            {a.account_number ? ` · conta ${a.account_number}` : ""}
          </p>
          {accountChangedRecently(a, today) && (
            <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-800">
              <AlertTriangle className="mt-px size-3.5 shrink-0" /> Conta alterada em{" "}
              {new Date(a.updated_at!).toLocaleDateString("pt-BR")}. Confirme com o parceiro antes
              de pagar.
            </p>
          )}
        </div>
      ) : (
        <p className="rounded-md bg-amber-50 p-3 text-amber-900">
          Este parceiro ainda não cadastrou a chave Pix.{" "}
          {p.phone && (
            <a
              href={whatsappLink(p.phone)}
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline"
            >
              Pedir pelo WhatsApp
            </a>
          )}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">
          {p.commissions.length === 1
            ? "Ver o pagamento que gerou a comissão"
            : `Ver os ${p.commissions.length} pagamentos que geraram a comissão`}
        </summary>
        <ul className="mt-2 space-y-1 text-xs">
          {p.commissions.map((c, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2">
              <span>
                {new Date(c.paid_at).toLocaleDateString("pt-BR")} · {c.store} · {c.plan ?? "plano"}
              </span>
              <span className="tabular-nums">
                {pctLabel(Number(c.pct))} de {cents(c.paid_cents)} = {cents(c.commission_cents)}
              </span>
            </li>
          ))}
        </ul>
      </details>
      {paying ? (
        <form
          className="flex flex-wrap items-end gap-3 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            void onPay(paidOn, note);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`data-${id}`}>Pago em</Label>
            <Input
              id={`data-${id}`}
              type="date"
              required
              max={today}
              value={paidOn}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          </div>
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor={`nota-${id}`}>Observação (opcional)</Label>
            <Input
              id={`nota-${id}`}
              maxLength={300}
              placeholder="Ex.: código do comprovante"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy}>
            Confirmar {cents(p.amount_cents)}
          </Button>
          <Button type="button" variant="outline" onClick={() => setPaying(false)}>
            Cancelar
          </Button>
        </form>
      ) : (
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          disabled={busy}
          onClick={() => setPaying(true)}
        >
          <Check className="size-3.5" /> Já paguei
        </Button>
      )}
    </li>
  );
}
