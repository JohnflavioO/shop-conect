import { describe, expect, it } from "vitest";
import {
  imageErrors,
  linkAllowed,
  pickCampaign,
  pickCampaigns,
  publishErrors,
  storeSituation,
  type Campaign,
} from "@/lib/campaigns";

const NOW = new Date("2026-12-20T12:00:00Z");
const ESS = "11111111-1111-4111-8111-111111111111";
const VENDA = "22222222-2222-4222-8222-222222222222";
const base: Campaign = {
  id: "c1",
  format: "banner",
  status: "published",
  title: "Venda+: mais produtos e templates",
  body: "Até 150 produtos e 3 templates de vitrine por R$ 139,00/mês.",
  cta_label: "Ver o Venda+",
  link: "/admin/plano",
  image_url: "https://x.supabase.co/storage/v1/object/public/panel-campaigns/a.webp",
  image_alt: "Vitrine com três templates",
  plan_ids: [ESS],
  store_statuses: ["teste", "ativa"],
  starts_at: "2026-12-15T00:00:00Z",
  ends_at: "2027-01-31T23:59:00Z",
  priority: 10,
  dismissible: true,
  max_impressions_per_store: 20,
};
const none = { impressions: {}, dismissed: new Set<string>() };
const ess = { planId: ESS, situation: "ativa" as const };

describe("pickCampaign", () => {
  it("Essencial ativo recebe a campanha de upgrade", () => {
    expect(pickCampaign([base], ess, none, NOW)?.id).toBe("c1");
  });
  it("plano fora do público nunca recebe", () => {
    expect(pickCampaign([base], { planId: VENDA, situation: "ativa" }, none, NOW)).toBeNull();
  });
  it("situação fora do público, sem plano ou sem situação: nada", () => {
    expect(pickCampaign([base], { planId: ESS, situation: "suspensa" }, none, NOW)).toBeNull();
    expect(pickCampaign([base], { planId: null, situation: "ativa" }, none, NOW)).toBeNull();
    expect(pickCampaign([base], { planId: ESS, situation: null }, none, NOW)).toBeNull();
  });
  it("vencida, ainda não começou, rascunho ou pausada: some", () => {
    expect(pickCampaign([base], ess, none, new Date("2027-02-01T00:00:00Z"))).toBeNull();
    expect(pickCampaign([base], ess, none, new Date("2026-12-01T00:00:00Z"))).toBeNull();
    expect(pickCampaign([{ ...base, status: "draft" }], ess, none, NOW)).toBeNull();
    expect(pickCampaign([{ ...base, status: "paused" }], ess, none, NOW)).toBeNull();
  });
  it("fechada não volta; limite de exibições respeitado", () => {
    expect(
      pickCampaign([base], ess, { impressions: {}, dismissed: new Set(["c1"]) }, NOW),
    ).toBeNull();
    expect(
      pickCampaign([base], ess, { impressions: { c1: 20 }, dismissed: new Set() }, NOW),
    ).toBeNull();
    expect(
      pickCampaign([base], ess, { impressions: { c1: 19 }, dismissed: new Set() }, NOW)?.id,
    ).toBe("c1");
    expect(
      pickCampaign(
        [{ ...base, max_impressions_per_store: null }],
        ess,
        { impressions: { c1: 9999 }, dismissed: new Set() },
        NOW,
      )?.id,
    ).toBe("c1");
  });
  it("no máximo uma: maior prioridade; empate = início mais recente", () => {
    const a = { ...base, id: "a", priority: 5 };
    const b = { ...base, id: "b", priority: 50 };
    const c = { ...base, id: "c", priority: 50, starts_at: "2026-12-18T00:00:00Z" };
    expect(pickCampaign([a, b, c], ess, none, NOW)?.id).toBe("c");
  });
  it("plano futuro entra só quando marcado", () => {
    const futuro = "33333333-3333-4333-8333-333333333333";
    expect(pickCampaign([base], { planId: futuro, situation: "ativa" }, none, NOW)).toBeNull();
    expect(
      pickCampaign(
        [{ ...base, plan_ids: [ESS, futuro] }],
        { planId: futuro, situation: "ativa" },
        none,
        NOW,
      )?.id,
    ).toBe("c1");
  });
});

describe("storeSituation", () => {
  const s = (status: string, trial: string | null = null, store = "active") =>
    storeSituation({ status: store }, { status, trial_ends_at: trial }, NOW);
  it("teste, ativa e suspensa", () => {
    expect(s("trialing", "2026-12-25T00:00:00Z")).toBe("teste");
    expect(s("active")).toBe("ativa");
    expect(s("courtesy")).toBe("ativa");
    expect(s("active", null, "suspended")).toBe("suspensa");
  });
  it("atraso, cancelada, teste vencido e sem dado: nenhuma", () => {
    expect(s("past_due")).toBeNull();
    expect(s("canceled")).toBeNull();
    expect(s("trialing", "2026-12-01T00:00:00Z")).toBeNull();
    expect(storeSituation(null, null, NOW)).toBeNull();
    expect(storeSituation({ status: "active" }, null, NOW)).toBeNull();
  });
});

describe("publishErrors", () => {
  it("campanha completa publica", () => {
    expect(publishErrors(base, [ESS, VENDA])).toEqual([]);
  });
  it("sem texto alternativo não publica", () => {
    expect(publishErrors({ ...base, image_alt: "  " }, [ESS])).toContain(
      "Texto alternativo da imagem é obrigatório.",
    );
  });
  it("recusa HTML, sem imagem, link de fora, período invertido e plano inexistente", () => {
    const e = publishErrors(
      {
        ...base,
        title: "<b>oi</b>",
        image_url: null,
        link: "https://site-qualquer.com",
        ends_at: "2026-12-01T00:00:00Z",
        plan_ids: ["99999999-9999-4999-8999-999999999999"],
      },
      [ESS],
    );
    expect(e.join(" ")).toMatch(/Título não pode/);
    expect(e).toContain("Envie a imagem.");
    expect(e.join(" ")).toMatch(/Link:/);
    expect(e).toContain("O fim precisa ser depois do início.");
    expect(e).toContain("Escolha ao menos um plano.");
  });
  it("links aceitos", () => {
    expect(linkAllowed("/admin/plano")).toBe(true);
    expect(linkAllowed("https://www.shopconect.com.br/planos")).toBe(true);
    expect(linkAllowed("//evil.com")).toBe(false);
    expect(linkAllowed("javascript:alert(1)")).toBe(false);
    expect(linkAllowed("http://shopconect.com.br")).toBe(false);
    expect(linkAllowed("https://bewe.shopconect.com.br")).toBe(false);
  });
});

function png(w: number, h: number, extra = 0) {
  const b = new Uint8Array(33 + extra);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b;
}

describe("imageErrors", () => {
  it("aceita 1200×300 e recusa proporção, largura, tamanho e tipo errados", () => {
    expect(imageErrors(png(1200, 300))).toEqual([]);
    expect(imageErrors(png(1200, 600)).join(" ")).toMatch(/proporção 4:1/);
    expect(imageErrors(png(400, 100)).join(" ")).toMatch(/largura mínima/);
    expect(imageErrors(png(1200, 300, 600_000))).toEqual(["Imagem: até 500 KB."]);
    expect(imageErrors(new TextEncoder().encode("<svg onload=alert(1)>"))).toEqual([
      "Imagem: use JPG, PNG ou WebP.",
    ]);
  });
});

describe("popup", () => {
  const popup: Campaign = { ...base, id: "p1", format: "popup" };
  it("banner e popup são escolhidos separados", () => {
    expect(pickCampaign([base, popup], ess, none, NOW, "banner")?.id).toBe("c1");
    expect(pickCampaign([base, popup], ess, none, NOW, "popup")?.id).toBe("p1");
    expect(pickCampaign([base], ess, none, NOW, "popup")).toBeNull();
  });
  it("no máximo 1 vez por dia, no horário de Brasília", () => {
    const seen = (at: string) => ({
      impressions: { p1: 1 },
      dismissed: new Set<string>(),
      lastImpression: { p1: at },
    });
    // NOW = 20/12 09:00 em Brasília.
    expect(pickCampaign([popup], ess, seen("2026-12-20T03:30:00Z"), NOW, "popup")).toBeNull();
    // 19/12 23:30 em Brasília (02:30 UTC do dia 20): já é outro dia.
    expect(pickCampaign([popup], ess, seen("2026-12-20T02:30:00Z"), NOW, "popup")?.id).toBe("p1");
  });
  it("arte do popup em 4:5", () => {
    expect(imageErrors(png(1080, 1350), "popup")).toEqual([]);
    expect(imageErrors(png(1200, 300), "popup").join(" ")).toMatch(/proporção 4:5/);
    expect(imageErrors(png(400, 500), "popup").join(" ")).toMatch(/largura mínima/);
  });
});

describe("carrossel de banners", () => {
  it("todas as elegíveis, maior prioridade primeiro", () => {
    const a = { ...base, id: "a", priority: 5 };
    const b = { ...base, id: "b", priority: 50 };
    const p = { ...base, id: "p", format: "popup" as const, priority: 100 };
    expect(pickCampaigns([a, b, p], ess, none, NOW).map((c) => c.id)).toEqual(["b", "a"]);
  });
});
