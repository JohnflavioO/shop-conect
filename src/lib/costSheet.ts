import { toCsv } from "@/lib/csv";
import { norm, parseCsv, parseNumber, type RowIssue } from "@/lib/productSheet";

/** Linha válida da planilha de custos (custo e/ou preço de venda de um SKU da loja). */
export type CostRow = { line: number; sku: string; cost: number | null; price: number | null };
export type CostSheetResult = { rows: CostRow[]; issues: RowIssue[] };

const ALIASES = {
  sku: ["sku", "codigo sku", "codigo", "cod", "referencia", "ref", "codigo do produto"],
  cost: ["custo", "preco de custo", "preco custo", "valor de custo", "custo unitario"],
  price: ["preco de venda", "preco venda", "valor de venda", "valor final", "preco final", "preco"],
} as const;

const find = (names: string[], aliases: readonly string[]) => {
  for (const a of aliases) {
    const i = names.indexOf(a);
    if (i >= 0) return i;
  }
  return -1;
};

/**
 * Lê a planilha de custos (CSV do Excel, com ; ou ,). Precisa da coluna de SKU e de custo ou
 * preço de venda. Linhas com problema viram avisos e ficam de fora; `knownSkus` são os SKUs
 * da loja (em maiúsculas).
 */
export function readCostSheet(
  text: string,
  knownSkus: Set<string>,
): CostSheetResult | { error: string } {
  const [header, ...lines] = parseCsv(text);
  if (!header) return { error: "A planilha está vazia." };
  const names = header.map(norm);
  const col = {
    sku: find(names, ALIASES.sku),
    cost: find(names, ALIASES.cost),
    price: find(names, ALIASES.price),
  };
  if (col.sku < 0) return { error: 'A planilha precisa de uma coluna "sku".' };
  if (col.cost < 0 && col.price < 0)
    return { error: 'A planilha precisa de uma coluna "custo" ou "preco de venda".' };

  const rows: CostRow[] = [];
  const issues: RowIssue[] = [];
  const seen = new Set<string>();
  lines.forEach((cells, i) => {
    const line = i + 2;
    const sku = (cells[col.sku] ?? "").trim();
    const cost = col.cost < 0 ? null : parseNumber(cells[col.cost] ?? "");
    const price = col.price < 0 ? null : parseNumber(cells[col.price] ?? "");
    const problem = !sku
      ? "sem SKU"
      : !knownSkus.has(sku.toUpperCase())
        ? `SKU "${sku}" não encontrado na loja`
        : seen.has(sku.toUpperCase())
          ? `SKU "${sku}" repetido na planilha`
          : Number.isNaN(cost) || (cost !== null && cost < 0)
            ? "custo inválido"
            : Number.isNaN(price) || (price !== null && price <= 0)
              ? "preço de venda inválido"
              : cost === null && price === null
                ? "sem custo nem preço"
                : null;
    if (problem) {
      issues.push({ line, message: problem });
      return;
    }
    seen.add(sku.toUpperCase());
    rows.push({ line, sku, cost, price });
  });
  return { rows, issues };
}

/** Lucro e margem sobre o preço de venda (null sem custo ou sem preço). */
export function marginOf(price: number | null, cost: number | null) {
  if (price == null || cost == null || price <= 0) return null;
  const profit = Math.round((price - cost) * 100) / 100;
  return { profit, pct: Math.round((profit / price) * 1000) / 10 };
}

export type CostExportRow = {
  sku: string | null;
  name: string;
  cost: number | null;
  price: number | null;
};

/** Planilha de custos da loja: abre no Excel e volta pela importação. */
export function costsToCsv(rows: CostExportRow[]) {
  return toCsv(
    ["sku", "nome", "custo", "preco de venda", "lucro", "margem %"],
    rows.map((r) => {
      const m = marginOf(r.price, r.cost);
      return [
        r.sku ?? "",
        r.name,
        r.cost ?? "",
        r.price ?? "",
        m ? m.profit : "",
        m ? String(m.pct).replace(".", ",") : "",
      ];
    }),
  );
}
