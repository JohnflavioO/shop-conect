/* eslint-disable @typescript-eslint/no-explicit-any -- dublê de Supabase */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";
import {
  checkMelhorEnvioToken,
  loadCarrierConnection,
  parseMelhorEnvioQuotes,
  sealToken,
  storeCarrierQuoter,
} from "./storeCarriers";

const STORE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const TOKEN = "eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.teste-do-lojista-a3f9";
beforeAll(() => {
  process.env["PAYMENT_CREDENTIALS_KEY"] = randomBytes(32).toString("base64");
});

function db(row: Record<string, unknown> | null) {
  const cache = new Map<string, any>();
  const q: any = (table: string) => {
    const self: any = {
      select: () => self,
      eq: () => self,
      maybeSingle: async () =>
        table === "store_carrier_connections" ? { data: row, error: null } : { data: null },
      upsert: async (r: any) => {
        cache.set(r.key, r);
        return { error: null };
      },
    };
    return self;
  };
  return { from: q, cache } as any;
}
const rowFor = (storeId: string, services: string[] = []) => ({
  id: ID,
  store_id: storeId,
  provider: "melhor_envio",
  environment: "production",
  account_label: "Loja Teste",
  services,
  connected_at: "2026-12-17T10:00:00Z",
  updated_at: "2026-12-17T10:00:00Z",
  ...sealToken(TOKEN, { connectionId: ID, storeId: STORE }),
});

const meReply = [
  { name: "PAC", price: "31.50", delivery_time: 7, company: { name: "Correios" } },
  { name: "SEDEX", price: "58.10", delivery_time: 2, company: { name: "Correios" } },
  { name: "Loggi Express", price: "40", delivery_time: 3, company: { name: "Loggi" } },
  {
    name: ".Package",
    error: "Transportadora não atende este trecho.",
    company: { name: "Jadlog" },
  },
];

describe("transportadora da própria loja", () => {
  it("token gravado só cifrado e só com o final visível", () => {
    const sealed = sealToken(TOKEN, { connectionId: ID, storeId: STORE });
    expect(JSON.stringify(sealed)).not.toContain("teste-do-lojista");
    expect(sealed.token_last4).toBe("a3f9");
  });

  it("lê a conexão da loja; cópia para outra loja não decifra", async () => {
    expect((await loadCarrierConnection(db(rowFor(STORE)), STORE))?.token).toBe(TOKEN);
    expect(await loadCarrierConnection(db(rowFor(OTHER)), OTHER)).toBeNull();
    expect(await loadCarrierConnection(db(null), STORE)).toBeNull();
  });

  it("cota pela conta da loja (PAC, SEDEX, Loggi) e ignora serviço com erro", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer " + TOKEN);
      return Response.json(meReply);
    });
    const conn = (await loadCarrierConnection(db(rowFor(STORE)), STORE))!;
    const quotes = await storeCarrierQuoter(
      db(null),
      conn,
      fetcher as any,
    )({
      originCep: "88300000",
      destinationCep: "69005000",
      products: [],
      signal: new AbortController().signal,
    });
    expect(fetcher.mock.calls[0]![0]).toBe(
      "https://melhorenvio.com.br/api/v2/me/shipment/calculate",
    );
    expect(quotes.map((q) => `${q.company} ${q.service} ${q.price}`)).toEqual([
      "Correios PAC 31.5",
      "Correios SEDEX 58.1",
      "Loggi Loggi Express 40",
    ]);
  });

  it("só os serviços escolhidos pelo lojista entram no checkout", async () => {
    const conn = (await loadCarrierConnection(db(rowFor(STORE, ["Correios SEDEX"])), STORE))!;
    const quotes = await storeCarrierQuoter(db(null), conn, (async () =>
      Response.json(meReply)) as any)({
      originCep: "88300000",
      destinationCep: "69005000",
      products: [],
      signal: new AbortController().signal,
    });
    expect(quotes.map((q) => q.service)).toEqual(["SEDEX"]);
  });

  it("conta recusando ou fora do ar: erro, para o checkout seguir com as outras opções", async () => {
    const conn = (await loadCarrierConnection(db(rowFor(STORE)), STORE))!;
    const run = storeCarrierQuoter(
      db(null),
      conn,
      (async () => new Response("", { status: 401 })) as any,
    );
    await expect(
      run({
        originCep: "1",
        destinationCep: "2",
        products: [],
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("melhor_envio_http_401");
  });

  it("confere o token antes de conectar", async () => {
    const ok = await checkMelhorEnvioToken(TOKEN, "production", (async () =>
      Response.json({ firstname: "Ana", lastname: "Souza" })) as any);
    expect(ok).toEqual({ ok: true, label: "Ana Souza" });
    const bad = await checkMelhorEnvioToken(
      TOKEN,
      "production",
      (async () => new Response("", { status: 401 })) as any,
    );
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/recusou o token/) });
  });

  it("parse ignora preço inválido", () => {
    expect(parseMelhorEnvioQuotes([{ name: "X", price: "abc", company: { name: "Y" } }])).toEqual(
      [],
    );
    expect(parseMelhorEnvioQuotes(null)).toEqual([]);
  });
});
