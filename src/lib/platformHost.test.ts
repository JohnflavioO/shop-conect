import { describe, expect, it } from "vitest";
import {
  allowedOnPlatform,
  isPlatformHost,
  panelMovesToPlatform,
  routeForHost,
} from "./platformHost";

describe("domínio da plataforma", () => {
  it("reconhece shopconect com e sem www, porta e ponto final", () => {
    expect(isPlatformHost("shopconect.com.br")).toBe(true);
    expect(isPlatformHost("WWW.Shopconect.com.br.")).toBe(true);
    expect(isPlatformHost("shopconect.com.br:443")).toBe(true);
    expect(isPlatformHost("bewe.com.br")).toBe(false);
    // Versões de teste da Vercel e o computador local mostram a plataforma, nunca uma loja.
    expect(isPlatformHost("shop-conect-git-feat-x-studio.vercel.app")).toBe(true);
    expect(isPlatformHost("localhost:8080")).toBe(true);
    expect(isPlatformHost("bewe.shopconect.com.br")).toBe(false);
    expect(isPlatformHost("dominio-desconhecido.com")).toBe(false);
    expect(isPlatformHost("loja.shopconect.com.br")).toBe(false);
  });
  it("só landing, Central, cadastro e painel abrem na plataforma", () => {
    expect(allowedOnPlatform("/")).toBe(true);
    expect(allowedOnPlatform("/central")).toBe(true);
    expect(allowedOnPlatform("/parceiro")).toBe(true);
    expect(allowedOnPlatform("/seja-parceiro")).toBe(true);
    expect(allowedOnPlatform("/criar-loja")).toBe(true);
    expect(allowedOnPlatform("/central/entrar")).toBe(true);
    expect(allowedOnPlatform("/catalogo")).toBe(false);
    expect(allowedOnPlatform("/adminx")).toBe(false);
    expect(allowedOnPlatform("/centralx")).toBe(false);
  });
});

describe("painel dos lojistas na Shopconect", () => {
  it("libera o painel e a entrada única no domínio da plataforma", () => {
    for (const path of ["/painel", "/admin-login", "/admin", "/admin/produtos"])
      expect(allowedOnPlatform(path)).toBe(true);
  });
  it("site de loja leva o painel para a Shopconect; teste e local seguem", () => {
    expect(panelMovesToPlatform("bewe.shopconect.com.br")).toBe(true);
    expect(panelMovesToPlatform("minhaloja.com.br")).toBe(true);
    expect(panelMovesToPlatform("www.shopconect.com.br")).toBe(false);
    expect(panelMovesToPlatform("bewe-store.vercel.app")).toBe(false);
    expect(panelMovesToPlatform("localhost:8080")).toBe(false);
    expect(panelMovesToPlatform("")).toBe(false);
  });
});

describe("matriz de domínios", () => {
  const BEWE = "00000000-0000-4000-8000-000000000001";
  const OUTRA = "11111111-1111-4111-8111-111111111111";
  // Igual à função storefront_store_id do banco: domínio próprio ou <slug>.shopconect.com.br.
  const stores: Record<string, string> = {
    "bewe.shopconect.com.br": BEWE,
    "outra.shopconect.com.br": OUTRA,
    "lojadaoutra.com.br": OUTRA,
  };
  const find = async (h: string) => stores[h.split(":")[0]!] ?? null;
  const cases: [string, Awaited<ReturnType<typeof routeForHost>>][] = [
    ["shopconect.com.br", { kind: "platform" }],
    ["www.shopconect.com.br", { kind: "platform" }],
    ["bewe.shopconect.com.br", { kind: "store", storeId: BEWE }],
    ["outra.shopconect.com.br", { kind: "store", storeId: OUTRA }],
    ["lojadaoutra.com.br", { kind: "store", storeId: OUTRA }],
    ["shop-conect-git-feat-landing-nova-studio-on-agencia.vercel.app", { kind: "platform" }],
    ["dominio-desconhecido.com", { kind: "no-store" }],
    ["inexistente.shopconect.com.br", { kind: "no-store" }],
  ];
  for (const [host, expected] of cases)
    it(`${host} abre ${expected.kind}`, async () => {
      expect(await routeForHost(host, find)).toEqual(expected);
    });
  it("domínio desconhecido nunca abre a Bewê", async () => {
    expect(await routeForHost("qualquer.com", find)).not.toEqual({ kind: "store", storeId: BEWE });
  });
});
