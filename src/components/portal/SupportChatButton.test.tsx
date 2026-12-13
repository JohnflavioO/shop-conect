import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) },
  }),
}));

const { SupportChatButton } = await import("./SupportChatButton");

function mount(body: object) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body)),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SupportChatButton />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.querySelectorAll("script[data-tendi-key]").forEach((s) => s.remove());
  delete window.TendiDeskWebchat;
});

const ON = {
  enabled: true,
  publicKey: "0123456789abcdef0123456789abcdef",
  script: "https://tendidesk.com.br/webchat.js",
  identity: "abc.def",
  humanAllowed: false,
};

describe("SupportChatButton", () => {
  it("chat desligado na Central: nada aparece e nenhum script é carregado", async () => {
    const { container } = mount({ enabled: false });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
    expect(document.querySelector("script[data-tendi-key]")).toBeNull();
  });

  it("ligado: ícone na barra e widget embutido carregado só de tendidesk.com.br", async () => {
    mount(ON);
    expect(await screen.findByRole("button", { name: "Suporte da Shopconect" })).toBeTruthy();
    const script = document.querySelector("script[data-tendi-key]") as HTMLScriptElement;
    expect(script.src).toBe("https://tendidesk.com.br/webchat.js");
    expect(script.getAttribute("data-mode")).toBe("embedded");
  });

  it("script de outro domínio vindo do servidor é recusado", async () => {
    const { container } = mount({ ...ON, script: "https://evil.example/webchat.js" });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
    expect(document.querySelector("script[data-tendi-key]")).toBeNull();
  });

  it("selo de não lidas vem do widget e a primeira identidade é a do servidor", async () => {
    let opts: { getIdentity: () => Promise<string>; onUnread: (n: number) => void } | undefined;
    window.TendiDeskWebchat = {
      init: (o) => {
        opts = o;
      },
      toggle: vi.fn(),
      close: vi.fn(),
    };
    mount(ON);
    await screen.findByRole("button", { name: "Suporte da Shopconect" });
    await waitFor(() => expect(opts).toBeTruthy());
    expect(await opts!.getIdentity()).toBe("abc.def");
    act(() => opts!.onUnread(3));
    expect(
      screen.getByRole("button", { name: "Suporte da Shopconect, 3 mensagens novas" }),
    ).toBeTruthy();
  });
});

describe("SafeSupportChatButton", () => {
  it("erro dentro do suporte some com o ícone sem derrubar quem está em volta", async () => {
    const { SafeSupportChatButton } = await import("./SupportChatButton");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    window.TendiDeskWebchat = {
      init: () => {
        throw new Error("widget quebrado");
      },
      toggle: vi.fn(),
      close: vi.fn(),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(ON)),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <p>painel</p>
        <SafeSupportChatButton />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: /Suporte/ })).toBeNull());
    expect(screen.getByText("painel")).toBeTruthy();
    err.mockRestore();
  });
});
