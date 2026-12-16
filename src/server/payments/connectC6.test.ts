// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { certificateInfo, connectC6, normalizePixKey, type C6ConnectInput } from "./connectC6";
import { decryptCredentials } from "./credentials";

const ENV = { PAYMENT_CREDENTIALS_KEY: randomBytes(32).toString("base64") };
const STORE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ACTOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const okCert = () => ({ expiresAt: "2030-01-01T00:00:00.000Z" });

const input = (over: Partial<C6ConnectInput> = {}): C6ConnectInput => ({
  storeId: STORE,
  actorId: ACTOR,
  environment: "test",
  clientId: "client-123456",
  clientSecret: "segredo-do-c6",
  pixKey: "11.222.333/0001-81",
  certificate: { kind: "pem", cert: "CERT", key: "KEY" },
  ...over,
});

function fakeDb(error: unknown = null) {
  const rpc = vi.fn(async () => ({ data: null, error }));
  return { db: { rpc } as unknown as SupabaseClient, rpc };
}

describe("conectar C6 (Pix)", () => {
  it("guarda tudo criptografado, amarrado à loja, sem ligar formas de pagamento", async () => {
    const { db, rpc } = fakeDb();
    const result = await connectC6(db, input(), ENV, okCert);
    expect(result).toMatchObject({
      ok: true,
      environment: "test",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });
    expect(rpc).toHaveBeenCalledTimes(1); // só store_payment_connect: o checkout ainda não usa o C6
    const [fn, args] = rpc.mock.calls[0] as unknown as [string, Record<string, string | number>];
    expect(fn).toBe("store_payment_connect");
    expect(args).toMatchObject({
      p_store: STORE,
      p_provider: "c6",
      p_environment: "test",
      p_secret_last4: "3456",
    });
    expect(JSON.stringify(args)).not.toContain("segredo-do-c6");
    const plain = decryptCredentials(
      {
        ciphertext: String(args["p_ciphertext"]),
        iv: String(args["p_iv"]),
        tag: String(args["p_tag"]),
        keyVersion: Number(args["p_key_version"]),
      },
      { connectionId: String(args["p_id"]), storeId: STORE, provider: "c6" },
      ENV,
    );
    expect(plain).toMatchObject({
      client_id: "client-123456",
      client_secret: "segredo-do-c6",
      pix_key: "11222333000181",
      cert_pem: "CERT",
      key_pem: "KEY",
    });
  });

  it("recusa dados incompletos ou certificado que não abre, sem salvar", async () => {
    const { db, rpc } = fakeDb();
    const cases: [Partial<C6ConnectInput>, RegExp][] = [
      [{ environment: "outro" }, /ambiente/],
      [{ clientSecret: " " }, /Client ID/],
      [{ pixKey: "abc" }, /Chave Pix/],
      [{ certificate: null }, /certificado/],
      [{ certificate: { kind: "pem", cert: "CERT", key: "" } }, /certificado/],
    ];
    for (const [over, msg] of cases) {
      const r = await connectC6(db, input(over), ENV, okCert);
      expect(r).toMatchObject({ ok: false, status: 400 });
      expect(r.ok ? "" : r.error).toMatch(msg);
    }
    const bad = await connectC6(db, input(), ENV, certificateInfo);
    expect(bad).toMatchObject({ ok: false, status: 400 });
    expect(bad.ok ? "" : bad.error).toMatch(/abrir o certificado/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("aceita os formatos de chave Pix", () => {
    expect(normalizePixKey("123.456.789-09")).toBe("12345678909");
    expect(normalizePixKey("Loja@Exemplo.com")).toBe("loja@exemplo.com");
    expect(normalizePixKey("+5585999998888")).toBe("+5585999998888");
    expect(normalizePixKey("123e4567-e89b-42d3-a456-426614174000")).toBe(
      "123e4567-e89b-42d3-a456-426614174000",
    );
    expect(normalizePixKey("12345")).toBeNull();
  });
});
