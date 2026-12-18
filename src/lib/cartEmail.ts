/** E-mail de carrinho abandonado: assunto, HTML e texto puro. Sem dependência de servidor. */

export type CartEmailItem = {
  name: string;
  slug: string;
  qty: number;
  color?: string | null;
  image?: string | null;
};

export type CartEmailInput = {
  storeName: string;
  /** Início do endereço da loja, sem barra no fim (https://loja.shopconect.com.br). */
  storeUrl: string;
  customerName?: string | null;
  items: CartEmailItem[];
  unsubscribeUrl: string;
};

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Imagem relativa da loja vira endereço completo; qualquer outra coisa que não seja https some. */
export function absoluteImage(image: string | null | undefined, storeUrl: string): string | null {
  if (!image) return null;
  if (image.startsWith("https://")) return image;
  if (image.startsWith("/") && !image.startsWith("//")) return storeUrl + image;
  return null;
}

export function abandonedCartEmail(input: CartEmailInput) {
  const store = input.storeName.trim() || "a loja";
  const firstName = (input.customerName ?? "").trim().split(" ")[0] ?? "";
  const cartUrl = `${input.storeUrl}/carrinho`;
  const subject = `${firstName ? firstName + ", seus" : "Seus"} itens continuam no carrinho da ${store}`;
  const items = input.items.slice(0, 10);
  const itemText = (item: CartEmailItem) =>
    `${item.qty}× ${item.name || item.slug}${item.color ? ` (cor ${item.color})` : ""}`;

  const rows = items
    .map((item) => {
      const image = absoluteImage(item.image, input.storeUrl);
      return `<tr>
  <td width="64" style="padding:8px 12px 8px 0;vertical-align:middle">${
    image
      ? `<img src="${escapeHtml(image)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:cover;border-radius:8px;border:1px solid #e5e7eb">`
      : ""
  }</td>
  <td style="padding:8px 0;font-size:15px;color:#111827;vertical-align:middle">${escapeHtml(itemText(item))}</td>
</tr>`;
    })
    .join("");

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px">
<tr><td style="font-size:20px;font-weight:bold;color:#111827;padding-bottom:16px">${escapeHtml(store)}</td></tr>
<tr><td style="font-size:16px;line-height:1.5;color:#374151;padding-bottom:16px">
Olá${firstName ? ", " + escapeHtml(firstName) : ""}! Você deixou estes produtos no carrinho. Eles continuam guardados para você:
</td></tr>
<tr><td><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows}</table></td></tr>
<tr><td style="padding:24px 0 8px">
<a href="${escapeHtml(cartUrl)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:14px 24px;border-radius:8px">Finalizar compra</a>
</td></tr>
<tr><td style="font-size:14px;line-height:1.5;color:#6b7280;padding-top:8px">
Entre com a mesma conta para ver o carrinho. Os preços e o estoque são conferidos na hora de pagar.
</td></tr>
</table>
<p style="max-width:560px;font-size:12px;line-height:1.5;color:#9ca3af;margin:16px auto 0">
Você recebeu este e-mail porque tem uma conta em ${escapeHtml(store)} e deixou itens no carrinho.
<a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6b7280">Não quero mais receber estes lembretes</a>.
</p>
</td></tr></table>
</body></html>`;

  const text = [
    `Olá${firstName ? ", " + firstName : ""}!`,
    `Você deixou estes produtos no carrinho da ${store}:`,
    ...items.map((item) => `- ${itemText(item)}`),
    `Finalize a compra: ${cartUrl}`,
    "Entre com a mesma conta para ver o carrinho. Os preços e o estoque são conferidos na hora de pagar.",
    `Não quer mais receber estes lembretes? ${input.unsubscribeUrl}`,
  ].join("\n\n");

  return { subject, html, text };
}
