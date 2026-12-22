import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn(async () => ({ error: null as unknown })));
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({ rpc }),
}));
vi.mock("@/lib/currentStore", () => ({ currentStoreId: async () => "loja-1" }));

async function fresh() {
  vi.resetModules();
  return import("./storeEvents");
}

describe("visitSource", () => {
  it("lê o link, o site anterior e o acesso direto", async () => {
    const { visitSource } = await fresh();
    const host = "loja.shopconect.com.br";
    expect(visitSource("?utm_source=Instagram", "", host)).toBe("instagram");
    expect(visitSource("?utm_source=newsletter", "", host)).toBe("outro");
    expect(visitSource("?gclid=1", "", host)).toBe("google");
    expect(visitSource("?fbclid=1", "https://l.instagram.com/", host)).toBe("instagram");
    expect(visitSource("?fbclid=1", "", host)).toBe("facebook");
    expect(visitSource("", "https://www.google.com/", host)).toBe("google");
    expect(visitSource("", "https://blog.com/", host)).toBe("outro");
    expect(visitSource("", `https://${host}/catalogo`, host)).toBe("direto");
    expect(visitSource("", "", host)).toBe("direto");
  });
});

describe("recordStoreEvent", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ error: null });
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("envia uma vez, com o mesmo código de visita em toda a aba", async () => {
    const { recordStoreEvent } = await fresh();
    await recordStoreEvent("visit");
    await recordStoreEvent("visit");
    await recordStoreEvent("product_view", "p1");
    expect(rpc).toHaveBeenCalledTimes(2);
    const calls = rpc.mock.calls as unknown as [string, Record<string, unknown>][];
    expect(calls[0]![1]).toMatchObject({ p_store: "loja-1", p_type: "visit", p_source: "direto" });
    expect(calls[1]![1]).toMatchObject({ p_product: "p1", p_source: null, p_device: null });
    expect(calls[0]![1]["p_session"]).toBe(calls[1]![1]["p_session"]);
  });

  it("não conta quem recusou a medição nem o painel", async () => {
    const { recordStoreEvent } = await fresh();
    localStorage.setItem("bewe-analytics-consent", "denied");
    await recordStoreEvent("visit");
    localStorage.clear();
    window.history.replaceState(null, "", "/admin/produtos");
    await recordStoreEvent("visit");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("falha na medição nunca chega à loja", async () => {
    const { recordStoreEvent } = await fresh();
    rpc.mockRejectedValue(new Error("sem rede"));
    await expect(recordStoreEvent("checkout")).resolves.toBeUndefined();
  });
});
