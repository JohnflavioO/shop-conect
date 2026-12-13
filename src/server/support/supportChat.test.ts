import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildClaims,
  decideSupport,
  opaqueUserId,
  planTag,
  signIdentity,
  type SupportInput,
} from "./supportChat";

const NOW = new Date("2026-12-13T15:00:00Z");
const KEY = "0123456789abcdef0123456789abcdef";
const ESSENCIAL = { name: "Essencial", support_ai: true, support_human_chat: false };
const VENDA = { name: "Venda+", support_ai: true, support_human_chat: true };

function input(extra: Partial<SupportInput> = {}): SupportInput {
  return {
    settings: {
      enabled: true,
      test_mode: false,
      widget_public_key: KEY,
      connection_status: "ok",
      async_channel: "Escreva para suporte@shopconect.com.br.",
    },
    secretConfigured: true,
    store: { name: "Loja da Maria", slug: "maria", status: "active", internal: false },
    plan: ESSENCIAL,
    subscription: { status: "active", trial_ends_at: null },
    humanGrant: false,
    role: "owner",
    now: NOW,
    ...extra,
  };
}
const human = (i: SupportInput) => {
  const d = decideSupport(i);
  return d.show ? d.humanAllowed : "oculto";
};

describe("decideSupport: plano decide o atendente", () => {
  it("Essencial: chat com IA, sem atendente", () => {
    expect(decideSupport(input())).toMatchObject({
      show: true,
      humanAllowed: false,
      status: "ativa",
    });
  });
  it("Venda+: IA e atendente", () => {
    expect(human(input({ plan: VENDA }))).toBe(true);
  });
  it("trial segue o plano escolhido no cadastro", () => {
    const trial = { status: "trialing", trial_ends_at: "2026-12-20T00:00:00Z" };
    expect(human(input({ plan: VENDA, subscription: trial }))).toBe(true);
    expect(human(input({ plan: ESSENCIAL, subscription: trial }))).toBe(false);
    expect(decideSupport(input({ plan: VENDA, subscription: trial }))).toMatchObject({
      status: "teste",
    });
  });
  it("trial vencido, atraso, suspensa e cancelada: só IA, mesmo no Venda+", () => {
    const cases: Partial<SupportInput>[] = [
      { subscription: { status: "trialing", trial_ends_at: "2026-12-01T00:00:00Z" } },
      { subscription: { status: "past_due", trial_ends_at: null } },
      { store: { name: "L", slug: "l", status: "suspended", internal: false } },
      { subscription: { status: "canceled", trial_ends_at: null } },
    ];
    for (const c of cases)
      expect(human(input({ plan: VENDA, humanGrant: true, ...c }))).toBe(false);
    const suspended = decideSupport(
      input({ plan: VENDA, store: { name: "L", slug: "l", status: "suspended", internal: false } }),
    );
    expect(suspended.show && suspended.tags).toContain("status:suspensa");
  });
  it("downgrade: com o plano novo o atendente some no próximo carregamento", () => {
    expect(human(input({ plan: VENDA }))).toBe(true);
    expect(human(input({ plan: ESSENCIAL }))).toBe(false);
  });
  it("liberação explícita da Central dá atendente ao Essencial em dia", () => {
    const d = decideSupport(input({ humanGrant: true }));
    expect(d).toMatchObject({ show: true, humanAllowed: true });
    expect(d.show && d.tags).toContain("loja:liberacao-humano");
  });
  it("dado faltando = só IA: sem plano, sem assinatura ou flag ausente", () => {
    expect(human(input({ plan: null }))).toBe(false);
    expect(human(input({ subscription: null, plan: VENDA }))).toBe(false);
    expect(human(input({ plan: { name: "X", support_ai: true, support_human_chat: null } }))).toBe(
      false,
    );
  });
});

describe("decideSupport: quando o chat nem aparece", () => {
  it("desligado na Central, sem chave, conexão não testada ou sem segredo", () => {
    const s = input().settings!;
    expect(human(input({ settings: { ...s, enabled: false } }))).toBe("oculto");
    expect(human(input({ settings: { ...s, widget_public_key: null } }))).toBe("oculto");
    expect(human(input({ settings: { ...s, widget_public_key: "<script>" } }))).toBe("oculto");
    expect(human(input({ settings: { ...s, connection_status: "unverified" } }))).toBe("oculto");
    expect(human(input({ settings: null }))).toBe("oculto");
    expect(human(input({ secretConfigured: false }))).toBe("oculto");
  });
  it("sem papel na loja (deslogado ou não é da equipe): sem chat", () => {
    expect(human(input({ role: null }))).toBe("oculto");
    expect(human(input({ store: null }))).toBe("oculto");
  });
  it("modo de teste: só lojas internas", () => {
    const s = { ...input().settings!, test_mode: true };
    expect(human(input({ settings: s }))).toBe("oculto");
    expect(
      human(
        input({ settings: s, store: { name: "B", slug: "b", status: "active", internal: true } }),
      ),
    ).toBe(false);
  });
  it("plano sem suporte com IA: sem chat", () => {
    expect(human(input({ plan: { name: "X", support_ai: false, support_human_chat: true } }))).toBe(
      "oculto",
    );
  });
});

describe("identidade assinada", () => {
  const decision = decideSupport(input({ plan: VENDA }));
  if (!decision.show) throw new Error("deveria aparecer");
  const claims = buildClaims({
    decision,
    publicKey: KEY,
    userId: "8b1f0e64-4a6b-4c1a-9a7e-2f0a1c3d4e5f",
    userName: "Maria",
    store: { name: "Loja da Maria", slug: "maria" },
    planName: "Venda+",
    role: "owner",
    asyncChannel: "Canal.",
    now: NOW,
  });

  it("validade de 5 minutos, jti único e widget certo", () => {
    expect(claims.exp - claims.iat).toBe(300);
    expect(claims.wid).toBe(KEY);
    const again = buildClaims({
      decision,
      publicKey: KEY,
      userId: "u",
      userName: "M",
      store: { name: "L", slug: "l" },
      planName: null,
      role: "admin",
      asyncChannel: "c",
      now: NOW,
    });
    expect(again.jti).not.toBe(claims.jti);
  });

  it("ID externo opaco e estável, sem o ID interno", () => {
    expect(claims.sub).toBe(opaqueUserId("8b1f0e64-4a6b-4c1a-9a7e-2f0a1c3d4e5f"));
    expect(claims.sub).toMatch(/^usr_[A-Za-z0-9_-]{32}$/);
    expect(claims.sub).not.toContain("8b1f0e64");
  });

  it("só metadados mínimos: nada de senha, chave ou pagamento", () => {
    expect(Object.keys(claims).sort()).toEqual(
      [
        "async_channel",
        "exp",
        "human",
        "iat",
        "jti",
        "name",
        "plan",
        "role",
        "status",
        "store",
        "sub",
        "tags",
        "wid",
      ].sort(),
    );
    expect(JSON.stringify(claims)).not.toMatch(/senha|password|card|cart[aã]o|pix|token|secret/i);
    expect(claims).toMatchObject({
      human: true,
      plan: "Venda+",
      role: "dono",
      store: { url: "https://maria.shopconect.com.br" },
    });
  });

  it("assinatura no mesmo formato que o TendiDesk confere", () => {
    const secret = "s".repeat(43);
    const [body, sig] = signIdentity(secret, claims).split(".");
    expect(createHmac("sha256", secret).update(body!).digest("base64url")).toBe(sig);
    expect(JSON.parse(Buffer.from(body!, "base64url").toString("utf8"))).toEqual(claims);
  });

  it("loja suspensa recebe a orientação de regularizar no canal assíncrono", () => {
    const d = decideSupport(
      input({ store: { name: "L", slug: "l", status: "suspended", internal: false } }),
    );
    if (!d.show) throw new Error("deveria aparecer");
    const c = buildClaims({
      decision: d,
      publicKey: KEY,
      userId: "u",
      userName: "M",
      store: { name: "L", slug: "l" },
      planName: "Essencial",
      role: "owner",
      asyncChannel: "Canal.",
      now: NOW,
    });
    expect(c.async_channel).toBe(
      "Sua loja está suspensa. Regularize em Meu plano para voltar ao ar. Canal.",
    );
    expect(c.human).toBe(false);
  });

  it("etiqueta do plano sem acento nem espaço", () => {
    expect(planTag("Venda+")).toBe("plano:venda+");
    expect(planTag("Essencial Plus")).toBe("plano:essencial-plus");
  });
});
