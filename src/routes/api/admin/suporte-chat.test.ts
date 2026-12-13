/* eslint-disable @typescript-eslint/no-explicit-any -- dublês de Supabase e do handler da rota no teste */
import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const ctx = vi.hoisted(() => ({
  authed: true,
  storeId: "store-1" as string | null,
  loaded: null as any,
}));

vi.mock("@/server/billing/context", () => ({
  reply: (body: object, status = 200) => Response.json(body, { status }),
  requestUser: async (request: Request) => {
    if (!ctx.authed || !request.headers.get("authorization"))
      return { error: Response.json({ error: "Autenticação necessária." }, { status: 401 }) };
    return {
      user: {
        rpc: async () => ({ data: ctx.storeId, error: ctx.storeId ? null : { message: "x" } }),
      },
      auth: { id: "user-1", email: "maria@loja.com", user_metadata: { full_name: "Maria" } },
      admin: {},
    };
  },
}));
vi.mock("@/server/support/loadSupport", () => ({ loadSupportContext: async () => ctx.loaded }));

const { Route } = await import("./suporte-chat");
const GET = (Route.options as any).server.handlers.GET as (a: {
  request: Request;
}) => Promise<Response>;

const SECRET = "x".repeat(43);
const base = (plan: { name: string; support_human_chat: boolean }) => ({
  settings: {
    enabled: true,
    test_mode: false,
    widget_public_key: "0123456789abcdef0123456789abcdef",
    connection_status: "ok",
    async_channel: "Canal assíncrono.",
  },
  store: { name: "Loja", slug: "loja", status: "active", internal: false },
  plan: { ...plan, support_ai: true },
  subscription: { status: "active", trial_ends_at: null },
  humanGrant: false,
  role: "owner",
});
const call = (
  url = "http://x/api/admin/suporte-chat",
  headers: Record<string, string> = { authorization: "Bearer t" },
) =>
  GET({ request: new Request(url, { headers }) }).then((r) =>
    r.json().then((b) => ({ status: r.status, body: b as any })),
  );
const claimsOf = (identity: string) =>
  JSON.parse(Buffer.from(identity.split(".")[0]!, "base64url").toString("utf8"));

beforeEach(() => {
  process.env["TENDIDESK_WEBCHAT_SECRET"] = SECRET;
  ctx.authed = true;
  ctx.storeId = "store-1";
  ctx.loaded = base({ name: "Essencial", support_human_chat: false });
});

describe("GET /api/admin/suporte-chat", () => {
  it("lojista deslogado: sem chat", async () => {
    ctx.authed = false;
    expect((await call()).status).toBe(401);
    expect((await call(undefined, {})).status).toBe(401);
  });

  it("usuário sem loja no painel: sem chat", async () => {
    ctx.storeId = null;
    expect((await call()).body).toEqual({ enabled: false });
  });

  it("Essencial sem atendente, mesmo forçando pela URL", async () => {
    const { body } = await call("http://x/api/admin/suporte-chat?human=true&plan=venda%2B");
    expect(body).toMatchObject({
      enabled: true,
      humanAllowed: false,
      script: "https://tendidesk.com.br/webchat.js",
    });
    expect(claimsOf(body.identity)).toMatchObject({ human: false, plan: "Essencial" });
  });

  it("Venda+ com atendente e token assinado com o segredo da Vercel", async () => {
    ctx.loaded = base({ name: "Venda+", support_human_chat: true });
    const { body } = await call();
    expect(body.humanAllowed).toBe(true);
    const [payload, sig] = body.identity.split(".");
    expect(createHmac("sha256", SECRET).update(payload).digest("base64url")).toBe(sig);
    expect(claimsOf(body.identity)).toMatchObject({
      human: true,
      tags: expect.arrayContaining(["plano:venda+", "papel:dono"]),
    });
  });

  it("downgrade: o próximo carregamento já vem sem atendente", async () => {
    ctx.loaded = base({ name: "Venda+", support_human_chat: true });
    expect((await call()).body.humanAllowed).toBe(true);
    ctx.loaded = base({ name: "Essencial", support_human_chat: false });
    expect((await call()).body.humanAllowed).toBe(false);
  });

  it("chat desligado na Central ou sem segredo: some do painel", async () => {
    ctx.loaded = { ...ctx.loaded, settings: { ...ctx.loaded.settings, enabled: false } };
    expect((await call()).body).toEqual({ enabled: false });
    ctx.loaded = base({ name: "Essencial", support_human_chat: false });
    process.env["TENDIDESK_WEBCHAT_SECRET"] = "";
    expect((await call()).body).toEqual({ enabled: false });
  });

  it("cada carregamento gera um token novo (uso único)", async () => {
    const a = claimsOf((await call()).body.identity);
    const b = claimsOf((await call()).body.identity);
    expect(a.jti).not.toBe(b.jti);
  });
});
