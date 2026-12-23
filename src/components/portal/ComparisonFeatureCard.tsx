import { ArrowLeftRight, CheckCircle2, Lock } from "lucide-react";
import { SeePlansLink } from "@/components/portal/SeePlansLink";
import { useMyStoreFeatures } from "@/lib/myStorePlan";

/** Comparação de produtos: ativa no Venda+ (ou por liberação); nos outros planos, cadeado. */
export function ComparisonFeatureCard() {
  const features = useMyStoreFeatures();
  if (features.isPending) return null;
  const allowed = features.data?.comparison === true;
  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
          <ArrowLeftRight className="size-5" />
        </span>
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            Comparação de produtos
            {allowed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                <CheckCircle2 className="size-3" /> Ativa
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                <Lock className="size-3" /> Venda+
              </span>
            )}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {allowed
              ? "Na página de cada produto, o cliente compara com outro produto da loja lado a lado."
              : "O cliente compara dois produtos lado a lado na página do produto. Faz parte do plano Venda+. "}
            {!allowed && <SeePlansLink />}
          </p>
        </div>
      </div>
    </section>
  );
}
