import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";

// Banco que nunca responde: o painel fica com o plano "carregando" para sempre.
const never = () => new Promise(() => {});
vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    auth: {
      getUser: never,
      getSession: async () => ({ data: { session: { access_token: "t" } } }),
      signOut: async () => ({}),
    },
    rpc: never,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: never }) }) }),
  }),
}));

const { PortalLayout, portalStoreName } = await import("./PortalLayout");
const { portals } = await import("./portals");

function mount() {
  const root = createRootRoute();
  const admin = createRoute({
    getParentRoute: () => root,
    path: "/admin",
    component: () => (
      <PortalLayout title={portals.admin.title} base="/admin" sections={portals.admin.sections} />
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([admin]),
    history: createMemoryHistory({ initialEntries: ["/admin"] }),
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("painel do lojista", () => {
  it("abre com o plano ainda carregando (antes quebrava em store_name)", async () => {
    vi.stubGlobal("fetch", vi.fn(never));
    mount();
    expect(await screen.findByTitle("Sua loja")).toBeTruthy();
  });

  it("abre mesmo com a rota de suporte falhando ou respondendo lixo", async () => {
    for (const reply of [
      () => Promise.reject(new Error("rede")),
      async () => new Response("<html>", { status: 500 }),
      async () => new Response("não é json", { status: 200 }),
      async () => Response.json({ enabled: true, script: 123 }),
    ]) {
      vi.stubGlobal("fetch", vi.fn(reply));
      const { unmount } = mount();
      expect(await screen.findByTitle("Sua loja")).toBeTruthy();
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      expect(screen.queryByRole("button", { name: /Suporte da Shopconect/ })).toBeNull();
      unmount();
    }
  });

  it("nome do topo nunca quebra", () => {
    expect(portalStoreName(false, undefined)).toBe("Sua loja");
    expect(portalStoreName(false, null)).toBe("Sua loja");
    expect(portalStoreName(false, { store_name: "  " })).toBe("Sua loja");
    expect(portalStoreName(false, { store_name: "Loja da Maria" })).toBe("Loja da Maria");
    expect(portalStoreName(true, undefined)).toBe("Bewê Acessórios");
  });
});
