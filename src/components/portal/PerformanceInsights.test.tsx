// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PerformanceInsights } from "./PerformanceInsights";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("@/components/portal/ShareLinksCard", () => ({
  ShareLinksCard: () => <p>Links para divulgar</p>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, params }: { children: ReactNode; params: { secao: string } }) => (
    <a href={`/admin/${params.secao}`}>{children}</a>
  ),
}));

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PerformanceInsights days={7} />
    </QueryClientProvider>,
  );
afterEach(cleanup);

describe("Desempenho completo", () => {
  it("sem o recurso: convite para o Venda+, sem relatório nem links", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "SC001", message: "Venda+" } });
    show();
    expect((await screen.findByRole("link", { name: "Ver planos" })).getAttribute("href")).toBe(
      "/admin/plano",
    );
    expect(screen.queryByText("Últimas visitas")).toBeNull();
    expect(screen.queryByText("Links para divulgar")).toBeNull();
  });

  it("com o recurso: relatório e links", async () => {
    const empty = { origins: [], campaigns: [], places: [], banners: [], categories: [] };
    rpc.mockResolvedValue({
      data: { ...empty, whatsapp: 0, searches: [], recent: [] },
      error: null,
    });
    show();
    expect(await screen.findByText("Últimas visitas")).toBeTruthy();
    expect(screen.getByText("Links para divulgar")).toBeTruthy();
    expect(screen.queryByText("Ver planos")).toBeNull();
  });

  it("falha comum não vira aviso de plano", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "500", message: "x" } });
    show();
    expect(await screen.findByText(/Não foi possível carregar os cliques/)).toBeTruthy();
    expect(screen.queryByText("Ver planos")).toBeNull();
  });
});
