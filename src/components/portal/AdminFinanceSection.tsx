import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileUp, Lock, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";
import { SeePlansLink } from "@/components/portal/SeePlansLink";
import { useMyStoreFeatures } from "@/lib/myStorePlan";
import { costsToCsv, marginOf, readCostSheet, type CostSheetResult } from "@/lib/costSheet";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";
import { formatPrice } from "@/services/catalog";
import { ErrorState, LoadingState } from "@/components/shop/states";
import { FinanceCustomers } from "@/components/portal/FinanceCustomers";
import { FinanceSales } from "@/components/portal/FinanceSales";

const KEY = ["finance", "costs"] as const;
const MIN_MARGIN_KEY = "shopconect:margem-minima";

type Row = {
  id: string;
  name: string;
  sku: string | null;
  category: string;
  price: number | null;
  promo: number | null;
  cost: number | null;
};

async function loadFinance(): Promise<Row[]> {
  const sb = getSupabase();
  const store = await adminStoreId();
  const [products, costs, promos] = await Promise.all([
    createSupabaseCatalog().listAdmin(),
    sb.from("product_costs").select("product_id,cost"),
    sb.rpc("storefront_promotion_prices", { p_store: store }),
  ]);
  if (costs.error) throw new Error("Não foi possível carregar os custos.");
  const costOf = new Map(
    ((costs.data ?? []) as { product_id: string; cost: string | number }[]).map((c) => [
      c.product_id,
      Number(c.cost),
    ]),
  );
  const promoOf = new Map(
    (
      (promos.error ? [] : (promos.data ?? [])) as { product_id: string; promo_price: string }[]
    ).map((p) => [p.product_id, Number(p.promo_price)]),
  );
  return products.map((p) => ({
    id: p.slug,
    name: p.name,
    sku: p.sku,
    category: p.category,
    price: p.customerPrice,
    promo: promoOf.get(p.slug) ?? null,
    cost: costOf.get(p.slug) ?? null,
  }));
}

const money = (v: number | null) => (v == null ? "—" : formatPrice(v, "BRL"));

/** Financeiro: custo, lucro e margem de cada produto, com importação por planilha. */
export function AdminFinanceSection() {
  const features = useMyStoreFeatures();
  if (features.isPending) return <LoadingState />;
  if (!features.data?.finance)
    return (
      <div className="rounded-xl border bg-card p-6 text-sm">
        <p className="flex items-center gap-2 font-semibold">
          <Lock className="size-4" /> Financeiro não liberado
        </p>
        <p className="mt-1 text-muted-foreground">
          O Financeiro (vendas no balcão, orçamentos, custo e margem) faz parte do plano Venda+.{" "}
          <SeePlansLink />
        </p>
      </div>
    );
  return <FinanceTabs />;
}

const TABS = [
  { key: "vendas", label: "Vendas" },
  { key: "clientes", label: "Clientes" },
  { key: "custos", label: "Custos e margem" },
] as const;

function FinanceTabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("vendas");
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div role="tablist" aria-label="Financeiro" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${tab === t.key ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "vendas" ? (
        <FinanceSales />
      ) : tab === "clientes" ? (
        <FinanceCustomers />
      ) : (
        <FinanceBody />
      )}
    </div>
  );
}

function FinanceBody() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: loadFinance });
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [minMargin, setMinMargin] = useState(() => {
    const saved = typeof window === "undefined" ? null : localStorage.getItem(MIN_MARGIN_KEY);
    return saved && Number.isFinite(Number(saved)) ? Number(saved) : 30;
  });

  const rows = q.data ?? [];
  const withMargin = rows.map((r) => {
    const effective = r.promo ?? r.price;
    const m = marginOf(effective, r.cost);
    const level = !m ? "none" : m.profit < 0 ? "loss" : m.pct < minMargin ? "low" : "ok";
    return { ...r, effective, m, level };
  });
  const categories = [...new Set(rows.map((r) => r.category).filter(Boolean))].sort();
  const term = search.trim().toLowerCase();
  const shown = withMargin.filter(
    (r) =>
      (!term ||
        r.name.toLowerCase().includes(term) ||
        (r.sku ?? "").toLowerCase().includes(term)) &&
      (!category || r.category === category) &&
      (!onlyAlerts || r.level === "loss" || r.level === "low"),
  );
  const costed = withMargin.filter((r) => r.m);
  const avg = costed.length
    ? Math.round((costed.reduce((s, r) => s + r.m!.pct, 0) / costed.length) * 10) / 10
    : null;

  const saveCost = useMutation({
    mutationFn: async ({ id, value }: { id: string; value: number | null }) => {
      const sb = getSupabase();
      const { error } =
        value == null
          ? await sb.from("product_costs").delete().eq("product_id", id)
          : await sb
              .from("product_costs")
              .upsert({ product_id: id, cost: value, updated_at: new Date().toISOString() });
      if (error) throw new Error("Não foi possível salvar o custo.");
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
    onError: (e) => toast.error(e.message),
  });

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([costsToCsv(rows.map((r) => ({ ...r, price: r.price })))], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `custos-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (q.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <section className="rounded-xl border bg-card p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Custos e margem</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Informe o preço de custo de cada produto para ver o lucro e a margem. Só você vê esses
          valores; eles nunca aparecem na loja. Com promoção ativa, a margem usa o preço da
          promoção.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <Stat label="Produtos com custo" value={`${costed.length} de ${rows.length}`} />
          <Stat
            label="Margem média"
            value={avg == null ? "—" : `${String(avg).replace(".", ",")}%`}
          />
          <Stat
            label="Vendidos abaixo do custo"
            value={String(withMargin.filter((r) => r.level === "loss").length)}
            tone="loss"
          />
          <Stat
            label={`Margem abaixo de ${minMargin}%`}
            value={String(withMargin.filter((r) => r.level === "low").length)}
            tone="low"
          />
        </div>
      </section>

      <ImportCard rows={rows} onDownload={download} />

      <section className="rounded-xl border bg-card p-5 sm:p-7">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <label className="relative flex-1 text-sm">
            <span className="sr-only">Buscar produto</span>
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou SKU"
              className="pl-9"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Categoria</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">Todas</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-muted-foreground">Margem mínima (%)</span>
            <Input
              type="number"
              min={0}
              max={100}
              value={minMargin}
              onChange={(e) => {
                const v = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                setMinMargin(v);
                localStorage.setItem(MIN_MARGIN_KEY, String(v));
              }}
              className="w-28"
            />
          </label>
          <label className="flex h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={onlyAlerts}
              onChange={(e) => setOnlyAlerts(e.target.checked)}
            />
            Só com alerta
          </label>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Produto</th>
                <th className="py-2 pr-3 font-medium">Custo (R$)</th>
                <th className="py-2 pr-3 font-medium">Preço de venda</th>
                <th className="py-2 pr-3 font-medium">Lucro</th>
                <th className="py-2 font-medium">Margem</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="py-2 pr-3">
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[r.sku && `SKU ${r.sku}`, r.category].filter(Boolean).join(" · ")}
                    </p>
                  </td>
                  <td className="py-2 pr-3">
                    <CostInput
                      key={`${r.id}-${r.cost}`}
                      label={`Custo de ${r.name}`}
                      initial={r.cost}
                      onSave={(value) => saveCost.mutate({ id: r.id, value })}
                    />
                  </td>
                  <td className="py-2 pr-3">
                    {r.promo != null ? (
                      <>
                        <s className="mr-1 text-xs text-muted-foreground">{money(r.price)}</s>
                        {money(r.promo)}
                        <span className="ml-1 text-xs text-muted-foreground">(promoção)</span>
                      </>
                    ) : (
                      money(r.price)
                    )}
                  </td>
                  <td
                    className={`py-2 pr-3 ${r.level === "loss" ? "font-semibold text-red-700" : ""}`}
                  >
                    {r.m ? money(r.m.profit) : "—"}
                  </td>
                  <td className="py-2">
                    {r.m ? (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          r.level === "loss"
                            ? "bg-red-100 text-red-800"
                            : r.level === "low"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {String(r.m.pct).replace(".", ",")}%
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">sem custo</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nenhum produto encontrado.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "loss" | "low" }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold ${tone === "loss" && value !== "0" ? "text-red-700" : tone === "low" && value !== "0" ? "text-amber-700" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

/** Custo editável: salva ao sair do campo ou com Enter; vazio apaga o custo. */
function CostInput({
  label,
  initial,
  onSave,
}: {
  label: string;
  initial: number | null;
  onSave: (value: number | null) => void;
}) {
  const [text, setText] = useState(initial == null ? "" : String(initial).replace(".", ","));
  const commit = () => {
    const clean = text.replace(/R\$|\s/g, "");
    const value = clean === "" ? null : Number(clean.replace(/\./g, "").replace(",", "."));
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 1_000_000)) {
      toast.error("Custo inválido. Use um valor como 25,90.");
      return;
    }
    if (value !== initial) onSave(value === null ? null : Math.round(value * 100) / 100);
  };
  return (
    <Input
      aria-label={label}
      inputMode="decimal"
      value={text}
      placeholder="0,00"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="w-28"
    />
  );
}

/** Planilha: baixar a atual, importar com prévia e confirmar (tudo ou nada). */
function ImportCard({ rows, onDownload }: { rows: Row[]; onDownload: () => void }) {
  const qc = useQueryClient();
  const [sheet, setSheet] = useState<CostSheetResult | null>(null);
  const [error, setError] = useState("");
  const [updatePrice, setUpdatePrice] = useState(false);
  const bySku = useMemo(
    () => new Map(rows.filter((r) => r.sku).map((r) => [r.sku!.trim().toUpperCase(), r])),
    [rows],
  );

  const importSheet = useMutation({
    mutationFn: async () => {
      const { data, error } = await getSupabase().rpc("admin_import_costs", {
        p_rows: sheet!.rows.map((r) => ({
          line: r.line,
          sku: r.sku,
          cost: r.cost == null ? "" : String(r.cost),
          price: r.price == null ? "" : String(r.price),
        })),
        p_update_price: updatePrice,
      });
      if (error) throw new Error(error.message);
      return Number(data);
    },
    onSuccess: (n) => {
      toast.success(`${n} produto(s) atualizado(s).`);
      setSheet(null);
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  const onFile = async (file: File | undefined) => {
    setError("");
    setSheet(null);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setError("A planilha deve ter no máximo 2 MB.");
    const result = readCostSheet(await file.text(), new Set(bySku.keys()));
    if ("error" in result) return setError(result.error);
    setSheet(result);
  };

  return (
    <section className="rounded-xl border bg-card p-5 sm:p-7">
      <h3 className="font-semibold">Planilha</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Baixe a planilha da loja, preencha o custo no Excel e salve como CSV. Na importação, o
        produto é encontrado pelo SKU.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onDownload}>
          <Download className="size-4" /> Baixar planilha atual
        </Button>
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90">
          <FileUp className="size-4" /> Importar planilha (CSV)
          <input
            type="file"
            accept=".csv,.txt,text/csv"
            className="sr-only"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {sheet && (
        <div className="mt-4 space-y-3 rounded-lg border p-4 text-sm">
          <p className="font-semibold">
            Prévia: {sheet.rows.length} produto(s) para atualizar
            {sheet.issues.length > 0 &&
              `, ${sheet.issues.length} linha(s) com problema (ficam de fora)`}
          </p>
          {sheet.issues.length > 0 && (
            <ul className="max-h-32 list-disc overflow-y-auto pl-5 text-amber-800">
              {sheet.issues.map((i) => (
                <li key={i.line}>
                  Linha {i.line}: {i.message}
                </li>
              ))}
            </ul>
          )}
          {sheet.rows.length > 0 && (
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="py-1 pr-2 font-medium">SKU</th>
                    <th className="py-1 pr-2 font-medium">Produto</th>
                    <th className="py-1 pr-2 font-medium">Custo</th>
                    <th className="py-1 font-medium">Preço de venda</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((r) => {
                    const current = bySku.get(r.sku.toUpperCase());
                    return (
                      <tr key={r.line} className="border-t">
                        <td className="py-1 pr-2">{r.sku}</td>
                        <td className="py-1 pr-2">{current?.name}</td>
                        <td className="py-1 pr-2">
                          {r.cost == null
                            ? "sem mudança"
                            : `${money(current?.cost ?? null)} → ${money(r.cost)}`}
                        </td>
                        <td className="py-1">
                          {r.price == null || !updatePrice
                            ? "sem mudança"
                            : `${money(current?.price ?? null)} → ${money(r.price)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={updatePrice}
              onChange={(e) => setUpdatePrice(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Atualizar também o <strong>preço de venda</strong> na loja. Desmarcado, só o custo
              muda.
            </span>
          </label>
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={sheet.rows.length === 0 || importSheet.isPending}
              onClick={() => importSheet.mutate()}
            >
              {importSheet.isPending ? "Importando…" : "Confirmar importação"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setSheet(null)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
