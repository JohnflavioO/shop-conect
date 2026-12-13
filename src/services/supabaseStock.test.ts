import { describe, it, expect, vi } from "vitest";
import {
  createSupabaseCatalog,
  fromSupabase,
  isMissingStockColumn,
  type SbProductRow,
} from "./supabaseCatalog";

// Os testes leem o catálogo de uma loja fixa (o endereço de teste não tem loja).
vi.mock("@/lib/currentStore", () => ({ currentStoreId: async () => "loja-teste" }));

const base: SbProductRow = {
  id: "p1",
  name: "X",
  brand: null,
  sku: null,
  category: "C",
  description: null,
  status: "published",
  row_version: 1,
};

function fakeClient(
  responses: Record<string, { data: unknown; error: unknown }[]>,
  selects: string[],
) {
  const chain = (table: string, sel: string) => {
    selects.push(`${table}:${sel}`);
    const queue = responses[table] ?? [];
    const r = queue.shift() ?? { data: null, error: { code: "42P01", message: "table missing" } };
    const c: Record<string, unknown> = {};
    for (const k of ["eq", "order"]) c[k] = () => c;
    c["maybeSingle"] = () => Promise.resolve(r);
    c["then"] = (f: (v: unknown) => unknown) => Promise.resolve(r).then(f);
    return c;
  };
  return () =>
    ({ from: (table: string) => ({ select: (sel: string) => chain(table, sel) }) }) as never;
}

describe("estoque no catálogo Supabase", () => {
  it("lê stock_quantity quando existe", () => {
    expect(fromSupabase({ ...base, stock_quantity: 3 }).stock).toBe(3);
    expect(fromSupabase({ ...base, stock_quantity: 0 }).inStock).toBe(false);
  });
  it("estoque não informado continua null", () => {
    expect(fromSupabase({ ...base, stock_quantity: null }).stock).toBeNull();
    expect(fromSupabase(base).inStock).toBeNull();
  });
  it("seleciona stock_quantity e refaz sem ele se a coluna não existir (0004 pendente)", async () => {
    const selects: string[] = [];
    const sb = fakeClient(
      {
        products: [
          {
            data: null,
            error: { code: "42703", message: "column products.colors_enabled does not exist" },
          },
          {
            data: null,
            error: { code: "42703", message: "column products.stock_quantity does not exist" },
          },
          { data: [base], error: null },
        ],
        platform_settings: [{ data: null, error: { code: "42P01", message: "table missing" } }],
      },
      selects,
    );
    const list = await createSupabaseCatalog(sb).listPublished();
    expect(selects.some((s) => s.includes("products:") && s.includes("stock_quantity"))).toBe(true);
    expect(selects.some((s) => s.startsWith("products:") && !s.includes("stock_quantity"))).toBe(
      true,
    );
    expect(list[0]!.stock).toBeNull();
  });
  it("sem as colunas de cores, mantém o estoque e lista sem cores", async () => {
    const selects: string[] = [];
    const sb = fakeClient(
      {
        products: [
          {
            data: null,
            error: { code: "42703", message: "column products.colors_enabled does not exist" },
          },
          { data: [{ ...base, stock_quantity: 4 }], error: null },
        ],
        platform_settings: [{ data: null, error: { code: "42P01", message: "table missing" } }],
      },
      selects,
    );
    const list = await createSupabaseCatalog(sb).listPublished();
    expect(selects.filter((s) => s.startsWith("products:"))).toHaveLength(2);
    expect(list[0]!.stock).toBe(4);
    expect(list[0]!.colorsEnabled).toBe(false);
  });
  it("lê as cores e descarta entradas inválidas", () => {
    const product = fromSupabase({
      ...base,
      colors_enabled: true,
      color_options: [
        { name: "Preto", hex: "#111111", available: true, image: "https://x/1.jpg" },
        { name: "Sem tom" },
        { name: "Vermelho", hex: "#b91c1c", available: false, image: "http://inseguro" },
      ],
    });
    expect(product.colorsEnabled).toBe(true);
    expect(product.colors).toEqual([
      { name: "Preto", hex: "#111111", available: true, image: "https://x/1.jpg" },
      { name: "Vermelho", hex: "#b91c1c", available: false, image: null },
    ]);
  });
  it("outros erros propagam", async () => {
    const sb = fakeClient(
      {
        products: [{ data: null, error: { code: "42501", message: "permission denied" } }],
        platform_settings: [{ data: null, error: { code: "42P01", message: "table missing" } }],
      },
      [],
    );
    await expect(createSupabaseCatalog(sb).listPublished()).rejects.toThrow("permission denied");
    expect(isMissingStockColumn({ code: "42501" })).toBe(false);
  });
});
