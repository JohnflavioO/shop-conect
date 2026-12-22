export type PerformanceTotals = {
  visits: number;
  product_views: number;
  carts: number;
  checkouts: number;
  payments: number;
  paid: number;
};
export type StorePerformance = {
  /** Primeiro evento medido; null = ainda sem visitas. */
  since: string | null;
  previous_from: string;
  current: PerformanceTotals;
  previous: PerformanceTotals;
  sources: { key: string; visits: number }[];
  devices: { key: string; visits: number }[];
  products: { id: string; name: string; views: number; carts: number; sold: number }[];
};

/** Visitas mínimas a um produto para dizer que ele é visto e não vende. */
export const MANY_VIEWS = 20;

export const percent = (part: number, total: number) =>
  total > 0 ? Math.round((part / total) * 100) : 0;

/** Só compara quando o período anterior inteiro já foi medido. */
export const canCompare = (d: Pick<StorePerformance, "since" | "previous_from">) =>
  !!d.since && new Date(d.since).getTime() <= new Date(d.previous_from).getTime();

/** "+20%", "-10%", "sem mudança" ou null (sem base para comparar). */
export function change(current: number, previous: number): string | null {
  if (previous <= 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return pct === 0 ? "sem mudança" : `${pct > 0 ? "+" : ""}${pct}%`;
}

export const funnelSteps = (t: PerformanceTotals) => [
  { label: "Visitaram a loja", value: t.visits },
  { label: "Viram um produto", value: t.product_views },
  { label: "Colocaram no carrinho", value: t.carts },
  { label: "Abriram a finalização", value: t.checkouts },
  { label: "Foram para o pagamento", value: t.payments },
];

/** Etapa com a maior perda de visitas, a partir de um volume que diga alguma coisa. */
export function biggestDrop(
  t: PerformanceTotals,
): { from: string; to: string; lost: number } | null {
  if (t.visits < MANY_VIEWS) return null;
  const steps = funnelSteps(t);
  let worst: { from: string; to: string; lost: number } | null = null;
  for (let i = 1; i < steps.length; i++) {
    const before = steps[i - 1]!;
    const lost = 100 - percent(steps[i]!.value, before.value);
    if (before.value > 0 && lost > 0 && (!worst || lost > worst.lost))
      worst = { from: before.label, to: steps[i]!.label, lost };
  }
  return worst;
}
