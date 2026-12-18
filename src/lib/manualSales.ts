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

export type ReceiptOptions = {
  storeName: string;
  /** Endereço completo (https://…) da logo; sem logo, o nome da loja aparece em texto. */
  logoUrl?: string | null;
  /** Abre a janela de impressão assim que a logo carrega. */
  autoPrint?: boolean;
};

/** Nome do arquivo sugerido ao salvar em PDF: "Orcamento-0001-Bewe-Acessorios". */
export function receiptFileName(s: Pick<Sale, "status" | "number">, storeName: string) {
  const kind = s.status === "quote" ? "Orcamento" : "Venda";
  const store = storeName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return [kind, saleNumber(s.number), store].filter(Boolean).join("-");
}

/** Comprovante (orçamento ou venda) em A4, para imprimir ou salvar em PDF. Todo dado é escapado. */
export function receiptHtml(s: Sale, opts: ReceiptOptions) {
  const isQuote = s.status === "quote";
  const title = isQuote ? "Orçamento" : "Comprovante de venda";
  const when = dateTime(s.completed_at ?? s.created_at);
  const logo =
    opts.logoUrl && /^https:\/\//.test(opts.logoUrl)
      ? `<img class="logo" src="${esc(opts.logoUrl)}" alt="${esc(opts.storeName)}">`
      : `<p class="store">${esc(opts.storeName)}</p>`;
  const rows = s.items
    .map(
      (i, n) =>
        `<tr><td class="idx">${n + 1}</td><td><strong>${esc(i.name)}</strong>${
          i.color || i.sku
            ? `<span class="sub">${[i.color && `Cor: ${esc(i.color)}`, i.sku && `SKU ${esc(i.sku)}`].filter(Boolean).join(" · ")}</span>`
            : ""
        }</td><td class="n">${i.qty}</td><td class="n">${brl(Number(i.unit_price))}</td><td class="n">${brl(Number(i.line_total))}</td></tr>`,
    )
    .join("");
  const line = (label: string, value: string | null | undefined) =>
    value ? `<p><span class="k">${label}</span>${esc(value)}</p>` : "";
  const statusChip =
    s.status === "cancelled"
      ? '<span class="chip cancel">Cancelada</span>'
      : isQuote
        ? '<span class="chip quote">Orçamento</span>'
        : '<span class="chip ok">Venda concluída</span>';

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(receiptFileName(s, opts.storeName))}</title>
<style>
:root{--ink:#18181b;--muted:#71717a;--line:#e4e4e7;--soft:#f4f4f5;--accent:#18181b}
*{box-sizing:border-box}
@page{size:A4;margin:0}
html,body{margin:0;background:#e4e4e7;color:var(--ink);font:13px/1.5 "Segoe UI",system-ui,-apple-system,sans-serif}
.bar{position:sticky;top:0;display:flex;gap:8px;align-items:center;justify-content:center;padding:10px;background:#18181b;color:#fff;font-size:13px}
.bar button{font:inherit;font-weight:600;border:0;border-radius:6px;padding:8px 14px;cursor:pointer;background:#fff;color:#18181b}
.bar button:focus-visible{outline:2px solid #60a5fa;outline-offset:2px}
.bar span{opacity:.75}
.page{width:100%;max-width:210mm;min-height:297mm;margin:16px auto;background:#fff;padding:16mm 15mm;display:flex;flex-direction:column}
header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:14px;border-bottom:3px solid var(--accent)}
.logo{max-height:64px;max-width:220px;object-fit:contain}
.store{margin:0;font-size:22px;font-weight:700}
.doc{text-align:right}
.doc h1{margin:0;font-size:22px;letter-spacing:.02em}
.doc p{margin:2px 0 0;color:var(--muted)}
.doc .num{font-size:15px;font-weight:700;color:var(--ink)}
.chip{display:inline-block;margin-top:6px;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700}
.chip.quote{background:#fef3c7;color:#92400e}.chip.ok{background:#d1fae5;color:#065f46}.chip.cancel{background:#fee2e2;color:#991b1b}
.cards{display:grid;grid-template-columns:3fr 2fr;gap:12px;margin:18px 0}
.card{border:1px solid var(--line);border-radius:8px;padding:12px 14px}
.card h2{margin:0 0 6px;font-size:11px;font-weight:700;color:var(--muted)}
.card p{margin:0}
.card .name{font-size:14px;font-weight:700;margin-bottom:4px}
.k{color:var(--muted);margin-right:6px}
table{width:100%;border-collapse:collapse}
thead th{background:var(--soft);font-size:11px;font-weight:700;color:var(--muted);text-align:left;padding:8px 10px}
tbody td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
.sub{display:block;font-size:11px;color:var(--muted)}
.idx{width:28px;color:var(--muted)}
.n{text-align:right;white-space:nowrap}
.totals{margin:14px 0 0 auto;width:260px}
.totals div{display:flex;justify-content:space-between;padding:4px 0}
.totals .grand{margin-top:6px;padding:10px 12px;border-radius:8px;background:var(--accent);color:#fff;font-size:16px;font-weight:700}
.notes{margin-top:18px}
.notes h2{margin:0 0 4px;font-size:11px;font-weight:700;color:var(--muted)}
.notes p{margin:0;white-space:pre-wrap}
footer{margin-top:auto;padding-top:24px;color:var(--muted);font-size:11px;display:flex;justify-content:space-between;gap:16px;border-top:1px solid var(--line)}
.sign{margin-top:40px;width:240px;border-top:1px solid var(--ink);padding-top:4px;text-align:center;font-size:11px;color:var(--muted)}
@media print{html,body{background:#fff}.bar{display:none}.page{margin:0;max-width:none;min-height:297mm}}
</style></head><body>
<div class="bar"><button type="button" onclick="window.print()">Imprimir</button><button type="button" onclick="window.print()">Salvar em PDF</button><span>Para PDF, escolha “Salvar como PDF” no destino.</span></div>
<main class="page">
<header><div>${logo}</div>
<div class="doc"><h1>${title}</h1><p class="num">nº ${saleNumber(s.number)}</p><p>${when}</p>${statusChip}</div></header>
<section class="cards">
<div class="card"><h2>Cliente</h2><p class="name">${esc(s.customer_name)}</p>
${line("CPF/CNPJ", formatDocument(s.customer_document))}${line("Telefone", s.customer_phone)}${line("E-mail", s.customer_email)}${line("Endereço", s.customer_address)}</div>
<div class="card"><h2>Pagamento</h2><p class="name">${esc(paymentText(s) || "A definir")}</p>
${line("Itens", String(s.items.reduce((n, i) => n + i.qty, 0)))}</div>
</section>
<table><thead><tr><th>#</th><th>Produto</th><th class="n">Qtd.</th><th class="n">Preço</th><th class="n">Total</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals"><div><span>Subtotal</span><span>${brl(Number(s.subtotal))}</span></div>
${Number(s.discount) > 0 ? `<div><span>Desconto</span><span>- ${brl(Number(s.discount))}</span></div>` : ""}
<div class="grand"><span>Total</span><span>${brl(Number(s.total))}</span></div></div>
${s.notes ? `<div class="notes"><h2>Observação</h2><p>${esc(s.notes)}</p></div>` : ""}
${isQuote ? "" : '<div class="sign">Assinatura do cliente</div>'}
<footer><span>${isQuote ? "Orçamento sujeito à disponibilidade de estoque." : "Obrigado pela preferência!"}</span><span>${esc(opts.storeName)}</span></footer>
</main>
${opts.autoPrint ? "<script>window.addEventListener('load',function(){setTimeout(function(){window.print()},150)})</script>" : ""}
</body></html>`;
}
