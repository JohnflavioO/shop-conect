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
      commission_pct: null,
      plans: [
        {
          id: "p1",
          name: "Essencial",
          price_monthly: 59.9,
          semiannual_discount_pct: 0,
          commission_pct: 20,
          monthly_commission_cents: 1198,
          semiannual_commission_cents: null,
        },
      ],
      payments: [
        {
          store: "Loja Indicada",
          plan: "Essencial",
          billing_cycle: "monthly",
          paid_at: "2027-01-10T12:00:00Z",
          paid_cents: 5990,
          pct: 20,
          commission_cents: 1198,
        },
      ],
      stores: [
        {
          name: "Loja Indicada",
          slug: "loja-indicada",
          plan: "Essencial",
          store_status: "active",
          subscription_status: "active",
          linked_at: "2027-01-05T12:00:00Z",
          paid_this_month: false,
        },
      ],
      months: [{ month: "2027-01", payments: 1, paid_cents: 5990, commission_cents: 1198 }],
    };
    mount();
    expect(await screen.findByText("Olá, João!")).toBeTruthy();
    expect(screen.getByText(/criar-loja\?ref=joao/)).toBeTruthy();
    expect(screen.getAllByText("Loja Indicada").length).toBeGreaterThan(0);
    expect(screen.getByText("Pagando")).toBeTruthy();
    expect(screen.getByText("jan/2027")).toBeTruthy();
    expect(screen.getByText("Quanto você ganha por plano")).toBeTruthy();
    expect(screen.getByText("Aguardando o pagamento do mês")).toBeTruthy();
    expect(screen.getByText("Últimas comissões confirmadas")).toBeTruthy();
  });
  it("conta que não é parceiro não vê dados", async () => {
    rpc.data = null;
    mount();
    expect(await screen.findByText("Esta conta não é de parceiro ativo")).toBeTruthy();
  });
});
