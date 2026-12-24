// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc }) }));

import { parseResetOrigin, pathAfterPasswordReset, rememberResetOrigin } from "./passwordReturn";

const account = (a: { partner: unknown; store: unknown }) =>
  rpc.mockImplementation((name: string) =>
    Promise.resolve({ data: name === "my_partner_dashboard" ? a.partner : a.store, error: null }),
  );

describe("destino depois de criar a senha", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useRealTimers();
    rpc.mockReset();
    account({ partner: null, store: "loja" });
  });

  it("volta para o login de onde a pessoa saiu, uma única vez", async () => {
    rememberResetOrigin("parceiro");
    expect(await pathAfterPasswordReset()).toBe("/parceiro");
    expect(await pathAfterPasswordReset()).toBe("/admin-login");
    rememberResetOrigin("central");
    expect(await pathAfterPasswordReset()).toBe("/central/entrar");
  });

  it("pedido feito no painel apaga a origem anterior", async () => {
    rememberResetOrigin("parceiro");
    rememberResetOrigin(undefined);
    expect(await pathAfterPasswordReset()).toBe("/admin-login");
  });

  it("em outro aparelho, parceiro sem loja vai para a área do parceiro", async () => {
    account({ partner: { name: "Ana" }, store: null });
    expect(await pathAfterPasswordReset()).toBe("/parceiro");
    account({ partner: { name: "Ana" }, store: "loja" });
    expect(await pathAfterPasswordReset()).toBe("/admin-login");
  });

  it("falha na consulta ou origem vencida levam ao painel", async () => {
    rpc.mockRejectedValue(new Error("rede"));
    expect(await pathAfterPasswordReset()).toBe("/admin-login");
    vi.useFakeTimers({ now: Date.now() - 25 * 3_600_000 });
    rememberResetOrigin("parceiro");
    vi.useRealTimers();
    expect(await pathAfterPasswordReset()).toBe("/admin-login");
  });

  it("só aceita origens conhecidas", () => {
    expect(parseResetOrigin("https://outro.site")).toBeUndefined();
  });
});
