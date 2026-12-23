/** Parceiros de vendas: regras puras usadas pela Central, pela rota e pela área do parceiro. */
import { REFERRAL_CODE } from "@/lib/referral";

export type PartnerInput = {
  name: string;
  email: string;
  code: string;
  /** Comissão especial (%). null = segue a tabela por plano. */
  commission_pct: number | null;
  active: boolean;
};

export type PartnerStore = {
  id?: string;
  name: string;
  slug?: string;
  plan: string | null;
  subscription_status: string | null;
  store_status: string;
  linked_at: string;
  by_link?: boolean;
  created_at?: string;
  billing_cycle?: "monthly" | "semiannual" | null;
  current_period_end?: string | null;
  last_paid_at?: string | null;
  paid_this_month?: boolean;
  total_commission_cents?: number;
};

/** Plano na tabela do programa: quanto o parceiro ganha em cada pagamento. */
export type PartnerPlan = {
  id: string;
  name: string;
  price_monthly: number;
  semiannual_discount_pct: number;
  commission_pct: number;
  monthly_commission_cents: number;
  semiannual_commission_cents: number | null;
};

/** Plano como a Central edita a tabela. */
export type PlanCommission = {
  id: string;
  name: string;
  price_monthly: number;
  is_active: boolean;
  semiannual_discount_pct: number;
  commission_pct: number;
};

/** Comissão de um pagamento: % sobre o valor pago, em centavos. */
export function commissionCents(
  priceReais: number,
  pct: number,
  cycle: "monthly" | "semiannual" = "monthly",
  discountPct = 0,
) {
  const paid = cycle === "semiannual" ? priceReais * 6 * (1 - discountPct / 100) : priceReais;
  return Math.round((paid * 100 * pct) / 100);
}

export const pctLabel = (pct: number) => `${String(pct).replace(".", ",")}%`;

export type PartnerSummary = PartnerInput & {
  id: string;
  has_account: boolean;
  created_at: string;
  stores: PartnerStore[];
  month_commission_cents: number;
  total_commission_cents: number;
};

export type PartnerApplication = {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string | null;
  about: string | null;
  channels: string[];
  channel_other: string | null;
  profile: string | null;
  occupation: string | null;
  clients_range: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at: string | null;
};

/** Opções do "Seja um parceiro". Os ids são os mesmos aceitos no banco. */
export const PARTNER_CHANNELS = [
  { id: "instagram", label: "Instagram" },
  { id: "tiktok", label: "TikTok" },
  { id: "youtube", label: "YouTube" },
  { id: "facebook", label: "Facebook (página ou grupos)" },
  { id: "whatsapp", label: "WhatsApp (contatos, grupos ou lista)" },
  { id: "site", label: "Site ou blog" },
  { id: "anuncios", label: "Anúncios pagos" },
  { id: "eventos", label: "Eventos e feiras" },
  { id: "visitas", label: "Visita a lojistas da região" },
  { id: "clientes", label: "Clientes que já atendo" },
  { id: "outro", label: "Outro" },
] as const;

export const PARTNER_OCCUPATIONS = [
  { id: "agencia", label: "Agência ou social media" },
  { id: "designer_dev", label: "Designer ou desenvolvedor" },
  { id: "criador", label: "Criador de conteúdo" },
  { id: "consultor_vendedor", label: "Consultor ou vendedor" },
  { id: "contador", label: "Contador" },
  { id: "lojista", label: "Lojista" },
  { id: "outro", label: "Outro" },
] as const;

export const PARTNER_CLIENT_RANGES = [
  { id: "nenhum", label: "Ainda não" },
  { id: "1a5", label: "De 1 a 5" },
  { id: "6a20", label: "De 6 a 20" },
  { id: "mais20", label: "Mais de 20" },
] as const;

const WITH_PROFILE = ["instagram", "tiktok", "youtube", "facebook", "site"];
/** Rede social ou site marcado: o formulário pede o perfil para a análise. */
export const needsProfile = (channels: readonly string[]) =>
  channels.some((c) => WITH_PROFILE.includes(c));

const labelOf = (list: readonly { id: string; label: string }[], id: string | null) =>
  list.find((o) => o.id === id)?.label ?? null;

/** Respostas do pedido prontas para ler na Central; pergunta sem resposta não aparece. */
export function applicationAnswers(
  a: Pick<
    PartnerApplication,
    "channels" | "channel_other" | "profile" | "occupation" | "clients_range"
  >,
) {
  const channels = (a.channels ?? [])
    .map((c) =>
      c === "outro" && a.channel_other ? `Outro: ${a.channel_other}` : labelOf(PARTNER_CHANNELS, c),
    )
    .filter(Boolean)
    .join(", ");
  return [
    { label: "Onde vai divulgar", value: channels },
    { label: "Perfil ou site", value: a.profile },
    { label: "O que faz", value: labelOf(PARTNER_OCCUPATIONS, a.occupation) },
    { label: "Lojistas que atende", value: labelOf(PARTNER_CLIENT_RANGES, a.clients_range) },
  ].filter((x): x is { label: string; value: string } => Boolean(x.value));
}

/** Sugestão de código do link a partir do nome: "Maria da Silva" → "maria-silva". */
export function suggestCode(name: string) {
  const words = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const code = [words[0], words.length > 1 ? words[words.length - 1] : ""]
    .filter(Boolean)
    .join("-");
  return code.length >= 3 ? code.slice(0, 31) : "";
}

/** WhatsApp para link wa.me (Brasil quando vier só DDD + número). */
export const whatsappLink = (phone: string) =>
  `https://wa.me/${phone.length <= 11 ? "55" + phone : phone}`;

export type PartnerDashboard = {
  name: string;
  code: string;
  commission_pct: number | null;
  plans: PartnerPlan[];
  stores: PartnerStore[];
  months: { month: string; payments: number; paid_cents: number; commission_cents: number }[];
  payments: {
    store: string;
    plan: string | null;
    billing_cycle: string;
    paid_at: string;
    paid_cents: number;
    pct: number;
    commission_cents: number;
  }[];
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Confere e limpa o cadastro vindo da tela. */
export function partnerFromBody(
  b: Record<string, unknown> | null,
): PartnerInput | { error: string } {
  const name = typeof b?.["name"] === "string" ? b["name"].trim().slice(0, 120) : "";
  const email = typeof b?.["email"] === "string" ? b["email"].trim().toLowerCase() : "";
  const code = typeof b?.["code"] === "string" ? b["code"].trim().toLowerCase() : "";
  const rawPct = b?.["commission_pct"];
  const pct = rawPct === null || rawPct === undefined || rawPct === "" ? null : Number(rawPct);
  if (name.length < 2) return { error: "Informe o nome do parceiro." };
  if (!EMAIL.test(email)) return { error: "Informe um e-mail válido." };
  if (!REFERRAL_CODE.test(code))
    return {
      error: "Código do link: 3 a 31 letras minúsculas, números ou hífen (ex.: joao-vendas).",
    };
  if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100))
    return { error: "Comissão especial: de 0 a 100 (%), ou deixe vazio para seguir a tabela." };
  return {
    name,
    email,
    code,
    commission_pct: pct === null ? null : Math.round(pct * 100) / 100,
    active: b?.["active"] !== false,
  };
}

/** Situação da loja em palavras, para o parceiro e a Central. */
export function partnerStoreSituation(
  s: Pick<PartnerStore, "store_status" | "subscription_status">,
) {
  if (s.store_status === "suspended") return { label: "Suspensa", tone: "danger" as const };
  switch (s.subscription_status) {
    case "trialing":
      return { label: "Em teste", tone: "neutral" as const };
    case "active":
      return { label: "Pagando", tone: "good" as const };
    case "courtesy":
      return { label: "Cortesia", tone: "neutral" as const };
    case "past_due":
      return { label: "Atrasada", tone: "warn" as const };
    case "canceled":
      return { label: "Cancelada", tone: "danger" as const };
    default:
      return { label: "Sem assinatura", tone: "neutral" as const };
  }
}

/**
 * Comissão do mês de cada loja indicada. Só é confirmada quando o pagamento entra; até lá aparece
 * como aguardando. Semestral pago vale até o fim do período.
 */
export function storeCommissionStatus(s: PartnerStore, now = new Date()) {
  if (s.paid_this_month) return { label: "Comissão do mês confirmada", tone: "good" as const };
  const periodEnd = s.current_period_end ? new Date(s.current_period_end) : null;
  if (s.billing_cycle === "semiannual" && s.last_paid_at && periodEnd && periodEnd > now)
    return {
      label: `Semestral pago até ${periodEnd.toLocaleDateString("pt-BR")}`,
      tone: "good" as const,
    };
  switch (s.subscription_status) {
    case "trialing":
      return { label: "Em teste: sem cobrança ainda", tone: "neutral" as const };
    case "active":
      return { label: "Aguardando o pagamento do mês", tone: "warn" as const };
    case "past_due":
      return { label: "Pagamento atrasado: sem comissão até pagar", tone: "danger" as const };
    case "canceled":
      return { label: "Assinatura cancelada: sem comissão", tone: "danger" as const };
    default:
      return { label: "Sem cobrança: não gera comissão", tone: "neutral" as const };
  }
}

export const referralLink = (origin: string, code: string) =>
  `${origin.replace(/\/+$/, "")}/criar-loja?ref=${code}`;

export const cents = (v: number) =>
  (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** "2027-01" → "jan/2027". */
export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  const names = [
    "jan",
    "fev",
    "mar",
    "abr",
    "mai",
    "jun",
    "jul",
    "ago",
    "set",
    "out",
    "nov",
    "dez",
  ];
  return `${names[m - 1]}/${y}`;
}
