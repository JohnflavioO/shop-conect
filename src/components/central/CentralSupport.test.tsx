import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) },
  }),
}));

const { CentralSupport } = await import("./CentralSupport");

afterEach(() => vi.unstubAllGlobals());

describe("CentralSupport", () => {
  it("mostra o motivo e tenta de novo", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ error: "Falta aplicar a migration 20270107." }, { status: 503 }),
      )
      .mockResolvedValueOnce(
        Response.json({ secretConfigured: false, enabled: false, connection_status: "unverified" }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <CentralSupport />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Falta aplicar a migration 20270107.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByText("Suporte no painel do lojista")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("resposta sem JSON informa o código do erro", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>", { status: 500 })),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <CentralSupport />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("O servidor respondeu com erro 500 sem detalhes.")).toBeTruthy();
  });
});
