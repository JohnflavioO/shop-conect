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

describe("detalhe da origem e WhatsApp", () => {
  it("campanha do link e site anterior só quando a origem não é conhecida", async () => {
    const { visitDetail } = await fresh();
    const host = "loja.com.br";
    expect(visitDetail("?utm_source=instagram&utm_campaign=bio", "", host)).toEqual({
      campaign: "bio",
      referrer: null,
    });
    expect(visitDetail("?utm_source=newsletter", "", host).referrer).toBe("newsletter");
    expect(visitDetail("", "https://www.blog.com/x", host).referrer).toBe("blog.com");
    expect(visitDetail("", "", host)).toEqual({ campaign: null, referrer: null });
  });
  it("conta conversa com a loja, não compartilhamento", async () => {
    const { isWhatsAppChat } = await fresh();
    expect(isWhatsAppChat("https://wa.me/5585999990000?text=oi")).toBe(true);
    expect(isWhatsAppChat("https://api.whatsapp.com/send?phone=5585999990000")).toBe(true);
    expect(isWhatsAppChat("https://wa.me/?text=veja")).toBe(false);
    expect(isWhatsAppChat("https://instagram.com/loja")).toBe(false);
  });
});

describe("recordStoreEvent", () => {
  beforeEach(() => {
    rpc.mockReset();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ city: "Fortaleza", region: "CE" })),
    );
    rpc.mockResolvedValue({ error: null });
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, "", "/");
  });

  it("envia uma vez, com o mesmo código de visita em toda a aba", async () => {
    const { recordStoreEvent } = await fresh();
    await recordStoreEvent("visit");
    await recordStoreEvent("visit");
    await recordStoreEvent("product_view", { productId: "p1" });
    expect(rpc).toHaveBeenCalledTimes(2);
    const calls = rpc.mock.calls as unknown as [string, Record<string, unknown>][];
    expect(calls[0]![1]).toMatchObject({
      p_store: "loja-1",
      p_type: "visit",
      p_source: "direto",
      p_city: "Fortaleza",
      p_region: "CE",
    });
    expect(calls[1]![1]).toEqual({
      p_store: "loja-1",
      p_session: expect.any(String),
      p_type: "product_view",
      p_product: "p1",
    });
    expect(calls[0]![1]["p_session"]).toBe(calls[1]![1]["p_session"]);
  });

  it("sem a cidade a visita conta do mesmo jeito", async () => {
    const { recordStoreEvent } = await fresh();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sem rede")));
    await recordStoreEvent("visit");
    expect(rpc).toHaveBeenCalledWith(
      "record_store_event",
      expect.objectContaining({ p_type: "visit", p_city: null, p_region: null }),
    );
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
