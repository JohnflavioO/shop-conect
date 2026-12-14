import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) },
  }),
}));
const { PanelCampaignSlot } = await import("./PanelCampaignSlot");

const C = {
  id: "c1",
  title: "Venda+: mais produtos",
  body: "Texto",
  cta_label: "Ver o Venda+",
  link: "/admin/plano",
  image_url: "https://x/i.webp",
  image_alt: "Vitrine",
  dismissible: true,
};
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <p>antes</p>
      <PanelCampaignSlot />
      <p>depois</p>
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

describe("banner no painel", () => {
  it("mostra a campanha com imagem e texto alternativo", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ campaign: C })),
    );
    mount();
    expect(await screen.findByRole("heading", { name: "Venda+: mais produtos" })).toBeTruthy();
    expect(screen.getByAltText("Vitrine")).toBeTruthy();
  });
  it("sem campanha: nenhum espaço vazio", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ campaign: null })),
    );
    const { container } = mount();
    await waitFor(() => expect(container.querySelector(".animate-pulse")).toBeNull());
    expect(container.innerHTML).toBe("<p>antes</p><p>depois</p>");
  });
  it("rota falhando ou resposta inválida: painel segue, sem banner", async () => {
    for (const reply of [
      () => Promise.reject(new Error("rede")),
      async () => new Response("x", { status: 500 }),
      async () => new Response("nada"),
    ]) {
      vi.stubGlobal("fetch", vi.fn(reply));
      const { container, unmount } = mount();
      await waitFor(() => expect(container.querySelector(".animate-pulse")).toBeNull());
      expect(container.innerHTML).toBe("<p>antes</p><p>depois</p>");
      unmount();
    }
  });
  it("fechar some na hora e registra o fechamento", async () => {
    const f = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? Response.json({ ok: true }) : Response.json({ campaign: C }),
    );
    vi.stubGlobal("fetch", f);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Fechar campanha" }));
    expect(screen.queryByRole("heading", { name: "Venda+: mais produtos" })).toBeNull();
    await waitFor(() =>
      expect(
        f.mock.calls.some(([, i]) => i?.method === "POST" && String(i.body).includes("dismiss")),
      ).toBe(true),
    );
  });
});

describe("popup no painel", () => {
  const P = { ...C, id: "p1", format: "popup", title: "Venda+ no semestral", image_alt: "Arte" };
  it("abre o popup; fechar some e não abre de novo hoje", async () => {
    localStorage.clear();
    const f = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ ok: true })
        : Response.json({ campaign: null, popup: P }),
    );
    vi.stubGlobal("fetch", f);
    const { unmount } = mount();
    expect(await screen.findByRole("dialog", { name: "Venda+ no semestral" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(f.mock.calls.some(([, i]) => i?.method === "POST")).toBe(false);
    unmount();
    mount();
    await waitFor(() => expect(f).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("não mostrar mais registra o fechamento", async () => {
    localStorage.clear();
    const f = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? Response.json({ ok: true }) : Response.json({ popup: P }),
    );
    vi.stubGlobal("fetch", f);
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Não mostrar mais" }));
    await waitFor(() =>
      expect(
        f.mock.calls.some(([, i]) => i?.method === "POST" && String(i.body).includes("dismiss")),
      ).toBe(true),
    );
  });
});

describe("carrossel no painel", () => {
  it("vários banners: bolinhas para trocar; fechar um mostra o próximo", async () => {
    const D = { ...C, id: "c2", title: "Novos templates", image_alt: "Templates" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Response.json({ ok: true })
          : Response.json({ campaign: C, campaigns: [C, D], popup: null }),
      ),
    );
    mount();
    expect(await screen.findByRole("heading", { name: "Venda+: mais produtos" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Anúncio 2 de 2" }));
    expect(screen.getByRole("heading", { name: "Novos templates" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fechar campanha" }));
    expect(screen.getByRole("heading", { name: "Venda+: mais produtos" })).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
  });
});
