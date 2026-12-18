import { describe, expect, it } from "vitest";
import { marginOf, readCostSheet } from "./costSheet";

const known = new Set(["OC-1", "OC-2", "OC-3"]);

describe("planilha de custos", () => {
  it("lê custo e preço, aceita vírgula e separa as linhas com problema", () => {
    const csv = [
      "SKU;Nome;Preço de custo;Preço de venda",
      "oc-1;Óculos A;R$ 20,50;59,90",
      "OC-2;Óculos B;;49,90",
      "OC-9;Não existe;10;20",
      "OC-1;Repetido;10;20",
      "OC-3;Ruim;abc;20",
      ";Sem sku;10;20",
    ].join("\n");
    const r = readCostSheet(csv, known);
    if ("error" in r) throw new Error(r.error);
    expect(r.rows).toEqual([
      { line: 2, sku: "oc-1", cost: 20.5, price: 59.9 },
      { line: 3, sku: "OC-2", cost: null, price: 49.9 },
    ]);
    expect(r.issues.map((i) => i.line)).toEqual([4, 5, 6, 7]);
  });
  it("exige SKU e custo ou preço", () => {
    expect(readCostSheet("nome;custo\nA;10", known)).toEqual({
      error: 'A planilha precisa de uma coluna "sku".',
    });
    expect(readCostSheet("sku;nome\nOC-1;A", known)).toHaveProperty("error");
  });
  it("calcula lucro e margem sobre o preço de venda", () => {
    expect(marginOf(59.9, 20.5)).toEqual({ profit: 39.4, pct: 65.8 });
    expect(marginOf(40, 50)).toEqual({ profit: -10, pct: -25 });
    expect(marginOf(40, null)).toBeNull();
  });
});
