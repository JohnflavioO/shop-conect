import { describe, expect, it } from "vitest";
import { captureReferral, clearReferral, normalizeReferral, readReferral } from "./referral";

describe("link de indicação", () => {
  it("guarda o código válido e esquece depois de 60 dias", () => {
    clearReferral();
    captureReferral("?ref=Joao-Vendas");
    expect(readReferral()).toBe("joao-vendas");
    expect(readReferral(Date.now() + 61 * 24 * 60 * 60 * 1000)).toBeNull();
  });
  it("ignora código inválido", () => {
    clearReferral();
    captureReferral("?ref=<script>");
    expect(readReferral()).toBeNull();
    expect(normalizeReferral("ab")).toBeNull();
  });
});

describe("funil do link", () => {
  it("o visitante tem um identificador fixo neste navegador", async () => {
    const { visitorId } = await import("./referral");
    const a = visitorId();
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(visitorId()).toBe(a);
  });
});
