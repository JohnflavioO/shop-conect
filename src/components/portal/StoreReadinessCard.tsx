import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Circle } from "lucide-react";
import { adminStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";
import { readinessDone, readinessSteps } from "@/lib/storeReadiness";

async function authed<T>(path: string): Promise<T | null> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const r = await fetch(path, {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
  });
  if (!r.ok) return null;
  return (await r.json()) as T;
}

/** Checklist da Visão geral: some quando os quatro passos estão feitos. */
export function StoreReadinessCard({ publishedProducts }: { publishedProducts: number | null }) {
  const payment = useQuery({
    queryKey: ["admin", "readiness", "payment"],
    queryFn: () => authed<{ canSell?: boolean }>("/api/admin/payment-settings"),
    staleTime: 60_000,
  });
  const shipping = useQuery({
    queryKey: ["admin", "readiness", "shipping"],
    queryFn: () => authed<{ missing?: string[] }>("/api/admin/entregas"),
    staleTime: 60_000,
  });
  const contact = useQuery({
    queryKey: ["admin", "readiness", "whatsapp"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("storefront_contact")
        .select("whatsapp")
        .eq("store_id", await adminStoreId())
        .maybeSingle();
      if (error) return null;
      return (data?.whatsapp as string | null | undefined) ?? null;
    },
    staleTime: 60_000,
  });

  // Só decide depois de tudo carregado; antes, os passos ainda desconhecidos pareciam pendentes
  // e o cartão aparecia por um instante e sumia.
  if (payment.isPending || shipping.isPending || contact.isPending || publishedProducts === null)
    return null;

  const steps = readinessSteps({
    canSell: payment.data ? payment.data.canSell === true : null,
    shippingMissing: shipping.data ? (shipping.data.missing ?? []) : null,
    publishedProducts,
    whatsapp: contact.isSuccess ? contact.data : undefined,
  });
  const done = readinessDone(steps);
  if (done === steps.length) return null;

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-sidebar-primary">
            Primeiros passos
          </p>
          <h2 className="mt-1 text-lg font-bold tracking-tight">
            Deixe sua loja pronta para vender
          </h2>
        </div>
        <p className="text-sm font-semibold tabular-nums text-muted-foreground">
          {done} de {steps.length} feitos
        </p>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-sidebar-primary transition-all"
          style={{ width: `${(done / steps.length) * 100}%` }}
        />
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.key}>
            <Link
              to={s.to}
              className="flex items-start gap-3 rounded-xl border p-3 transition hover:border-sidebar-primary hover:bg-muted/40"
            >
              {s.done ? (
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-sm font-semibold ${s.done ? "text-muted-foreground line-through" : ""}`}
                >
                  {s.label}
                </span>
                {!s.done && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">{s.hint}</span>
                )}
              </span>
              {!s.done && <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
