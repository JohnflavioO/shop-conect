import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileDown, Plus, Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState } from "@/components/shop/states";
import { CustomerForm } from "@/components/portal/FinanceCustomers";
import { adminStoreId, BEWE_STORE_ID } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";
import { useMyStorePlan } from "@/lib/myStorePlan";
import {
  PAYMENT_LABEL,
  STATUS_LABEL,
  formatDocument,
  paymentText,
  receiptHtml,
  saleNumber,
  saleProfit,
  salesToCsv,
  type PaymentMethod,
  type ReceiptOptions,
  type Sale,
  type SaleStatus,
} from "@/lib/manualSales";
import { formatPrice } from "@/services/catalog";
import { createSupabaseCatalog } from "@/services/supabaseCatalog";
import {
  CUSTOMERS_KEY,
  SALES_KEY,
  SITE_CUSTOMERS_KEY,
  financeSales,
  mergeCustomers,
} from "@/services/financeSales";

const money = (v: number) => formatPrice(v, "BRL");
const PRODUCTS_KEY = ["finance", "sale-products"] as const;

type Product = {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  stock: number | null;
  colors: string[];
};
type Line = { product_id: string; qty: number; color: string | null };

async function loadProducts(): Promise<Product[]> {
  const [products, promos] = await Promise.all([
    createSupabaseCatalog().listAdmin(),
    getSupabase().rpc("storefront_promotion_prices", { p_store: await adminStoreId() }),
  ]);
  const promoOf = new Map(
    (
      (promos.error ? [] : (promos.data ?? [])) as { product_id: string; promo_price: string }[]
    ).map((p) => [p.product_id, Number(p.promo_price)]),
  );
  return products
    .filter((p) => p.customerPrice != null)
    .map((p) => ({
      id: p.slug,
      name: p.name,
      sku: p.sku,
      price: promoOf.get(p.slug) ?? p.customerPrice!,
      stock: p.stock,
      colors: p.colorsEnabled ? p.colors.map((c) => c.name) : [],
    }));
}

/** Abre o comprovante numa janela própria e chama a impressão (de onde também sai o PDF). */
function openReceipt(sale: Sale, brand: ReceiptOptions, pdf = false) {
  const w = window.open("", "_blank");
  if (!w) return void toast.error("Permita janelas (pop-up) para ver o comprovante.");
  w.document.write(receiptHtml(sale, { ...brand, autoPrint: true }));
  w.document.close();
  w.focus();
  if (pdf) toast.info("No destino da impressão, escolha “Salvar como PDF”.");
}

/** Vendas no balcão: orçamentos e vendas concluídas, comprovante e planilha. */
export function FinanceSales() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: SALES_KEY, queryFn: financeSales.sales });
  const plan = useMyStorePlan().data;
  // Só a Bewê tem logo própria hoje; as outras lojas aparecem pelo nome.
  const brand: ReceiptOptions = {
    storeName: plan?.store_name ?? "Loja",
    logoUrl:
      plan?.store_id === BEWE_STORE_ID ? `${window.location.origin}/bewe-logo-oficial.png` : null,
  };
  const [editing, setEditing] = useState<Sale | "new" | null>(null);
  const [status, setStatus] = useState<SaleStatus | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const cancel = useMutation({
    mutationFn: financeSales.cancelSale,
    onSuccess: () => {
      toast.success("Cancelado. Itens de venda concluída voltaram ao estoque.");
      void qc.invalidateQueries({ queryKey: SALES_KEY });
      void qc.invalidateQueries({ queryKey: PRODUCTS_KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: financeSales.deleteSale,
    onSuccess: () => {
      toast.success("Excluído.");
      void qc.invalidateQueries({ queryKey: SALES_KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  if (editing)
    return (
      <SaleEditor
        sale={editing === "new" ? null : editing}
        brand={brand}
        onClose={() => setEditing(null)}
      />
    );
  if (q.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />;

  const day = (s: Sale) => (s.completed_at ?? s.created_at).slice(0, 10);
  const shown = q.data.filter(
    (s) => (!status || s.status === status) && (!from || day(s) >= from) && (!to || day(s) <= to),
  );
  const done = shown.filter((s) => s.status === "completed");
  const revenue = done.reduce((sum, s) => sum + s.total, 0);
  const profits = done.map(saleProfit);
  const profit = profits.every((p) => p != null)
    ? profits.reduce((sum: number, p) => sum + p!, 0)
    : null;

  const exportCsv = () => {
    const url = URL.createObjectURL(
      new Blob([salesToCsv(shown)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `vendas-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold">Vendas no balcão</h2>
          <p className="text-sm text-muted-foreground">
            Orçamento não mexe no estoque. Ao concluir a venda, o estoque baixa na hora (o mesmo do
            site).
          </p>
        </div>
        <Button type="button" onClick={() => setEditing("new")}>
          <Plus className="size-4" /> Nova venda
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label>
          <span className="mb-1 block text-muted-foreground">Situação</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as SaleStatus | "")}
            className="h-9 rounded-md border bg-background px-3"
          >
            <option value="">Todas</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted-foreground">De</span>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          <span className="mb-1 block text-muted-foreground">Até</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Button type="button" variant="outline" onClick={exportCsv} disabled={!shown.length}>
          <Download className="size-4" /> Exportar planilha
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Vendas concluídas" value={String(done.length)} />
        <Stat label="Faturamento" value={money(revenue)} />
        <Stat
          label="Lucro bruto"
          value={profit == null ? "Falta custo em algum item" : money(profit)}
        />
      </div>

      <ul className="divide-y rounded-lg border">
        {shown.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 p-3 text-sm lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                nº {saleNumber(s.number)}: {s.customer_name}{" "}
                <span
                  className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                    s.status === "completed"
                      ? "bg-emerald-100 text-emerald-800"
                      : s.status === "quote"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {STATUS_LABEL[s.status]}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {new Date(s.completed_at ?? s.created_at).toLocaleString("pt-BR")}
                {" · "}
                {s.items.reduce((n, i) => n + i.qty, 0)} item(ns) · {money(s.total)}
                {s.payment_method ? ` · ${paymentText(s)}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openReceipt(s, brand)}
              >
                <Printer className="size-4" /> Imprimir
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openReceipt(s, brand, true)}
              >
                <FileDown className="size-4" /> Exportar PDF
              </Button>
              {s.status === "quote" && (
                <Button type="button" size="sm" onClick={() => setEditing(s)}>
                  Editar ou concluir
                </Button>
              )}
              {s.status === "cancelled" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Excluir de vez o nº ${saleNumber(s.number)}? Isso não pode ser desfeito.`,
                      )
                    )
                      remove.mutate(s.id);
                  }}
                >
                  <Trash2 className="size-4" /> Excluir
                </Button>
              )}
              {s.status !== "cancelled" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={cancel.isPending}
                  onClick={() => {
                    const msg =
                      s.status === "completed"
                        ? `Cancelar a venda nº ${saleNumber(s.number)}? Os itens voltam ao estoque.`
                        : `Cancelar o orçamento nº ${saleNumber(s.number)}?`;
                    if (window.confirm(msg)) cancel.mutate(s.id);
                  }}
                >
                  Cancelar
                </Button>
              )}
            </div>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="p-6 text-center text-muted-foreground">Nenhuma venda no período.</li>
        )}
      </ul>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
    </div>
  );
}

/** Montar a venda: cliente, itens, desconto, pagamento; salvar orçamento ou concluir. */
function SaleEditor({
  sale,
  brand,
  onClose,
}: {
  sale: Sale | null;
  brand: ReceiptOptions;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const customers = useQuery({ queryKey: CUSTOMERS_KEY, queryFn: financeSales.customers });
  const siteCustomers = useQuery({
    queryKey: SITE_CUSTOMERS_KEY,
    queryFn: financeSales.siteCustomers,
  });
  const pickSite = useMutation({
    mutationFn: financeSales.linkSiteCustomer,
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: CUSTOMERS_KEY });
      setCustomerId(id);
    },
    onError: (e) => toast.error(e.message),
  });
  const products = useQuery({ queryKey: PRODUCTS_KEY, queryFn: loadProducts });
  const [customerId, setCustomerId] = useState(sale?.customer_id ?? "");
  const [newCustomer, setNewCustomer] = useState(false);
  const [lines, setLines] = useState<Line[]>(
    sale?.items
      .filter((i) => i.product_id)
      .map((i) => ({ product_id: i.product_id!, qty: i.qty, color: i.color })) ?? [],
  );
  const [search, setSearch] = useState("");
  const [discountText, setDiscountText] = useState(
    sale && sale.discount > 0 ? String(sale.discount).replace(".", ",") : "",
  );
  const [discountMode, setDiscountMode] = useState<"R$" | "%">("R$");
  const [payment, setPayment] = useState<PaymentMethod | "">(sale?.payment_method ?? "");
  const [installments, setInstallments] = useState(sale?.installments ?? 1);
  const [notes, setNotes] = useState(sale?.notes ?? "");

  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  const subtotal = lines.reduce((sum, l) => sum + (byId.get(l.product_id)?.price ?? 0) * l.qty, 0);
  const typed = Number(discountText.replace(/\./g, "").replace(",", ".")) || 0;
  const discount =
    Math.round((discountMode === "%" ? (subtotal * Math.min(typed, 100)) / 100 : typed) * 100) /
    100;
  const total = Math.max(0, subtotal - discount);
  const shortage = lines.find((l) => {
    const p = byId.get(l.product_id);
    const used = lines.filter((x) => x.product_id === l.product_id).reduce((n, x) => n + x.qty, 0);
    return p && (p.stock ?? 0) < used;
  });

  const save = useMutation({
    mutationFn: (complete: boolean) =>
      financeSales.saveSale({
        id: sale?.id ?? null,
        customerId,
        items: lines,
        discount,
        payment: payment || null,
        installments,
        notes,
        complete,
      }),
    onSuccess: async (id, complete) => {
      toast.success(complete ? "Venda concluída e estoque atualizado." : "Orçamento salvo.");
      await qc.invalidateQueries({ queryKey: SALES_KEY });
      await qc.invalidateQueries({ queryKey: PRODUCTS_KEY });
      const fresh = (qc.getQueryData(SALES_KEY) as Sale[] | undefined)?.find((s) => s.id === id);
      if (complete && fresh && window.confirm("Abrir o comprovante para imprimir?"))
        openReceipt(fresh, brand);
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  if (customers.isPending || products.isPending || siteCustomers.isPending) return <LoadingState />;
  if (customers.isError || products.isError)
    return <ErrorState message="Não foi possível carregar clientes ou produtos." />;

  const term = search.trim().toLowerCase();
  const matches = term
    ? products.data
        .filter(
          (p) => p.name.toLowerCase().includes(term) || (p.sku ?? "").toLowerCase().includes(term),
        )
        .slice(0, 8)
    : [];
  const add = (p: Product) => {
    setLines([...lines, { product_id: p.id, qty: 1, color: p.colors[0] ?? null }]);
    setSearch("");
  };
  const update = (i: number, patch: Partial<Line>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const check = (complete: boolean) => {
    if (!customerId) return void toast.error("Escolha o cliente.");
    if (!lines.length) return void toast.error("Adicione pelo menos um produto.");
    if (discount > subtotal) return void toast.error("O desconto passa do valor dos itens.");
    if (complete && !payment) return void toast.error("Escolha a forma de pagamento.");
    if (complete && shortage)
      return void toast.error(
        `Estoque insuficiente para "${byId.get(shortage.product_id)?.name}".`,
      );
    save.mutate(complete);
  };

  return (
    <section className="space-y-5 rounded-xl border bg-card p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">
          {sale ? `Orçamento nº ${saleNumber(sale.number)}` : "Nova venda"}
        </h2>
        <Button type="button" variant="outline" onClick={onClose}>
          Voltar
        </Button>
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold">1. Cliente</h3>
        {newCustomer ? (
          <CustomerForm
            customer={null}
            onSaved={(id) => {
              setCustomerId(id);
              setNewCustomer(false);
            }}
            onCancel={() => setNewCustomer(false)}
          />
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              aria-label="Cliente"
              value={customerId}
              disabled={pickSite.isPending}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith("site:")) pickSite.mutate(v.slice(5));
                else setCustomerId(v);
              }}
              className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
            >
              <option value="">Escolha o cliente…</option>
              {mergeCustomers(customers.data, siteCustomers.data ?? []).map((c) => (
                <option key={c.key} value={c.id ?? c.key}>
                  {c.name}
                  {c.document
                    ? ` (${formatDocument(c.document)})`
                    : c.phone
                      ? ` (${c.phone})`
                      : c.email
                        ? ` (${c.email})`
                        : ""}
                  {c.user_id ? " · site" : ""}
                </option>
              ))}
            </select>
            <Button type="button" variant="outline" onClick={() => setNewCustomer(true)}>
              Cadastrar cliente
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="font-semibold">2. Produtos</h3>
        <div className="relative">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar produto por nome ou SKU"
            aria-label="Buscar produto"
          />
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow">
              {matches.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => add(p)}
                    className="flex w-full justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted"
                  >
                    <span>
                      {p.name}
                      {p.sku ? <span className="text-muted-foreground"> · SKU {p.sku}</span> : null}
                    </span>
                    <span className="whitespace-nowrap text-muted-foreground">
                      {money(p.price)} · estoque {p.stock ?? 0}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <ul className="divide-y rounded-lg border">
          {lines.map((l, i) => {
            const p = byId.get(l.product_id);
            return (
              <li key={i} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p?.name ?? "Produto removido"}</p>
                  <p className="text-xs text-muted-foreground">
                    {p ? `${money(p.price)} cada · estoque ${p.stock ?? 0}` : ""}
                  </p>
                </div>
                {p && p.colors.length > 0 && (
                  <select
                    aria-label="Cor"
                    value={l.color ?? ""}
                    onChange={(e) => update(i, { color: e.target.value })}
                    className="h-9 rounded-md border bg-background px-2"
                  >
                    {p.colors.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}
                <Input
                  aria-label="Quantidade"
                  type="number"
                  min={1}
                  max={9999}
                  value={l.qty}
                  onChange={(e) =>
                    update(i, { qty: Math.max(1, Math.min(9999, Number(e.target.value) || 1)) })
                  }
                  className="w-20"
                />
                <span className="w-24 text-right font-medium">
                  {money((p?.price ?? 0) * l.qty)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Tirar ${p?.name ?? "item"}`}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            );
          })}
          {lines.length === 0 && (
            <li className="p-4 text-center text-sm text-muted-foreground">
              Busque e adicione os produtos.
            </li>
          )}
        </ul>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <h3 className="font-semibold">3. Pagamento</h3>
          <div className="flex flex-wrap gap-2 text-sm">
            <select
              aria-label="Forma de pagamento"
              value={payment}
              onChange={(e) => setPayment(e.target.value as PaymentMethod | "")}
              className="h-9 rounded-md border bg-background px-3"
            >
              <option value="">Forma de pagamento…</option>
              {Object.entries(PAYMENT_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {payment === "credito" && (
              <select
                aria-label="Parcelas"
                value={installments}
                onChange={(e) => setInstallments(Number(e.target.value))}
                className="h-9 rounded-md border bg-background px-3"
              >
                {Array.from({ length: 12 }, (_, k) => k + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}x
                  </option>
                ))}
              </select>
            )}
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-muted-foreground">Observação</span>
            <textarea
              value={notes}
              maxLength={500}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="w-full rounded-md border bg-background px-3 py-2"
            />
          </label>
        </div>
        <div className="space-y-2 rounded-lg border p-4 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{money(subtotal)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>Desconto</span>
            <div className="flex gap-1">
              <select
                aria-label="Tipo de desconto"
                value={discountMode}
                onChange={(e) => setDiscountMode(e.target.value as "R$" | "%")}
                className="h-9 rounded-md border bg-background px-2"
              >
                <option>R$</option>
                <option>%</option>
              </select>
              <Input
                aria-label="Desconto"
                inputMode="decimal"
                placeholder="0"
                value={discountText}
                onChange={(e) => setDiscountText(e.target.value)}
                className="w-24"
              />
            </div>
          </div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
          {shortage && (
            <p className="text-destructive">
              Estoque insuficiente para "{byId.get(shortage.product_id)?.name}". Dá para salvar como
              orçamento.
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={() => check(false)}
            >
              Salvar orçamento
            </Button>
            <Button type="button" disabled={save.isPending} onClick={() => check(true)}>
              {save.isPending ? "Salvando…" : "Concluir venda"}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
