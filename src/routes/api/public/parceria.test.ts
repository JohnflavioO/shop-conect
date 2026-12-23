import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ open: [] as { id: string }[], rpc: vi.fn(), mail: vi.fn() }));
vi.mock("@/server/email/partnerMail", () => ({ sendPlatformEmail: h.mail }));
vi.mock("@/server/billing/context", () => ({
  reply: (body: object, status = 200) => Response.json(body, { status }),
  serviceClient: () => {
    const q = { select: () => q, eq: () => q, limit: async () => ({ data: h.open, error: null }) };
    return { from: () => q, rpc: h.rpc };
  },
}));
import { Route } from "./parceria";

const post = (body: object) => {
  const handlers = (
    Route.options as unknown as {
      server: { handlers: { POST: (c: { request: Request }) => Promise<Response> } };
    }
  ).server.handlers;
  return handlers.POST({
    request: new Request("https://x.test/", { method: "POST", body: JSON.stringify(body) }),
  });
};

describe("pedido de parceria", () => {
  beforeEach(() => {
    h.open = [];
    h.rpc.mockReset().mockResolvedValue({ error: null });
    h.mail.mockReset().mockResolvedValue(true);
  });

  it("pedido novo confirma por e-mail; repetido não manda outro", async () => {
    expect((await post({ name: "Ana", email: " Ana@Teste.test " })).status).toBe(200);
    expect(h.mail).toHaveBeenCalledTimes(1);
    expect(h.mail.mock.calls[0]![0]).toBe("ana@teste.test");
    h.open = [{ id: "1" }];
    expect((await post({ name: "Ana", email: "ana@teste.test" })).status).toBe(200);
    expect(h.mail).toHaveBeenCalledTimes(1);
  });

  it("pedido recusado pelo banco não manda e-mail; falha no e-mail não perde o pedido", async () => {
    h.rpc.mockResolvedValue({ error: { code: "P0001", message: "Informe seu nome." } });
    expect((await post({ email: "ana@teste.test" })).status).toBe(400);
    expect(h.mail).not.toHaveBeenCalled();
    h.rpc.mockResolvedValue({ error: null });
    h.mail.mockResolvedValue(false);
    expect((await post({ name: "Ana", email: "ana@teste.test" })).status).toBe(200);
  });
});
