import { describe, expect, it, vi } from "vitest";
import { settingsFailure } from "./suporte";

describe("settingsFailure", () => {
  it("tabela ausente: diz qual migration falta, sem detalhe do banco", async () => {
    const r = settingsFailure(
      new Error("Could not find the table 'public.support_chat_settings' in the schema cache"),
    );
    expect(r.status).toBe(503);
    const body = (await r.json()) as { error: string; code: string };
    expect(body.code).toBe("migration_pendente");
    expect(body.error).toContain("20270107_suporte_webchat");
    expect(body.error).not.toContain("schema cache");
  });

  it("outro erro: mensagem genérica útil e log só no servidor", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = settingsFailure(new Error("connection reset"));
    expect(r.status).toBe(500);
    expect(((await r.json()) as { error: string }).error).toMatch(/Tente de novo/);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
