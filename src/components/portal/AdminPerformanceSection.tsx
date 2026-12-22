import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/shop/states";
import { getSupabase } from "@/lib/supabase";
import {
  MANY_VIEWS,
  biggestDrop,
  canCompare,
  change,
  funnelSteps,
  percent,
  type StorePerformance,
} from "@/lib/storePerformance";

const PERIODS = [
  { days: 1, label: "Hoje", before: "a ontem até esta hora" },
  { days: 7, label: "7 dias", before: "aos 7 dias anteriores" },
  { days: 30, label: "30 dias", before: "aos 30 dias anteriores" },
] as const;

const SOURCE_LABEL: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  whatsapp: "WhatsApp",
  google: "Google",
  tiktok: "TikTok",
  direto: "Link direto",
  outro: "Outros sites",
  celular: "Celular",
  computador: "Computador",
};
const num = (n: number) => n.toLocaleString("pt-BR");

/** Visitas, funil, produtos e origem da loja. Vale para toda loja e todo template. */
export function AdminPerformanceSection() {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const q = useQuery({
    queryKey: ["admin", "performance", days],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("admin_store_performance", { p_days: days });
      if (error) throw new Error("Não foi possível carregar o desempenho da loja.");
      return data as StorePerformance;
    },
    staleTime: 60_000,
  });
  const period = PERIODS.find((p) => p.days === days)!;

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Desempenho</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Quem visitou a loja, o que abriu e onde parou. As visitas são anônimas e as suas não
            contam quando você está logado.
          </p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <Button
              key={p.days}
              size="sm"
              variant={p.days === days ? "default" : "outline"}
              aria-pressed={p.days === days}
              onClick={() => setDays(p.days)}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </section>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : (
        <Report data={q.data} before={period.before} />
      )}
    </div>
  );
}

function Report({ data, before }: { data: StorePerformance; before: string }) {
  const { current, previous } = data;
  const compare = canCompare(data);
  const steps = funnelSteps(current);
  const drop = biggestDrop(current);
  const cards = [
    { label: "Visitas", value: current.visits, old: previous.visits },
    { label: "Viram produtos", value: current.product_views, old: previous.product_views },
    { label: "Carrinhos", value: current.carts, old: previous.carts },
    { label: "Pedidos pagos", value: current.paid, old: previous.paid },
  ];
  return (
    <>
      {!data.since && (
        <p className="rounded-xl border bg-card p-4 text-sm">
          Ainda não há visitas medidas. Os números aparecem aqui assim que alguém abrir a loja.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => {
          const diff = compare ? change(c.value, c.old) : null;
          return (
            <div key={c.label} className="rounded-xl border bg-card p-4">
              <p className="text-sm text-muted-foreground">{c.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{num(c.value)}</p>
              {diff && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {diff} em relação {before}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border bg-card p-5 lg:col-span-2">
          <h3 className="font-semibold">Até onde as visitas chegam</h3>
          <ol className="mt-4 space-y-3">
            {steps.map((s) => (
              <Bar key={s.label} label={s.label} value={s.value} total={current.visits} />
            ))}
          </ol>
          {drop && (
            <p className="mt-4 text-sm text-muted-foreground">
              Maior perda: {drop.lost}% param entre “{drop.from}” e “{drop.to}”.
            </p>
          )}
        </section>
        <section className="space-y-5 rounded-xl border bg-card p-5">
          <Split title="De onde vieram" rows={data.sources} total={current.visits} />
          <Split title="Aparelho" rows={data.devices} total={current.visits} />
        </section>
      </div>

      <section className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">Produtos mais vistos</h3>
        {data.products.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum produto aberto no período.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Produto</th>
                  <th className="px-2 py-2 text-right font-medium">Visitas</th>
                  <th className="px-2 py-2 text-right font-medium">Carrinho</th>
                  <th className="py-2 pl-2 text-right font-medium">Vendidos</th>
                </tr>
              </thead>
              <tbody>
                {data.products.map((p) => (
                  <tr key={p.id} className="border-b last:border-0">
                    <td className="py-2.5 pr-3">
                      {p.name}
                      {p.views >= MANY_VIEWS && p.sold === 0 && (
                        <span className="block text-xs text-muted-foreground">
                          Muito visto e sem venda: confira preço, fotos e frete.
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{num(p.views)}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{num(p.carts)}</td>
                    <td className="py-2.5 pl-2 text-right tabular-nums">{num(p.sold)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data.since && (
        <p className="text-xs text-muted-foreground">
          Medição iniciada em {new Date(data.since).toLocaleDateString("pt-BR")}. Uma visita é uma
          aba aberta na loja. Pedidos pagos e vendidos vêm dos pedidos do site, pela data do pedido.
        </p>
      )}
    </>
  );
}

function Bar({ label, value, total }: { label: string; value: number; total: number }) {
  const pct = Math.min(100, percent(value, total));
  return (
    <li>
      <div className="flex justify-between gap-3 text-sm">
        <span>{label}</span>
        <span className="tabular-nums text-muted-foreground">
          <span className="font-medium text-foreground">{num(value)}</span> · {pct}%
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-secondary" aria-hidden>
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}

function Split({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { key: string; visits: number }[];
  total: number;
}) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Sem visitas no período.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {rows.map((r) => (
            <Bar key={r.key} label={SOURCE_LABEL[r.key] ?? r.key} value={r.visits} total={total} />
          ))}
        </ul>
      )}
    </div>
  );
}
