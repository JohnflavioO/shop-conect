import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Search, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState } from "@/components/shop/states";
import { formatDocument } from "@/lib/manualSales";
import {
  CUSTOMERS_KEY,
  SITE_CUSTOMERS_KEY,
  financeSales,
  mergeCustomers,
  type CustomerEntry,
  type CustomerInput,
  type FinanceCustomer,
} from "@/services/financeSales";

const EMPTY: CustomerInput = { name: "", document: "", phone: "", email: "", address: "" };

/** Formulário do cliente (novo ou edição). Usado aqui e na tela de venda. */
export function CustomerForm({
  customer,
  onSaved,
  onCancel,
}: {
  customer: FinanceCustomer | null;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<CustomerInput>(customer ?? EMPTY);
  const save = useMutation({
    mutationFn: () => financeSales.saveCustomer(customer?.id ?? null, form),
    onSuccess: async (id) => {
      toast.success("Cliente salvo.");
      await qc.invalidateQueries({ queryKey: CUSTOMERS_KEY });
      onSaved(id);
    },
    onError: (e) => toast.error(e.message),
  });
  const field = (key: keyof CustomerInput, label: string, props: object = {}) => (
    <label className="text-sm">
      <span className="mb-1 block text-muted-foreground">{label}</span>
      <Input
        value={form[key] ?? ""}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        {...props}
      />
    </label>
  );
  return (
    <form
      className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (form.name.trim().length < 2) return void toast.error("Informe o nome do cliente.");
        save.mutate();
      }}
    >
      {field("name", "Nome *", { required: true, maxLength: 120, autoFocus: true })}
      {field("document", "CPF ou CNPJ", { inputMode: "numeric", maxLength: 18 })}
      {field("phone", "Telefone com DDD", { inputMode: "tel", maxLength: 20 })}
      {field("email", "E-mail", { type: "email", maxLength: 254 })}
      <div className="sm:col-span-2">{field("address", "Endereço", { maxLength: 300 })}</div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Salvando…" : "Salvar cliente"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

/** Clientes da venda manual: busca, cadastro, edição e exclusão. */
export function FinanceCustomers() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: CUSTOMERS_KEY, queryFn: financeSales.customers });
  const site = useQuery({ queryKey: SITE_CUSTOMERS_KEY, queryFn: financeSales.siteCustomers });
  const [search, setSearch] = useState("");
  const edit = useMutation({
    mutationFn: async (c: CustomerEntry) => c.id ?? financeSales.linkSiteCustomer(c.user_id!),
    onSuccess: async (id) => {
      await qc.invalidateQueries({ queryKey: CUSTOMERS_KEY });
      const fresh = (qc.getQueryData(CUSTOMERS_KEY) as FinanceCustomer[] | undefined)?.find(
        (c) => c.id === id,
      );
      if (fresh) setEditing(fresh);
    },
    onError: (e) => toast.error(e.message),
  });
  const [editing, setEditing] = useState<FinanceCustomer | "new" | null>(null);
  const remove = useMutation({
    mutationFn: financeSales.deleteCustomer,
    onSuccess: () => {
      toast.success("Cliente apagado. As vendas dele continuam registradas.");
      void qc.invalidateQueries({ queryKey: CUSTOMERS_KEY });
    },
    onError: (e) => toast.error(e.message),
  });

  if (q.isPending || site.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />;
  const all = mergeCustomers(q.data, site.data ?? []);
  const term = search.trim().toLowerCase();
  const digits = term.replace(/\D/g, "");
  const shown = all.filter(
    (c) =>
      !term ||
      c.name.toLowerCase().includes(term) ||
      (digits && ((c.document ?? "").includes(digits) || (c.phone ?? "").includes(digits))),
  );

  return (
    <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-7">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold">Clientes</h2>
          <p className="text-sm text-muted-foreground">
            Clientes do balcão e os que se cadastraram ou compraram no site. Só você vê esses dados.
          </p>
        </div>
        <Button type="button" onClick={() => setEditing("new")}>
          <UserPlus className="size-4" /> Novo cliente
        </Button>
      </div>
      {editing && (
        <CustomerForm
          key={editing === "new" ? "new" : editing.id}
          customer={editing === "new" ? null : editing}
          onSaved={() => setEditing(null)}
          onCancel={() => setEditing(null)}
        />
      )}
      {site.isError && (
        <p className="text-sm text-destructive">Não foi possível carregar os clientes do site.</p>
      )}
      <label className="relative block text-sm">
        <span className="sr-only">Buscar cliente</span>
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nome, CPF/CNPJ ou telefone"
          className="pl-9"
        />
      </label>
      <ul className="divide-y rounded-lg border">
        {shown.map((c) => (
          <li key={c.key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">
                {c.name}
                {c.user_id && (
                  <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                    Site
                  </span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {[formatDocument(c.document), c.phone, c.email].filter(Boolean).join(" · ") ||
                  "Sem documento ou contato"}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={edit.isPending}
                onClick={() => edit.mutate(c)}
              >
                Editar
              </Button>
              {c.id && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (window.confirm(`Apagar o cliente ${c.name}?`)) remove.mutate(c.id!);
                  }}
                >
                  Apagar
                </Button>
              )}
            </div>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="p-6 text-center text-sm text-muted-foreground">
            Nenhum cliente encontrado.
          </li>
        )}
      </ul>
    </section>
  );
}
