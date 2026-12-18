import { toCsv } from "@/lib/csv";
import { formatPrice } from "@/services/catalog";

export type SaleStatus = "quote" | "completed" | "cancelled";
export type PaymentMethod = "dinheiro" | "pix" | "debito" | "credito" | "outro";

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  debito: "Cartão de débito",
  credito: "Cartão de crédito",
  outro: "Outro",
};
export const STATUS_LABEL: Record<SaleStatus, string> = {
  quote: "Orçamento",
  completed: "Venda concluída",
  cancelled: "Cancelada",
};

export type SaleItem = {
  product_id?: string | null;
  name: string;
  sku: string | null;
  color: string | null;
  qty: number;
  unit_price: number;
  unit_cost: number | null;
  line_total: number;
};
export type Sale = {
  id: string;
  number: number;
  status: SaleStatus;
  customer_id: string | null;
  customer_name: string;
  customer_document: string | null;
  customer_phone: string | null;
  customer_email: string | null;
  customer_address: string | null;
  payment_method: PaymentMethod | null;
  installments: number;
  subtotal: number;
  discount: number;
  total: number;
  notes: string | null;
  was_completed: boolean;
  created_at: string;
  completed_at: string | null;
  items: SaleItem[];
};

export const saleNumber = (n: number) => String(n).padStart(4, "0");
const brl = (v: number) => formatPrice(v, "BRL");
const dateTime = (iso: string) => new Date(iso).toLocaleString("pt-BR");

/** "12345678901" → "123.456.789-01"; CNPJ com 14 dígitos; outro formato volta igual. */
export function formatDocument(d: string | null) {
  if (!d) return "";
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return d;
}

export function paymentText(s: Pick<Sale, "payment_method" | "installments">) {
  if (!s.payment_method) return "";
  const label = PAYMENT_LABEL[s.payment_method];
  return s.payment_method === "credito" && s.installments > 1
    ? `${label} em ${s.installments}x`
    : label;
}

/** Lucro da venda concluída (null se algum item não tem custo). */
export function saleProfit(s: Sale) {
  if (s.items.some((i) => i.unit_cost == null)) return null;
  const cost = s.items.reduce((sum, i) => sum + i.unit_cost! * i.qty, 0);
  return Math.round((s.total - cost) * 100) / 100;
}

/** Planilha das vendas (uma linha por venda). */
export function salesToCsv(sales: Sale[]) {
  return toCsv(
    [
      "numero",
      "data",
      "situacao",
      "cliente",
      "cpf/cnpj",
      "telefone",
      "itens",
      "subtotal",
      "desconto",
      "total",
      "pagamento",
      "lucro",
    ],
    sales.map((s) => [
      saleNumber(s.number),
      dateTime(s.completed_at ?? s.created_at),
      STATUS_LABEL[s.status],
      s.customer_name,
      formatDocument(s.customer_document),
      s.customer_phone ?? "",
      s.items.map((i) => `${i.qty}x ${i.name}${i.color ? ` (${i.color})` : ""}`).join(" | "),
      Number(s.subtotal),
      Number(s.discount),
      Number(s.total),
      paymentText(s),
      s.status === "completed" ? (saleProfit(s) ?? "") : "",
    ]),
  );
}

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Comprovante (orçamento ou venda) para imprimir ou salvar em PDF. Todo dado é escapado. */
export function receiptHtml(s: Sale, storeName: string) {
  const title = s.status === "quote" ? "Orçamento" : "Comprovante de venda";
  const rows = s.items
    .map(
      (i) =>
        `<tr><td>${esc(i.name)}${i.color ? ` <small>(${esc(i.color)})</small>` : ""}${i.sku ? `<br><small>SKU ${esc(i.sku)}</small>` : ""}</td><td class="n">${i.qty}</td><td class="n">${brl(Number(i.unit_price))}</td><td class="n">${brl(Number(i.line_total))}</td></tr>`,
    )
    .join("");
  const customer = [
    esc(s.customer_name),
    s.customer_document && `CPF/CNPJ: ${esc(formatDocument(s.customer_document))}`,
    s.customer_phone && `Telefone: ${esc(s.customer_phone)}`,
    s.customer_email && `E-mail: ${esc(s.customer_email)}`,
    s.customer_address && `Endereço: ${esc(s.customer_address)}`,
  ]
    .filter(Boolean)
    .join("<br>");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title} nº ${saleNumber(s.number)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#111;max-width:720px;margin:24px auto;padding:0 16px}
h1{font-size:20px;margin:0}h2{font-size:14px;margin:20px 0 6px}table{width:100%;border-collapse:collapse}
td,th{border-bottom:1px solid #ddd;padding:6px 4px;text-align:left;vertical-align:top}.n{text-align:right;white-space:nowrap}
.tot td{border:0}.big{font-size:16px;font-weight:700}.muted{color:#555}${s.status === "cancelled" ? ".stamp{color:#b91c1c;font-weight:700}" : ""}</style></head>
<body><h1>${esc(storeName)}</h1>
<p class="muted">${title} nº ${saleNumber(s.number)} · ${dateTime(s.completed_at ?? s.created_at)}${s.status === "cancelled" ? ' · <span class="stamp">CANCELADA</span>' : ""}</p>
<h2>Cliente</h2><p>${customer}</p>
<h2>Itens</h2><table><thead><tr><th>Produto</th><th class="n">Qtd.</th><th class="n">Preço</th><th class="n">Total</th></tr></thead><tbody>${rows}</tbody></table>
<table class="tot"><tr><td class="n">Subtotal</td><td class="n">${brl(Number(s.subtotal))}</td></tr>
${Number(s.discount) > 0 ? `<tr><td class="n">Desconto</td><td class="n">- ${brl(Number(s.discount))}</td></tr>` : ""}
<tr><td class="n big">Total</td><td class="n big">${brl(Number(s.total))}</td></tr></table>
${s.payment_method ? `<h2>Pagamento</h2><p>${esc(paymentText(s))}</p>` : ""}
${s.notes ? `<h2>Observação</h2><p>${esc(s.notes)}</p>` : ""}
${s.status === "quote" ? '<p class="muted">Orçamento sujeito à disponibilidade de estoque.</p>' : ""}
</body></html>`;
}
