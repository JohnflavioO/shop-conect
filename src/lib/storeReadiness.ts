/** Passos para uma loja nova poder vender de ponta a ponta. Vale para toda loja. */
export type ReadinessInput = {
  /** null = ainda carregando ou indisponível. */
  canSell: boolean | null;
  shippingMissing: string[] | null;
  publishedProducts: number | null;
  whatsapp: string | null | undefined;
};

export type ReadinessStep = {
  key: "payment" | "shipping" | "product" | "whatsapp";
  label: string;
  hint: string;
  to: string;
  done: boolean | null;
};

export function readinessSteps(i: ReadinessInput): ReadinessStep[] {
  return [
    {
      key: "payment",
      label: "Conectar meio de pagamento",
      hint: "Sem ele a loja não finaliza venda.",
      to: "/admin/meios-de-pagamento",
      done: i.canSell,
    },
    {
      key: "shipping",
      label: "Configurar entregas",
      hint: i.shippingMissing?.[0] ?? "Retirada, motoboy ou transportadora.",
      to: "/admin/entregas",
      done: i.shippingMissing === null ? null : i.shippingMissing.length === 0,
    },
    {
      key: "product",
      label: "Publicar o primeiro produto",
      hint: "Com foto, preço, peso e medidas.",
      to: "/admin/produtos",
      done: i.publishedProducts === null ? null : i.publishedProducts > 0,
    },
    {
      key: "whatsapp",
      label: "Informar o WhatsApp da loja",
      hint: "O cliente combina a entrega e tira dúvidas por ele.",
      to: "/admin/redes-e-whatsapp",
      done: i.whatsapp === undefined ? null : Boolean(i.whatsapp?.trim()),
    },
  ];
}

export const readinessDone = (steps: ReadinessStep[]) =>
  steps.filter((s) => s.done === true).length;
