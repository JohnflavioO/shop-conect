/* eslint-disable @typescript-eslint/no-explicit-any -- dublês de Supabase no teste */
import { beforeEach, describe, expect, it, vi } from "vitest";

const ESS = "11111111-1111-4111-8111-111111111111";
const VENDA = "22222222-2222-4222-8222-222222222222";
const CID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const db = vi.hoisted(() => ({
  plan: "" as string,
  events: [] as any[],
  campaigns: [] as any[],
  failCampaigns: false,
}));

function q(table: string) {
  const self: any = {
    select: () => self,
    eq: () => self,
    in: () => self,
    gt: () => self,
    maybeSingle: async () => {
      if (table === "stores") return { data: { status: "active" } };
      if (table === "store_subscriptions")
        return { data: { plan_id: db.plan, status: "active", trial_ends_at: null } };
      return { data: null };
    },
    then: (res: any) => {
      if (table === "panel_campaigns")
        return Promise.resolve(
          db.failCampaigns
            ? { data: null, error: { message: "relation panel_campaigns does not exist" } }
            : { data: db.campaigns, error: null },
        ).then(res);
      if (table === "panel_campaign_events")
        return Promise.resolve({ data: db.events, error: null }).then(res);
      return Promise.resolve({ data: [], error: null }).then(res);
    },
    insert: async (row: any) => {
      if (
        row.kind === "dismiss" &&
        db.events.some((e) => e.kind === "dismiss" && e.campaign_id === row.campaign_id)
      )
        return { error: { code: "23505" } };
      db.events.push(row);
      return { error: null };
    },
  };
  return self;
}
vi.mock("@/server/billing/context", () => ({
  reply: (body: object, status = 200) => Response.json(body, { status }),
  requestUser: async (r: Request) =>
    r.headers.get("authorization")
      ? {
          user: { rpc: async () => ({ data: "store-1", error: null }) },
          auth: { id: "u" },
          admin: { from: q },
        }
      : { error: Response.json({ error: "Autenticação necessária." }, { status: 401 }) },
}));

const { Route } = await import("./campanha");
const h = (Route.options as any).server.handlers;
const get = async () =>
  (
    await h.GET({
      request: new Request("http://x/api/admin/campanha?plano=" + ESS, {
        headers: { authorization: "Bearer t" },
      }),
    })
  ).json();
const post = (body: object) =>
  h.POST({
    request: new Request("http://x", {
      method: "POST",
      headers: { authorization: "Bearer t" },
      body: JSON.stringify(body),
    }),
  });

beforeEach(() => {
  db.plan = ESS;
  db.events = [];
  db.failCampaigns = false;
  db.campaigns = [
    {
      id: CID,
      status: "published",
      title: "Venda+",
      body: "Texto",
      cta_label: "Ver",
      link: "/admin/plano",
      image_url: "https://x/i.webp",
      image_alt: "alt",
      plan_ids: [ESS],
      store_statuses: ["ativa"],
      starts_at: "2020-01-01T00:00:00Z",
      ends_at: "2999-01-01T00:00:00Z",
      priority: 0,
      dismissible: true,
      max_impressions_per_store: 2,
    },
  ];
});

describe("rota /api/admin/campanha", () => {
  it("Essencial recebe e conta impressão com plano", async () => {
    expect((await get()).campaign.id).toBe(CID);
    expect(db.events).toEqual([
      expect.objectContaining({ kind: "impression", plan_id: ESS, store_id: "store-1" }),
    ]);
  });
  it("Venda+ não recebe, mesmo pedindo pela URL", async () => {
    db.plan = VENDA;
    expect((await get()).campaign).toBeNull();
    expect(db.events).toEqual([]);
  });
  it("limite de exibições e fechamento", async () => {
    await get();
    await get();
    expect((await get()).campaign).toBeNull();
    db.events = [];
    expect((await post({ id: CID, kind: "dismiss" })).status).toBe(200);
    expect((await post({ id: CID, kind: "dismiss" })).status).toBe(200);
    expect(db.events.filter((e) => e.kind === "dismiss")).toHaveLength(1);
    expect((await get()).campaign).toBeNull();
  });
  it("evento de campanha fora do público é recusado", async () => {
    db.plan = VENDA;
    expect((await post({ id: CID, kind: "click" })).status).toBe(404);
  });
  it("falha no banco: sem campanha, nunca erro", async () => {
    db.failCampaigns = true;
    const r = await h.GET({
      request: new Request("http://x", { headers: { authorization: "Bearer t" } }),
    });
    expect(r.status).toBe(200);
    expect((await r.json()).campaign).toBeNull();
  });
  it("deslogado: 401", async () => {
    expect((await h.GET({ request: new Request("http://x") })).status).toBe(401);
  });
});
