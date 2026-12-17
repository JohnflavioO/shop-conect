import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const product = (n: number, extra: Record<string, unknown> = {}) => ({
  slug: `p-${n}`,
  name: `Óculos ${n}`,
  brand: "Bewê",
  sku: `OCU-${n}`,
  category: "Óculos de Sol",
  description: "",
  customerPrice: 49.9,
  images: ["https://x/i.jpg"],
  stock: 3,
  weightKg: null,
  heightCm: null,
  widthCm: null,
  lengthCm: null,
  stockConfirmed: true,
  status: "published",
  rowVersion: 1,
  colorsEnabled: false,
  colors: [],
  ...extra,
});
const products = Array.from({ length: 30 }, (_, i) => product(i + 1));

vi.mock("@/services/supabaseCatalog", () => ({
  createSupabaseCatalog: () => ({ listAdmin: async () => products }),
}));
vi.mock("@/lib/myStorePlan", () => ({ useStoreSiteUrl: () => "https://bewe.shopconect.com.br" }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({}), isSupabaseConfigured: () => true }));
vi.mock("@/components/portal/ProductCategoryField", () => ({ ProductCategoryField: () => null }));

const { Route } = await import("./admin.produtos");

describe("/admin/produtos: editar", () => {
  it("abre o formulário do produto clicado e leva a tela até ele", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const Page = Route.options.component!;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Page />
      </QueryClientProvider>,
    );
    const buttons = await screen.findAllByRole("button", { name: /Editar/ });
    fireEvent.click(buttons[25]!);
    expect(await screen.findByRole("heading", { name: "Editar produto" })).toBeTruthy();
    expect((screen.getByDisplayValue("Óculos 26") as HTMLInputElement).value).toBe("Óculos 26");
    expect(scroll).toHaveBeenCalled();
  });
});

describe("/admin/produtos: erro ao salvar", () => {
  it("mostra o motivo fixo no formulário, sem depender do aviso que some", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const Page = Route.options.component!;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Page />
      </QueryClientProvider>,
    );
    const buttons = await screen.findAllByRole("button", { name: /Editar/ });
    fireEvent.click(buttons[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Salvar produto" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Não foi salvo: .*peso, altura, largura e comprimento/);
  });
});
