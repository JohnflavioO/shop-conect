/** Parceiros de vendas: regras puras usadas pela Central, pela rota e pela área do parceiro. */
import { REFERRAL_CODE } from "@/lib/referral";

export type PartnerInput = {
  name: string;
  email: string;
  code: string;
  commission_pct: number;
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
};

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
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at: string | null;
};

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
  commission_pct: number;
  stores: PartnerStore[];
  months: { month: string; paid_cents: number; commission_cents: number }[];
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Confere e limpa o cadastro vindo da tela. */
export function partnerFromBody(
  b: Record<string, unknown> | null,
): PartnerInput | { error: string } {
  const name = typeof b?.["name"] === "string" ? b["name"].trim().slice(0, 120) : "";
  const email = typeof b?.["email"] === "string" ? b["email"].trim().toLowerCase() : "";
  const code = typeof b?.["code"] === "string" ? b["code"].trim().toLowerCase() : "";
  const pct = Number(b?.["commission_pct"]);
  if (name.length < 2) return { error: "Informe o nome do parceiro." };
  if (!EMAIL.test(email)) return { error: "Informe um e-mail válido." };
  if (!REFERRAL_CODE.test(code))
    return {
      error: "Código do link: 3 a 31 letras minúsculas, números ou hífen (ex.: joao-vendas).",
    };
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: "Comissão: de 0 a 100 (%)." };
  return {
    name,
    email,
    code,
    commission_pct: Math.round(pct * 100) / 100,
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
