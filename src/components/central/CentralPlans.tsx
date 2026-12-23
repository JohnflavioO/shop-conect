import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabase } from "@/lib/supabase";
import { semiannualTotal, brl, PLANS_KEY, usePlans, type Plan } from "@/lib/plans";

export function CentralPlans() {
  const plans = usePlans();
  const [editing, setEditing] = useState<Plan | "new" | null>(null);

  return (
    <section className="rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 className="text-base font-bold">Planos</h2>
          <p className="text-sm text-muted-foreground">
            O que aparece para quem cria a loja na Shopconect. Plano inativo não aparece no
            cadastro, mas continua valendo para quem já assinou.
          </p>
        </div>
        <Button onClick={() => setEditing("new")} className="gap-2">
          <Plus className="size-4" /> Novo plano
        </Button>
      </div>
      {editing && (
        <PlanForm
          plan={editing === "new" ? null : editing}
          nextOrder={(plans.data?.length ?? 0) + 1}
          onDone={() => setEditing(null)}
        />
      )}
      {plans.isLoading && <p className="px-5 py-6 text-sm text-muted-foreground">Carregando…</p>}
      {plans.error && (
        <p className="px-5 py-6 text-sm text-destructive">{(plans.error as Error).message}</p>
      )}
      {plans.data && plans.data.length === 0 && !editing && (
        <p className="px-5 py-6 text-sm text-muted-foreground">
          Nenhum plano ainda. Crie o primeiro para liberar o cadastro de lojas.
        </p>
      )}
      <ul className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
        {plans.data?.map((plan) => (
          <li
            key={plan.id}
            className={`rounded-lg border p-4 ${plan.is_active ? "bg-card" : "bg-secondary/60 opacity-75"}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{plan.name}</p>
                <p className="text-xl font-bold text-emerald-700">
                  {brl(plan.price_monthly)}
                  <span className="text-xs font-medium text-muted-foreground">/mês</span>
                </p>
              </div>
              <button
                onClick={() => setEditing(plan)}
                className="text-slate-400 hover:text-slate-700"
                aria-label={`Editar ${plan.name}`}
              >
                <Pencil className="size-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {plan.max_products ? `Até ${plan.max_products} produtos` : "Produtos ilimitados"} ·{" "}
              {plan.trial_days > 0 ? `${plan.trial_days} dias de teste` : "sem teste"}
              {!plan.is_active && " · inativo"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Templates: {plan.allow_templates ? "escolha livre" : "padrão"} · Clube de pontos:{" "}
              {plan.allow_loyalty ? "incluído" : "não incluído"} · Comparação de produtos:{" "}
              {plan.allow_comparison ? "incluída" : "não incluída"} · Financeiro:{" "}
              {plan.allow_finance ? "incluído" : "não incluído"} · E-mail de carrinho:{" "}
              {plan.allow_cart_email ? "incluído" : "não incluído"} · Desempenho:{" "}
              {plan.allow_full_performance ? "completo" : "básico"} · Suporte:{" "}
              {[plan.support_ai && "IA", plan.support_human_chat && "humano no chat"]
                .filter(Boolean)
                .join(" e ") || "e-mail"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {plan.setup_fee > 0
                ? `Implantação opcional: ${brl(plan.setup_fee)} (única)`
                : "Sem implantação"}{" "}
              ·{" "}
              {plan.semiannual_discount_pct > 0
                ? `Semestral: ${plan.semiannual_discount_pct}% off (${brl(semiannualTotal(plan))} a cada 6 meses)`
                : "Sem semestral"}{" "}
              ·{" "}
              {plan.pagarme_plan_id &&
              (!plan.semiannual_discount_pct || plan.pagarme_plan_semiannual_id) ? (
                <span className="font-semibold text-emerald-700">na Stone</span>
              ) : (
                <span className="font-semibold text-amber-700">falta publicar na Stone</span>
              )}
            </p>
            {plan.description && <p className="mt-2 text-sm text-slate-600">{plan.description}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PlanForm({
  plan,
  nextOrder,
  onDone,
}: {
  plan: Plan | null;
  nextOrder: number;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(plan?.name ?? "");
  const [price, setPrice] = useState(plan ? String(plan.price_monthly).replace(".", ",") : "");
  const [maxProducts, setMaxProducts] = useState(
    plan?.max_products ? String(plan.max_products) : "",
  );
  const [trialDays, setTrialDays] = useState(String(plan?.trial_days ?? 14));
  const [setupFee, setSetupFee] = useState(String(plan?.setup_fee ?? 149).replace(".", ","));
  const [semiannual, setSemiannual] = useState(String(plan?.semiannual_discount_pct ?? 0));
  const [description, setDescription] = useState(plan?.description ?? "");
  const [active, setActive] = useState(plan?.is_active ?? true);
  const [allowTemplates, setAllowTemplates] = useState(plan?.allow_templates ?? false);
  const [allowLoyalty, setAllowLoyalty] = useState(plan?.allow_loyalty ?? false);
  const [allowComparison, setAllowComparison] = useState(plan?.allow_comparison ?? false);
  const [allowFinance, setAllowFinance] = useState(plan?.allow_finance ?? false);
  const [allowCartEmail, setAllowCartEmail] = useState(plan?.allow_cart_email ?? false);
  const [allowFullPerformance, setAllowFullPerformance] = useState(
    plan?.allow_full_performance ?? false,
  );
  const [supportAi, setSupportAi] = useState(plan?.support_ai ?? true);
  const [supportHuman, setSupportHuman] = useState(plan?.support_human_chat ?? false);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const priceValue = Number(price.replace(/\./g, "").replace(",", "."));
    const max = maxProducts.trim() ? Number(maxProducts) : null;
    const trial = Number(trialDays);
    const fee = setupFee.trim() ? Number(setupFee.replace(/\./g, "").replace(",", ".")) : 0;
    if (name.trim().length < 2) return void toast.error("Informe o nome do plano.");
    if (!Number.isFinite(priceValue) || priceValue < 0)
      return void toast.error("Informe o preço mensal (ex.: 49,90).");
    if (max !== null && (!Number.isInteger(max) || max < 1))
      return void toast.error("Limite de produtos: número inteiro maior que zero, ou vazio.");
    if (!Number.isInteger(trial) || trial < 0 || trial > 90)
      return void toast.error("Dias de teste: de 0 a 90.");
    if (!Number.isFinite(fee) || fee < 0)
      return void toast.error("Taxa de implantação: valor em reais (ex.: 149,00) ou 0.");
    const pct = semiannual.trim() ? Number(semiannual) : 0;
    if (!Number.isInteger(pct) || pct < 0 || pct > 90)
      return void toast.error("Desconto do semestral: de 0 a 90 (%).");
    setSaving(true);
    const row = {
      name: name.trim(),
      price_monthly: priceValue,
      max_products: max,
      trial_days: trial,
      description: description.trim(),
      is_active: active,
      setup_fee: fee,
      allow_templates: allowTemplates,
      allow_loyalty: allowLoyalty,
      allow_comparison: allowComparison,
      allow_finance: allowFinance,
      allow_cart_email: allowCartEmail,
      allow_full_performance: allowFullPerformance,
      support_ai: supportAi,
      support_human_chat: supportHuman,
      semiannual_discount_pct: pct,
      // Preço novo: o plano precisa ser publicado de novo na Stone (quem já assinou fica no antigo).
      ...(plan && plan.price_monthly !== priceValue ? { pagarme_plan_id: null } : {}),
      // Preço ou desconto novo: o semestral também é publicado de novo.
      ...(plan && (plan.price_monthly !== priceValue || plan.semiannual_discount_pct !== pct)
        ? { pagarme_plan_semiannual_id: null }
        : {}),
    };
    const sb = getSupabase().from("plans");
    const { error } = plan
      ? await sb.update(row).eq("id", plan.id)
      : await sb.insert({ ...row, sort_order: nextOrder });
    setSaving(false);
    if (error) return void toast.error(error.message);
    toast.success(plan ? "Plano atualizado." : "Plano criado.");
    await qc.invalidateQueries({ queryKey: PLANS_KEY });
    onDone();
  };

  return (
    <form
      onSubmit={submit}
      className="grid gap-4 border-b bg-secondary/50 px-5 py-5 md:grid-cols-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor="plan-name">Nome</Label>
        <Input
          id="plan-name"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Essencial"
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="plan-price">Preço por mês (R$)</Label>
        <Input
          id="plan-price"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="49,90"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="plan-max">Limite de produtos</Label>
        <Input
          id="plan-max"
          inputMode="numeric"
          value={maxProducts}
          onChange={(e) => setMaxProducts(e.target.value.replace(/\D/g, ""))}
          placeholder="vazio = ilimitado"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="plan-trial">Dias de teste grátis</Label>
        <Input
          id="plan-trial"
          inputMode="numeric"
          value={trialDays}
          onChange={(e) => setTrialDays(e.target.value.replace(/\D/g, ""))}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="plan-setup">Taxa de implantação (R$)</Label>
        <Input
          id="plan-setup"
          inputMode="decimal"
          value={setupFee}
          onChange={(e) => setSetupFee(e.target.value)}
          placeholder="0 = sem implantação"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="plan-semiannual">Desconto do semestral (%)</Label>
        <Input
          id="plan-semiannual"
          inputMode="numeric"
          value={semiannual}
          onChange={(e) => setSemiannual(e.target.value.replace(/\D/g, ""))}
          placeholder="0 = sem semestral"
        />
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <Label htmlFor="plan-description">Descrição curta (aparece no cadastro)</Label>
        <Input
          id="plan-description"
          value={description}
          maxLength={300}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ex.: Para quem está começando a vender online."
        />
      </div>
      <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
        Ativo no cadastro
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={allowTemplates}
          onChange={(e) => setAllowTemplates(e.target.checked)}
        />
        Lojista escolhe o template da vitrine
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={allowLoyalty}
          onChange={(e) => setAllowLoyalty(e.target.checked)}
        />
        Inclui o Clube de pontos
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={allowComparison}
          onChange={(e) => setAllowComparison(e.target.checked)}
        />
        Comparação de produtos
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={allowFinance}
          onChange={(e) => setAllowFinance(e.target.checked)}
        />
        Financeiro (vendas no balcão, clientes, custo e margem)
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={allowCartEmail}
          onChange={(e) => setAllowCartEmail(e.target.checked)}
        />
        E-mail automático de carrinho abandonado
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={allowFullPerformance}
          onChange={(e) => setAllowFullPerformance(e.target.checked)}
        />
        Desempenho completo (campanhas, cidades, cliques, buscas e visitas)
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={supportAi}
          onChange={(e) => setSupportAi(e.target.checked)}
        />
        Suporte com IA no chat
      </label>
      <label className="flex items-center gap-2 text-sm font-medium md:col-span-2">
        <input
          type="checkbox"
          checked={supportHuman}
          onChange={(e) => setSupportHuman(e.target.checked)}
        />
        Suporte humano no chat
      </label>
      <div className="flex gap-2 md:col-span-4">
        <Button type="submit" disabled={saving}>
          {saving ? "Salvando…" : plan ? "Salvar plano" : "Criar plano"}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
