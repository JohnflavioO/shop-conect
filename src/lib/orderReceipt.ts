/**
 * Comprovante do pedido para o painel da loja: uma página HTML pronta para imprimir ou salvar
 * em PDF (pelo "Salvar como PDF" da janela de impressão do navegador). Junta os dados da
 * empresa da loja, do cliente, da entrega, dos produtos e do pagamento.
 */

export type ReceiptCompany = {
  legal_name: string;
  trade_name: string;
  cnpj: string;
  address_postal_code: string;
  address_street: string;
  address_number: string;
  address_complement: string;
  address_district: string;
  address_city: string;
  address_state: string;
  phone: string;
  institutional_email: string;
  website: string;
  store_name: string;
  store_support_email: string;
  store_support_phone: string;
};

export type ReceiptOrder = {
  id: string;
  status: string;
  total: number;
  created_at: string;
  updated_at: string;
  provider: string | null;
  provider_order_id: string | null;
  provider_charge_id: string | null;
  provider_capture_method?: string | null;
  provider_receipt_url?: string | null;
  provider_transaction_nsu?: string | null;
  shipping_amount: number;
  shipping_provider: string | null;
  shipping_service: string | null;
  shipping_cep: string | null;
  shipping_street: string | null;
  shipping_number: string | null;
  shipping_complement: string | null;
  shipping_district: string | null;
  shipping_city: string | null;
  shipping_state: string | null;
  pickup_contact_name?: string | null;
  coupon_code?: string | null;
  coupon_discount_amount?: number | null;
  loyalty_discount_amount?: number | null;
  customer_name: string | null;
  customer_document: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  buyer?: { email: string | null; name: string | null; phone: string | null };
  items: {
    id: string;
    name_snapshot: string;
    unit_price: number;
    qty: number;
    color?: string | null;
  }[];
};

const STATUS: Record<string, string> = {
  pending_payment: "Aguardando pagamento",
  paid: "Pago",
  rejected: "Pagamento recusado",
  cancelled: "Cancelado",
  refund_required: "Estorno necessário",
  refunded: "Estornado",
};
const PROVIDER: Record<string, string> = {
  infinitepay: "InfinitePay",
  mercadopago: "Mercado Pago",
  pagarme: "Pagar.me (Stone)",
  stone: "Stone",
};
const METHOD: Record<string, string> = {
  pix: "Pix",
  credit_card: "Cartão de crédito",
  debit_card: "Cartão de débito",
  boleto: "Boleto",
};

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
export const money = (v: number | null | undefined) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(v || 0));
const dateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(iso),
  );

/** CPF (11) ou CNPJ (14) com pontuação; outro formato fica como veio. */
export function formatDocument(raw: string | null | undefined): string {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return raw ?? "";
}
const cep = (raw: string | null | undefined) => {
  const d = (raw ?? "").replace(/\D/g, "");
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : (raw ?? "");
};
const join = (parts: (string | null | undefined)[], sep = ", ") =>
  parts
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(sep);

/** Como o cliente pagou, em português. */
export function paymentSummary(o: ReceiptOrder): string {
  const method = o.provider_capture_method ? METHOD[o.provider_capture_method] : undefined;
  const provider = o.provider ? (PROVIDER[o.provider] ?? o.provider) : undefined;
  if (method && provider) return `${method} via ${provider}`;
  return method ?? (provider ? `Pagamento online via ${provider}` : "Não informado");
}

const row = (label: string, value: string) =>
  value ? `<tr><th>${esc(label)}</th><td>${esc(value)}</td></tr>` : "";

export function receiptHtml(order: ReceiptOrder, company: ReceiptCompany | null): string {
  const c = company;
  const storeName = c?.store_name || c?.trade_name || c?.legal_name || "Loja";
  const items = order.items ?? [];
  const subtotal = items.reduce((sum, i) => sum + i.qty * Number(i.unit_price), 0);
  const discount =
    Number(order.coupon_discount_amount || 0) + Number(order.loyalty_discount_amount || 0);
  const name = order.buyer?.name || order.customer_name || "";
  const email = order.buyer?.email || order.customer_email || "";
  const phone = order.buyer?.phone || order.customer_phone || "";
  const isPickup = !order.shipping_street && Boolean(order.pickup_contact_name);
  const address = join([
    join([order.shipping_street, order.shipping_number]),
    order.shipping_complement,
    order.shipping_district,
    join([order.shipping_city, order.shipping_state], " / "),
    order.shipping_cep ? `CEP ${cep(order.shipping_cep)}` : "",
  ]);
  const companyAddress = c
    ? join([
        join([c.address_street, c.address_number]),
        c.address_complement,
        c.address_district,
        join([c.address_city, c.address_state], " / "),
        c.address_postal_code ? `CEP ${cep(c.address_postal_code)}` : "",
      ])
    : "";
  const code = order.id.slice(0, 8).toUpperCase();

  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>Comprovante do pedido #${esc(code)} · ${esc(storeName)}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:Arial,Helvetica,sans-serif;color:#111827;margin:0;padding:32px;font-size:13px;line-height:1.5}
  .page{max-width:760px;margin:0 auto}
  header{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #111827;padding-bottom:16px}
  h1{font-size:20px;margin:0 0 4px}
  h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#6b7280;margin:24px 0 8px}
  .muted{color:#6b7280}
  .right{text-align:right}
  .status{display:inline-block;padding:3px 10px;border-radius:999px;background:#ecfdf5;color:#047857;font-weight:bold;font-size:12px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:0 32px}
  table{width:100%;border-collapse:collapse}
  .info th{text-align:left;font-weight:normal;color:#6b7280;padding:3px 12px 3px 0;width:38%;vertical-align:top}
  .info td{padding:3px 0}
  .items th{text-align:left;border-bottom:1px solid #d1d5db;padding:8px 6px;font-size:12px;color:#6b7280}
  .items td{border-bottom:1px solid #f3f4f6;padding:8px 6px;vertical-align:top}
  .items .n{text-align:right;white-space:nowrap}
  .totals{margin-left:auto;width:300px;margin-top:8px}
  .totals td{padding:4px 6px}
  .totals .grand td{border-top:2px solid #111827;font-weight:bold;font-size:15px;padding-top:8px}
  footer{margin-top:32px;border-top:1px solid #e5e7eb;padding-top:12px;font-size:11px;color:#6b7280}
  .actions{text-align:center;margin-bottom:24px}
  .actions button{font:inherit;font-weight:bold;padding:10px 20px;border-radius:8px;border:0;background:#111827;color:#fff;cursor:pointer}
  @media print{body{padding:0}.actions{display:none}@page{margin:16mm}}
</style></head>
<body><div class="page">
<div class="actions"><button onclick="window.print()">Imprimir ou salvar em PDF</button></div>
<header>
  <div>
    <h1>${esc(storeName)}</h1>
    ${c?.legal_name && c.legal_name !== storeName ? `<div>${esc(c.legal_name)}</div>` : ""}
    ${c?.cnpj ? `<div>CNPJ ${esc(formatDocument(c.cnpj))}</div>` : ""}
    ${companyAddress ? `<div class="muted">${esc(companyAddress)}</div>` : ""}
    <div class="muted">${esc(join([c?.store_support_phone || c?.phone, c?.store_support_email || c?.institutional_email, c?.website], " · "))}</div>
  </div>
  <div class="right">
    <div class="muted">Comprovante do pedido</div>
    <h1>#${esc(code)}</h1>
    <div class="muted">${esc(dateTime(order.created_at))}</div>
    <div style="margin-top:6px"><span class="status">${esc(STATUS[order.status] ?? order.status)}</span></div>
  </div>
</header>

<div class="grid">
  <section>
    <h2>Cliente</h2>
    <table class="info">
      ${row("Nome", name)}
      ${row("CPF/CNPJ", formatDocument(order.customer_document))}
      ${row("E-mail", email)}
      ${row("Telefone", phone)}
    </table>
  </section>
  <section>
    <h2>${isPickup ? "Retirada" : "Entrega"}</h2>
    <table class="info">
      ${isPickup ? row("Quem retira", order.pickup_contact_name ?? "") : row("Endereço", address || "Não informado")}
      ${row("Envio", join([order.shipping_provider, order.shipping_service], " · "))}
      ${row("Frete", money(order.shipping_amount))}
    </table>
  </section>
</div>

<h2>Produtos</h2>
<table class="items">
  <thead><tr><th>Produto</th><th class="n">Qtd.</th><th class="n">Preço</th><th class="n">Total</th></tr></thead>
  <tbody>
  ${items
    .map(
      (
        i,
      ) => `<tr><td>${esc(i.name_snapshot)}${i.color ? `<div class="muted">Cor: ${esc(i.color)}</div>` : ""}</td>
    <td class="n">${i.qty}</td><td class="n">${money(i.unit_price)}</td><td class="n">${money(i.qty * Number(i.unit_price))}</td></tr>`,
    )
    .join("")}
  </tbody>
</table>
<table class="totals">
  <tr><td>Subtotal</td><td class="n right">${money(subtotal)}</td></tr>
  <tr><td>Frete</td><td class="n right">${money(order.shipping_amount)}</td></tr>
  ${discount > 0 ? `<tr><td>Descontos${order.coupon_code ? ` (cupom ${esc(order.coupon_code)})` : ""}</td><td class="n right">− ${money(discount)}</td></tr>` : ""}
  <tr class="grand"><td>Total</td><td class="n right">${money(order.total)}</td></tr>
</table>

<h2>Pagamento</h2>
<table class="info">
  ${row("Forma de pagamento", paymentSummary(order))}
  ${row("Situação", STATUS[order.status] ?? order.status)}
  ${row("Valor", money(order.total))}
  ${order.status === "paid" ? row("Confirmado em", dateTime(order.updated_at)) : ""}
  ${row("Código da transação", order.provider_transaction_nsu || order.provider_charge_id || order.provider_order_id || "")}
  ${order.provider_receipt_url ? `<tr><th>Recibo do pagamento</th><td><a href="${esc(order.provider_receipt_url)}">${esc(order.provider_receipt_url)}</a></td></tr>` : ""}
</table>

<footer>
  Pedido ${esc(order.id)} · Comprovante emitido em ${esc(dateTime(new Date().toISOString()))}.
  Este documento não é nota fiscal.
</footer>
</div></body></html>`;
}

/** Abre o comprovante numa janela nova, já com a opção de imprimir ou salvar em PDF. */
export function openReceipt(order: ReceiptOrder, company: ReceiptCompany | null): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.open();
  win.document.write(receiptHtml(order, company));
  win.document.close();
  return true;
}
