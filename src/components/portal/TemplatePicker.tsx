import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Crown, LayoutTemplate, Lock } from "lucide-react";
import { toast } from "sonner";
import { SeePlansLink } from "@/components/portal/SeePlansLink";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { MY_FEATURES_KEY, useMyStoreFeatures, type Template } from "@/lib/myStorePlan";
import { STORE_IDENTITY_KEY } from "@/services/storeIdentity";

const OPTIONS: { id: Template; name: string; text: string }[] = [
  {
    id: "classico",
    name: "Clássico",
    text: "Busca grande no topo, banner de ponta a ponta e 4 produtos por linha.",
  },
  {
    id: "moderno",
    name: "Moderno",
    text: "Logo no centro, banner em caixa arredondada, categorias em pílulas e vitrines largas.",
  },
  {
    id: "minimalista",
    name: "Minimalista",
    text: "Cabeçalho fino, banner editorial com margens, fotos grandes e muito espaço em branco.",
  },
];

/** Miniatura do template: o desenho da página inicial de cada um. */
function Thumb({ id }: { id: Template }) {
  const bar = "rounded-sm bg-slate-300";
  if (id === "moderno")
    return (
      <div className="flex aspect-[4/3] flex-col gap-1.5 overflow-hidden rounded-md border bg-white p-2">
        <div className="h-1.5 rounded-sm bg-emerald-500" />
        <div className="flex flex-col items-center gap-1">
          <span className="h-1.5 w-8 rounded bg-[#374151]" />
          <span className="flex gap-1">
            <span className="h-1 w-3 rounded-full bg-slate-300" />
            <span className="h-1 w-3 rounded-full bg-slate-300" />
            <span className="h-1 w-3 rounded-full bg-slate-300" />
          </span>
        </div>
        <div className="grid h-8 grid-cols-2 overflow-hidden rounded-lg bg-slate-100">
          <span className="m-1.5 h-1.5 w-2/3 rounded bg-slate-400" />
          <span className="bg-slate-300" />
        </div>
        <div className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-1.5 w-5 rounded-full border border-slate-300" />
          ))}
        </div>
        <div className="grid flex-1 grid-cols-3 gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="rounded-md bg-slate-100 shadow-sm" />
          ))}
        </div>
      </div>
    );
  if (id === "minimalista")
    return (
      <div className="flex aspect-[4/3] flex-col gap-1.5 overflow-hidden rounded-md border bg-white p-2">
        <div className="flex items-center justify-between border-b pb-1">
          <span className="h-1.5 w-5 rounded bg-[#374151]" />
          <span className="flex gap-1">
            <span className={`h-1 w-3 ${bar}`} />
            <span className={`h-1 w-3 ${bar}`} />
          </span>
          <span className="h-1.5 w-2 rounded bg-[#374151]" />
        </div>
        <div className="mx-2 h-7 bg-slate-200" />
        <div className="flex flex-col items-center gap-0.5">
          <span className="h-1.5 w-12 rounded bg-slate-400" />
          <span className="h-px w-6 bg-[#374151]" />
        </div>
        <div className="mx-2 grid flex-1 grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <span key={i} className="bg-slate-100" />
          ))}
        </div>
      </div>
    );
  return (
    <div className="flex aspect-[4/3] flex-col gap-1.5 overflow-hidden rounded-md border bg-white p-2">
      <div className="h-1.5 rounded-sm bg-[#1f2937]" />
      <div className="flex items-center gap-1 bg-amber-100 px-1 py-1">
        <span className="h-1.5 w-5 rounded bg-[#374151]" />
        <span className="h-2 flex-1 rounded border border-slate-400 bg-white" />
      </div>
      <div className="-mx-2 h-8 bg-amber-50" />
      <div className="flex justify-center gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-3 rounded-full bg-amber-100" />
        ))}
      </div>
      <div className="grid flex-1 grid-cols-4 gap-1">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="rounded border bg-white" />
        ))}
      </div>
    </div>
  );
}

/** Escolha do template da vitrine: livre no plano Venda+; nos outros planos, o Clássico. */
export function TemplatePicker() {
  const qc = useQueryClient();
  const features = useMyStoreFeatures();
  const [saving, setSaving] = useState<Template | null>(null);
  const f = features.data;
  const allowed = f?.templates === true;
  const active = allowed ? (f?.chosen ?? "classico") : "classico";

  const choose = async (id: Template) => {
    setSaving(id);
    const { error } = await getSupabase().rpc("set_my_store_template", { p_template: id });
    setSaving(null);
    if (error) return void toast.error(error.message);
    toast.success("Template aplicado na loja.");
    await Promise.all([
      qc.invalidateQueries({ queryKey: MY_FEATURES_KEY }),
      qc.invalidateQueries({ queryKey: STORE_IDENTITY_KEY }),
    ]);
  };

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
          <LayoutTemplate className="size-5" />
        </span>
        <div>
          <h3 className="font-semibold">Template da loja</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {allowed
              ? "Escolha o visual da vitrine. Produtos, banners e cores continuam os mesmos."
              : "Seu plano usa o template Clássico. A troca de template faz parte do plano Venda+."}
          </p>
        </div>
      </div>
      {!allowed && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border-2 border-emerald-500 bg-emerald-50 p-4 sm:flex-row sm:items-center">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
            <Crown className="size-5" />
          </span>
          <div className="text-sm text-emerald-950">
            <p className="text-base font-bold">
              Templates Moderno e Minimalista são exclusivos do plano Venda+
            </p>
            <p className="mt-1">
              O Venda+ também tem mais produtos, Clube de pontos, comparação de produtos,
              Financeiro, e-mail de carrinho abandonado e Desempenho completo. <SeePlansLink />
            </p>
          </div>
        </div>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {OPTIONS.map((o) => {
          const isActive = active === o.id;
          const locked = !allowed && o.id !== "classico";
          return (
            <div
              key={o.id}
              className={`flex flex-col gap-2 rounded-lg border-2 p-3 ${isActive ? "border-emerald-500 bg-emerald-50/50" : "border-border"}`}
            >
              <div className="relative">
                <Thumb id={o.id} />
                {locked && (
                  <div className="absolute inset-0 grid place-items-center rounded-md bg-[#0b1220]/45">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shadow">
                      <Lock className="size-3.5" /> Exclusivo Venda+
                    </span>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{o.name}</p>
                {isActive && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <Check className="size-3.5" /> Em uso
                  </span>
                )}
                {locked && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">
                    <Lock className="size-3" /> Venda+
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">{o.text}</p>
              {allowed && !isActive && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving !== null}
                  onClick={() => void choose(o.id)}
                >
                  {saving === o.id ? "Aplicando…" : "Usar este"}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
