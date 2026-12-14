import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.hoisted(() => ({ data: null as unknown }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "u1" } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      signOut: async () => ({}),
    },
    rpc: async () => ({ data: rpc.data, error: null }),
  }),
}));
const { PartnerArea } = await import("./PartnerArea");

const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PartnerArea />
    </QueryClientProvider>,
  );

describe("área do parceiro", () => {
  it("mostra link, lojas e comissões do parceiro", async () => {
    rpc.data = {
      name: "João Parceiro",
      code: "joao",
      commission_pct: 20,
      stores: [
        {
          name: "Loja Indicada",
          slug: "loja-indicada",
          plan: "Essencial",
          store_status: "active",
          subscription_status: "active",
          linked_at: "2027-01-05T12:00:00Z",
        },
      ],
      months: [{ month: "2027-01", paid_cents: 5990, commission_cents: 1198 }],
    };
    mount();
    expect(await screen.findByText("Olá, João!")).toBeTruthy();
    expect(screen.getByText(/criar-loja\?ref=joao/)).toBeTruthy();
    expect(screen.getByText("Loja Indicada")).toBeTruthy();
    expect(screen.getByText("Pagando")).toBeTruthy();
    expect(screen.getByText("jan/2027")).toBeTruthy();
  });
  it("conta que não é parceiro não vê dados", async () => {
    rpc.data = null;
    mount();
    expect(await screen.findByText("Esta conta não é de parceiro ativo")).toBeTruthy();
  });
});
