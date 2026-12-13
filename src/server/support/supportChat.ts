import { createHash, createHmac, randomBytes } from "node:crypto";

/**
 * Suporte por webchat no painel do lojista, atendido pela Shopconect no TendiDesk.
 *
 * A regra nasce aqui, no servidor, com a sessão do lojista: o navegador não escolhe plano,
 * canal nem script. Faltando dado ou falhando qualquer conferência, o chat é só IA
 * (ou nem aparece, quando o chat está desligado ou sem conexão validada).
 */

export const TENDIDESK_ORIGIN = "https://tendidesk.com.br";
export const TENDIDESK_SCRIPT = `${TENDIDESK_ORIGIN}/webchat.js`;
export const TOKEN_TTL_S = 300;

export type SupportSettings = {
  enabled: boolean;
  test_mode: boolean;
  widget_public_key: string | null;
  connection_status: "unverified" | "ok" | "error";
  async_channel: string;
};

export type SupportInput = {
  settings: SupportSettings | null;
  secretConfigured: boolean;
  store: { name: string; slug: string; status: string; internal: boolean } | null;
  /** Plano atual da assinatura (o escolhido no cadastro durante o teste). */
  plan: { name: string; support_ai: boolean | null; support_human_chat: boolean | null } | null;
  subscription: { status: string; trial_ends_at: string | null } | null;
  /** Liberação explícita de atendente para a loja (Central), ativa e dentro da validade. */
  humanGrant: boolean;
  role: "owner" | "admin" | null;
  now: Date;
};

export type SupportDecision =
  | { show: false; reason: string }
  | {
      show: true;
      humanAllowed: boolean;
      status:
        "ativa" | "teste" | "suspensa" | "atrasada" | "cancelada" | "teste_vencido" | "sem_plano";
      tags: string[];
    };

const PUBLIC_KEY_RE = /^[0-9a-f]{32}$/;

export const planTag = (name: string) =>
  "plano:" +
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9+]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "plano:sem-nome";

/** Decide se o chat aparece e se a conversa pode ir para atendente. */
export function decideSupport(input: SupportInput): SupportDecision {
  const s = input.settings;
  if (!s || !s.enabled) return { show: false, reason: "desligado" };
  if (!s.widget_public_key || !PUBLIC_KEY_RE.test(s.widget_public_key))
    return { show: false, reason: "sem_widget" };
  if (s.connection_status !== "ok") return { show: false, reason: "conexao_nao_validada" };
  if (!input.secretConfigured) return { show: false, reason: "sem_segredo" };
  if (!input.store || !input.role) return { show: false, reason: "sem_loja" };
  if (s.test_mode && !input.store.internal) return { show: false, reason: "modo_teste" };
  // Plano que nem suporte com IA inclui: sem chat.
  if (input.plan && input.plan.support_ai === false)
    return { show: false, reason: "plano_sem_suporte" };

  const sub = input.subscription;
  const trialOver =
    sub?.status === "trialing" &&
    (!sub.trial_ends_at || new Date(sub.trial_ends_at).getTime() <= input.now.getTime());
  let status: Extract<SupportDecision, { show: true }>["status"];
  if (input.store.status === "suspended") status = "suspensa";
  else if (input.store.status === "canceled" || sub?.status === "canceled") status = "cancelada";
  else if (!input.plan || !sub) status = "sem_plano";
  else if (sub.status === "past_due") status = "atrasada";
  else if (trialOver) status = "teste_vencido";
  else if (sub.status === "trialing") status = "teste";
  else if (sub.status === "active" || sub.status === "courtesy") status = "ativa";
  else status = "sem_plano";

  // Atendente só com loja regular (ativa ou em teste válido) E plano que inclui ou liberação explícita.
  const regular = status === "ativa" || status === "teste";
  const planHuman = input.plan?.support_human_chat === true;
  const humanAllowed = regular && (planHuman || input.humanGrant);

  const tags = [
    input.plan ? planTag(input.plan.name) : "plano:sem-plano",
    `papel:${input.role === "owner" ? "dono" : "admin"}`,
    `status:${status.replace("_", "-")}`,
    "origem:painel",
  ];
  if (input.humanGrant && !planHuman) tags.push("loja:liberacao-humano");
  return { show: true, humanAllowed, status, tags };
}

/** ID externo opaco e estável do usuário (não expõe o ID interno nem muda com o segredo). */
export const opaqueUserId = (userId: string) =>
  "usr_" +
  createHash("sha256")
    .update("shopconect-suporte:" + userId)
    .digest("base64url")
    .slice(0, 32);

export type IdentityClaims = {
  wid: string;
  sub: string;
  name: string;
  iat: number;
  exp: number;
  jti: string;
  human: boolean;
  store: { name: string; url: string };
  plan: string;
  role: string;
  status: string;
  tags: string[];
  async_channel: string;
};

/** Mesmo formato que o TendiDesk confere: base64url(JSON) + "." + base64url(HMAC-SHA256). */
export function signIdentity(secret: string, claims: IdentityClaims): string {
  const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

const STATUS_TEXT: Record<string, string> = {
  suspensa: "Sua loja está suspensa. Regularize em Meu plano para voltar ao ar.",
  atrasada: "O pagamento do plano está em atraso. Regularize em Meu plano.",
  teste_vencido: "O teste grátis terminou. Escolha um plano em Meu plano para continuar.",
  cancelada: "A assinatura está cancelada.",
};

export function buildClaims(input: {
  decision: Extract<SupportDecision, { show: true }>;
  publicKey: string;
  userId: string;
  userName: string;
  store: { name: string; slug: string };
  planName: string | null;
  role: "owner" | "admin";
  asyncChannel: string;
  now: Date;
}): IdentityClaims {
  const iat = Math.floor(input.now.getTime() / 1000);
  const extra = STATUS_TEXT[input.decision.status];
  return {
    wid: input.publicKey,
    sub: opaqueUserId(input.userId),
    name: input.userName.trim().slice(0, 120) || "Lojista",
    iat,
    exp: iat + TOKEN_TTL_S,
    jti: randomBytes(18).toString("base64url"),
    human: input.decision.humanAllowed,
    store: { name: input.store.name, url: `https://${input.store.slug}.shopconect.com.br` },
    plan: input.planName ?? "sem plano",
    role: input.role === "owner" ? "dono" : "admin",
    status: input.decision.status,
    tags: input.decision.tags,
    async_channel: extra ? `${extra} ${input.asyncChannel}` : input.asyncChannel,
  };
}
