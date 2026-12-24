import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.hoisted(() => ({ data: null as unknown, account: null as unknown }));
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
    rpc: async (name: string) => ({
      data:
        name === "my_partner_funnel"
          ? {
              last_30_days: { clicks: 7, signups: 3, stores: 1 },
              total: { clicks: 9, signups: 4, stores: 2 },
            }
          : name === "my_partner_account"
            ? rpc.account
            : rpc.data,
      error: null,
    }),
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve({
            data: [
              {
                id: "k1",
                kind: "message",
                title: "Primeira abordagem",
                body: "Oi! Sou {parceiro}: {link}",
                channel: "whatsapp",
                file_url: null,
                sort_order: 0,
                published: true,
              },
              {
                id: "k2",
                kind: "pitch",
                title: "Por que a Shopconect",
                body: "Sem comissão por venda.",
                channel: null,
                file_url: null,
                sort_order: 0,
                published: true,
              },
            ],
            error: null,
          }).then(ok),
      };
      return chain;
    },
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
    rpc.account = {
      name: "João Parceiro",
      email: "joao@teste.test",
      phone: null,
      avatar_path: null,
      pay_day: 10,
      account: null,
      months: [
        {
          month: "2027-01",
          open_cents: 1198,
          paid_cents: 0,
          due_on: "2027-02-10",
          paid_on: null,
          closed: true,
        },
      ],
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
    expect(await screen.findByText("Seu link nos últimos 30 dias")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Kit de vendas/ }));
    expect(await screen.findByText(/Oi! Sou João: .*criar-loja\?ref=joao/)).toBeTruthy();
    expect(screen.getByText("Enviar no WhatsApp").closest("a")?.getAttribute("href")).toMatch(
      /^https:\/\/wa\.me\/\?text=/,
    );
    expect(screen.getByText("Por que a Shopconect")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Resumo/ }));
    expect(await screen.findByText("Previsto para 10/02/2027")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cadastrar chave Pix" }));
    expect(await screen.findByText("Conta para receber")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Nome do titular"), {
      target: { value: "João Parceiro" },
    });
    fireEvent.change(screen.getByLabelText("CPF ou CNPJ do titular"), { target: { value: "123" } });
    fireEvent.submit(screen.getByRole("button", { name: "Salvar conta" }).closest("form")!);
    expect(screen.getByRole("alert").textContent).toMatch(/CPF ou CNPJ válido/);
  });
  it("conta que não é parceiro não vê dados", async () => {
    rpc.data = null;
    mount();
    expect(await screen.findByText("Esta conta não é de parceiro ativo")).toBeTruthy();
  });
});
