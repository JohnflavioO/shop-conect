import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { ShareLinksCard } from "@/components/portal/ShareLinksCard";
import { Button } from "@/components/ui/button";
import { ErrorState, LoadingState } from "@/components/shop/states";
import { getSupabase } from "@/lib/supabase";
import { SOURCE_LABEL, visitResult, type StoreInsights } from "@/lib/storePerformance";

const num = (n: number) => n.toLocaleString("pt-BR");
const label = (key: string) => SOURCE_LABEL[key] ?? key;

/** Código do banco para loja sem o Desempenho completo (Venda+ ou liberação na Central). */
const LOCKED = "SC001";

/** Desempenho completo: origem detalhada, cliques, buscas, últimas visitas e links para divulgar. */
export function PerformanceInsights({ days }: { days: number }) {
  const q = useQuery({
    queryKey: ["admin", "performance-insights", days],
    queryFn: async (): Promise<StoreInsights | null> => {
      const { data, error } = await getSupabase().rpc("admin_store_insights", { p_days: days });
      if (error?.code === LOCKED) return null;
      if (error) throw new Error("Não foi possível carregar os cliques e as origens.");
      return data as StoreInsights;
    },
    staleTime: 60_000,
  });
  if (q.isPending) return <LoadingState />;
  if (q.isError)
    return (
      <>
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        <ShareLinksCard />
      </>
    );
  if (!q.data) return <LockedCard />;
  const d = q.data;
  const origin = ["Visitas", "Carrinhos"];
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-3">
        <List
          title="Origem que vira carrinho"
          head={origin}
          rows={d.origins.map((o) => [label(o.name), num(o.visits), num(o.carts)])}
          empty="Sem visitas no período."
        />
        <List
          title="Campanhas"
          head={origin}
          rows={d.campaigns.map((c) => [
            <Two key="n" main={c.name} sub={label(c.source)} />,
            num(c.visits),
            num(c.carts),
          ])}
          empty="Nenhuma visita por link de campanha. Crie os links no fim desta página."
        />
        <List
          title="Cidades"
          head={origin}
          rows={d.places.map((p) => [p.name, num(p.visits), num(p.carts)])}
          empty="Sem cidade identificada no período."
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <List
          title="Clicaram em banner ou WhatsApp"
          head={["Visitas"]}
          rows={[
            ["Botão do WhatsApp", num(d.whatsapp)],
            ...d.banners.map((b) => [<Two key="n" main={b.name} sub="Banner" />, num(b.clicks)]),
          ]}
          empty=""
        />
        <List
          title="Categorias abertas"
          head={["Visitas"]}
          rows={d.categories.map((c) => [c.name, num(c.clicks)])}
          empty="Nenhuma categoria aberta no período."
        />
        <List
          title="O que buscaram"
          head={["Visitas"]}
          rows={d.searches.map((s) => [
            <Two key="n" main={s.name} sub={s.found ? "" : "Nenhum produto encontrado"} />,
            num(s.clicks),
          ])}
          empty="Nenhuma busca no período."
        />
      </div>
      <section className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">Últimas visitas</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          O caminho de cada visita. A cidade é aproximada e a pessoa não é identificada.
        </p>
        {d.recent.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Sem visitas no período.</p>
        ) : (
          <ul className="mt-3 divide-y">
            {d.recent.map((v, i) => (
              <li key={`${v.at}-${i}`} className="py-3 text-sm">
                <div className="flex flex-wrap justify-between gap-x-4">
                  <p className="font-medium">{visitResult(v)}</p>
                  <time dateTime={v.at} className="text-muted-foreground">
                    {new Date(v.at).toLocaleString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
                <p className="text-muted-foreground">
                  {[
                    v.referrer ?? label(v.source),
                    v.campaign && `campanha ${v.campaign}`,
                    v.place,
                    label(v.device),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {v.products.length > 0 && <p className="mt-1">Viu: {v.products.join(", ")}</p>}
                {v.searches.length > 0 && <p className="mt-1">Buscou: {v.searches.join(", ")}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <ShareLinksCard />
    </>
  );
}

function LockedCard() {
  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="max-w-2xl">
        <h3 className="flex items-center gap-2 font-semibold">
          <Lock className="size-4" aria-hidden /> Desempenho completo no plano Venda+
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Veja de qual campanha e cidade vêm as visitas, os banners e categorias clicados, o que os
          clientes buscaram, o caminho das últimas visitas e crie links para divulgar.
        </p>
      </div>
      <Button asChild className="shrink-0">
        <Link to="/admin/$secao" params={{ secao: "plano" }}>
          Ver planos
        </Link>
      </Button>
    </section>
  );
}

function Two({ main, sub }: { main: string; sub: string }) {
  return (
    <>
      {main}
      {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
    </>
  );
}

function List({
  title,
  head,
  rows,
  empty,
}: {
  title: string;
  head: string[];
  rows: ReactNode[][];
  empty: string;
}) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <h3 className="font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <table className="mt-2 w-full text-sm">
          <thead className="text-muted-foreground">
            <tr>
              <th className="sr-only">{title}</th>
              {head.map((h) => (
                <th key={h} className="py-1.5 pl-3 text-right text-xs font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((cells, i) => (
              <tr key={i} className="border-t">
                {cells.map((c, j) => (
                  <td
                    key={j}
                    className={
                      j === 0
                        ? "break-words py-2 [overflow-wrap:anywhere]"
                        : "py-2 pl-3 text-right align-top tabular-nums"
                    }
                  >
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
