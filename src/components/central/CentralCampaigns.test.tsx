import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) },
  }),
}));
const { CentralCampaigns } = await import("./CentralCampaigns");

const ESS = "11111111-1111-4111-8111-111111111111";
const ready = {
  id: "c1",
  status: "draft",
  title: "Venda+: mais produtos e templates",
  body: "Até 150 produtos e 3 templates por R$ 139,00/mês.",
  cta_label: "Ver o Venda+",
  link: "/admin/plano",
  image_url: "https://x/i.webp",
  image_alt: "Vitrine com templates",
  plan_ids: [ESS],
  store_statuses: ["ativa"],
  starts_at: "2026-12-15T00:00:00Z",
  ends_at: "2027-01-31T00:00:00Z",
  priority: 10,
  dismissible: true,
  max_impressions_per_store: 20,
};
function mount(campaign = ready) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ campaigns: [campaign], plans: [{ id: ESS, name: "Essencial" }] }),
    ),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CentralCampaigns />
    </QueryClientProvider>,
  );
}
afterEach(() => vi.unstubAllGlobals());

describe("Central > Campanhas no painel", () => {
  it("prévia real no computador e em 390px; publicar só depois de conferir", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const banners = screen.getAllByRole("complementary", { name: "Campanha da Shopconect" });
    expect(banners).toHaveLength(2);
    for (const b of banners) {
      expect(within(b).getByRole("heading", { name: ready.title })).toBeTruthy();
      expect(within(b).getByAltText(ready.image_alt)).toBeTruthy();
      expect(within(b).getByRole("link", { name: "Ver o Venda+" })).toBeTruthy();
    }
    expect(banners[1]!.parentElement!.className).toContain("w-[390px]");
    const publish = screen.getByRole("button", { name: "Publicar" }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Conferi a prévia no computador e em 390px"));
    expect(publish.disabled).toBe(false);
  });

  it("sem texto alternativo não publica, mesmo com prévia conferida", async () => {
    mount({ ...ready, image_alt: "" });
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    fireEvent.click(screen.getByLabelText("Conferi a prévia no computador e em 390px"));
    expect((screen.getByRole("button", { name: "Publicar" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Texto alternativo da imagem é obrigatório.",
    );
  });
});
