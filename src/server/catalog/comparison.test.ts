// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { comparisonProducts } from "./comparison";

const BEWE = "00000000-0000-4000-8000-000000000001";

/** Banco falso: a loja do endereço e os recursos que store_features devolveria. */
function fakeDb(storeId: string, comparison: boolean) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: async () => ({
      data: [{ id: "p1", name: "Produto", slug: "p1", status: "published" }],
      error: null,
    }),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return {
    rpc: (fn: string) => {
      if (fn === "storefront_store_id") return Promise.resolve({ data: storeId, error: null });
      return {
        maybeSingle: async () => ({ data: { comparison }, error: null }),
      };
    },
    from: () => chain,
  } as unknown as SupabaseClient;
}

describe("rota da comparação de produtos", () => {
  it("loja sem o recurso (Essencial sem liberação) é recusada", async () => {
    const r = await comparisonProducts(fakeDb("loja-essencial", false), "loja.shopconect.com.br");
    expect(r.status).toBe(403);
  });

  it("loja com o recurso (Venda+ ou liberação) recebe os produtos", async () => {
    const r = await comparisonProducts(fakeDb("loja-venda-mais", true), "loja.shopconect.com.br");
    expect(r.status).toBe(200);
    expect((r.body as { products: unknown[] }).products).toHaveLength(1);
  });

  it("a Bewê segue a mesma regra: sem o recurso, recusada", async () => {
    const r = await comparisonProducts(fakeDb(BEWE, false), "bewe.shopconect.com.br");
    expect(r.status).toBe(403);
  });
});
