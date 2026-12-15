import { useEffect, useState } from "react";
import { Percent, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cents, commissionCents, type PlanCommission } from "@/lib/partners";

const toText = (n: number) => String(n).replace(".", ",");
const toNum = (t: string) => {
  const n = Number(t.replace(",", ".").trim());
  return t.trim() === "" || !Number.isFinite(n) ? NaN : n;
};

/** Central > Parceiros: quanto o parceiro ganha em cada pagamento de cada plano. */
export function CentralPlanCommissions({
  plans,
  busy,
  onSave,
}: {
  plans: PlanCommission[];
  busy: boolean;
  onSave: (items: { plan_id: string; pct: number }[]) => Promise<boolean>;
}) {
  const [text, setText] = useState<Record<string, string>>({});
  useEffect(
    () => setText(Object.fromEntries(plans.map((p) => [p.id, toText(Number(p.commission_pct))]))),
    [plans],
  );

  const invalid = plans.some((p) => {
    const n = toNum(text[p.id] ?? "");
    return Number.isNaN(n) || n < 0 || n > 100;
  });
  const changed = plans.filter((p) => toNum(text[p.id] ?? "") !== Number(p.commission_pct));

  return (
    <section className="space-y-3 rounded-xl border bg-card p-6">
      <div>
        <h3 className="flex items-center gap-2 text-base font-bold">
          <Percent className="size-4" /> Comissão por plano
        </h3>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          % que o parceiro ganha sobre <strong>cada pagamento</strong> da loja indicada, enquanto
          ela seguir pagando. A comissão só é confirmada quando o pagamento do mês (ou do semestre)
          entra; mês sem pagamento não gera comissão. Mudar a % vale para os próximos pagamentos.
        </p>
      </div>
      {plans.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum plano cadastrado.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-muted-foreground">
                <th className="py-2 pr-3 font-semibold">Plano</th>
                <th className="py-2 pr-3 font-semibold">Mensalidade</th>
                <th className="py-2 pr-3 font-semibold">Comissão (%)</th>
                <th className="py-2 pr-3 text-right font-semibold">Parceiro ganha por mês</th>
                <th className="py-2 text-right font-semibold">No semestral</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {plans.map((p) => {
                const pct = toNum(text[p.id] ?? "");
                const ok = !Number.isNaN(pct) && pct >= 0 && pct <= 100;
                const price = Number(p.price_monthly);
                return (
                  <tr key={p.id} className={p.is_active ? "" : "opacity-60"}>
                    <td className="py-2 pr-3 font-medium">
                      {p.name}
                      {!p.is_active && (
                        <span className="ml-1 text-xs text-muted-foreground">(inativo)</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">{cents(Math.round(price * 100))}</td>
                    <td className="py-2 pr-3">
                      <Input
                        aria-label={`Comissão do plano ${p.name} (%)`}
                        inputMode="decimal"
                        className={`h-8 w-24 ${ok ? "" : "border-red-400"}`}
                        value={text[p.id] ?? ""}
                        onChange={(e) =>
                          setText({ ...text, [p.id]: e.target.value.replace(/[^0-9.,]/g, "") })
                        }
                      />
                    </td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                      {ok ? cents(commissionCents(price, pct)) : "—"}
                    </td>
                    <td className="py-2 text-right tabular-nums text-muted-foreground">
                      {ok && p.semiannual_discount_pct > 0
                        ? cents(
                            commissionCents(price, pct, "semiannual", p.semiannual_discount_pct),
                          )
                        : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          className="gap-2"
          disabled={busy || invalid || changed.length === 0}
          onClick={() =>
            void onSave(changed.map((p) => ({ plan_id: p.id, pct: toNum(text[p.id]!) })))
          }
        >
          <Save className="size-4" /> Salvar tabela
        </Button>
        {invalid && <span className="text-xs text-red-700">Use números de 0 a 100.</span>}
      </div>
    </section>
  );
}
