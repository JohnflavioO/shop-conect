import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureCheckoutSession, GUEST_UNAVAILABLE, isGuest } from "./checkoutSession";

const client = (session: unknown, anon: unknown) =>
  ({
    auth: {
      getSession: vi.fn(async () => ({ data: { session } })),
      signInAnonymously: vi.fn(async () => anon),
    },
  }) as unknown as SupabaseClient;

describe("ensureCheckoutSession", () => {
  it("usa a sessão do cliente quando já existe", async () => {
    const sb = client({ access_token: "a" }, null);
    expect((await ensureCheckoutSession(sb)).access_token).toBe("a");
    expect(sb.auth.signInAnonymously).not.toHaveBeenCalled();
  });

  it("sem sessão, entra como convidado", async () => {
    const sb = client(null, { data: { session: { access_token: "g" } }, error: null });
    expect((await ensureCheckoutSession(sb)).access_token).toBe("g");
  });

  it("convidado desligado no Supabase: pede para entrar", async () => {
    const sb = client(null, { data: { session: null }, error: { message: "disabled" } });
    await expect(ensureCheckoutSession(sb)).rejects.toThrow(GUEST_UNAVAILABLE);
  });
});

describe("isGuest", () => {
  it("só a sessão anônima é convidado", () => {
    expect(isGuest({ is_anonymous: true })).toBe(true);
    expect(isGuest({ is_anonymous: false })).toBe(false);
    expect(isGuest(null)).toBe(false);
  });
});
