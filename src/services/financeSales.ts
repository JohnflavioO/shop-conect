import { adminStoreId } from "@/lib/currentStore";
import { getSupabase } from "@/lib/supabase";
import type { PaymentMethod, Sale } from "@/lib/manualSales";

export type FinanceCustomer = {
  id: string;
  /** Conta do site ligada a este cadastro, quando veio da loja online. */
  user_id?: string | null;
  name: string;
  document: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
};
export type CustomerInput = Omit<FinanceCustomer, "id" | "user_id">;
/** Cliente que se cadastrou ou comprou no site da loja. */
export type SiteCustomer = CustomerInput & { user_id: string };

export const CUSTOMERS_KEY = ["finance", "customers"] as const;
export const SALES_KEY = ["finance", "sales"] as const;
export const SITE_CUSTOMERS_KEY = ["finance", "site-customers"] as const;

const digits = (v: string | null) => (v ?? "").replace(/\D/g, "") || null;
const text = (v: string | null) => (v ?? "").trim() || null;

/** Mensagens do banco que o lojista entende; o resto vira uma mensagem genérica. */
function friendly(message: string, fallback: string) {
  if (/finance_customers_document_uq/.test(message))
    return "Já existe um cliente com esse CPF/CNPJ.";
  if (/document_check/.test(message)) return "CPF deve ter 11 dígitos e CNPJ 14.";
  if (/phone_check/.test(message)) return "Telefone com DDD: de 10 a 13 dígitos.";
  if (/email_check/.test(message)) return "E-mail inválido.";
  if (/name_check/.test(message)) return "Informe o nome (de 2 a 120 letras).";
  if (/[À-ú]/.test(message) && !/violates|relation|column/.test(message)) return message;
  return fallback;
}

export const financeSales = {
  async customers(): Promise<FinanceCustomer[]> {
    const { data, error } = await getSupabase()
      .from("finance_customers")
      .select("id,user_id,name,document,phone,email,address")
      .order("name");
    if (error) throw new Error("Não foi possível carregar os clientes.");
    return data as FinanceCustomer[];
  },

  async siteCustomers(): Promise<SiteCustomer[]> {
    const { data, error } = await getSupabase().rpc("admin_finance_site_customers");
    if (error) throw new Error("Não foi possível carregar os clientes do site.");
    return (data ?? []) as SiteCustomer[];
  },

  /** Copia o cliente do site para o cadastro do Financeiro (uma vez) e devolve o id. */
  async linkSiteCustomer(userId: string): Promise<string> {
    const { data, error } = await getSupabase().rpc("admin_finance_link_site_customer", {
      p_user: userId,
    });
    if (error) throw new Error(friendly(error.message, "Não foi possível usar esse cliente."));
    return data as string;
  },

  async saveCustomer(id: string | null, input: CustomerInput): Promise<string> {
    const row = {
      name: input.name.trim(),
      document: digits(input.document),
      phone: digits(input.phone),
      email: text(input.email)?.toLowerCase() ?? null,
      address: text(input.address),
      updated_at: new Date().toISOString(),
    };
    const sb = getSupabase();
    const { data, error } = id
      ? await sb.from("finance_customers").update(row).eq("id", id).select("id").single()
      : await sb
          .from("finance_customers")
          .insert({ ...row, store_id: await adminStoreId() })
          .select("id")
          .single();
    if (error) throw new Error(friendly(error.message, "Não foi possível salvar o cliente."));
    return (data as { id: string }).id;
  },

  async deleteCustomer(id: string) {
    const { error } = await getSupabase().from("finance_customers").delete().eq("id", id);
    if (error) throw new Error("Não foi possível apagar o cliente.");
  },

  async sales(): Promise<Sale[]> {
    const { data, error } = await getSupabase()
      .from("manual_sales")
      .select(
        "id,number,status,customer_id,customer_name,customer_document,customer_phone,customer_email,customer_address,payment_method,installments,subtotal,discount,total,notes,was_completed,created_at,completed_at,items:manual_sale_items(product_id,name,sku,color,qty,unit_price,unit_cost,line_total)",
      )
      .order("number", { ascending: false })
      .limit(1000);
    if (error) throw new Error("Não foi possível carregar as vendas.");
    const n = (v: unknown) => (v == null ? null : Number(v));
    return (data as unknown as Sale[]).map((s) => ({
      ...s,
      subtotal: Number(s.subtotal),
      discount: Number(s.discount),
      total: Number(s.total),
      items: s.items.map((i) => ({
        ...i,
        unit_price: Number(i.unit_price),
        unit_cost: n(i.unit_cost),
        line_total: Number(i.line_total),
      })),
    }));
  },

  async saveSale(input: {
    id: string | null;
    customerId: string;
    items: { product_id: string; qty: number; color: string | null }[];
    discount: number;
    payment: PaymentMethod | null;
    installments: number;
    notes: string;
    complete: boolean;
  }): Promise<string> {
    const { data, error } = await getSupabase().rpc("admin_save_manual_sale", {
      p_id: input.id,
      p_customer: input.customerId,
      p_items: input.items,
      p_discount: input.discount,
      p_payment: input.payment,
      p_installments: input.installments,
      p_notes: input.notes,
      p_complete: input.complete,
    });
    if (error) throw new Error(friendly(error.message, "Não foi possível salvar a venda."));
    return data as string;
  },

  async deleteSale(id: string) {
    const { error } = await getSupabase().rpc("admin_delete_manual_sale", { p_id: id });
    if (error) throw new Error(friendly(error.message, "Não foi possível excluir."));
  },

  async cancelSale(id: string) {
    const { error } = await getSupabase().rpc("admin_cancel_manual_sale", { p_id: id });
    if (error) throw new Error(friendly(error.message, "Não foi possível cancelar."));
  },
};

/** Linha da lista de clientes: cadastro do balcão (id) e/ou conta do site (user_id). */
export type CustomerEntry = CustomerInput & {
  key: string;
  id: string | null;
  user_id: string | null;
};

/** Junta balcão e site: o cliente do site já ligado aparece uma vez só (com os dados do balcão). */
export function mergeCustomers(local: FinanceCustomer[], site: SiteCustomer[]): CustomerEntry[] {
  const linked = new Set(local.map((c) => c.user_id).filter(Boolean));
  return [
    ...local.map((c) => ({ ...c, key: c.id, user_id: c.user_id ?? null })),
    ...site
      .filter((s) => !linked.has(s.user_id))
      .map((s) => ({ ...s, key: `site:${s.user_id}`, id: null })),
  ].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
