/** Conta do parceiro para receber e agenda de pagamento das comissões. Regras puras. */
import { formatCnpj, formatCpf, formatPhone, isValidCnpj, isValidCpf, onlyDigits } from "./br-docs";

export type PixKeyType = "cpf" | "cnpj" | "email" | "phone" | "random";
export type AccountType = "checking" | "savings" | "payment";

export const PIX_KEY_TYPES: { id: PixKeyType; label: string; placeholder: string }[] = [
  { id: "cpf", label: "CPF", placeholder: "000.000.000-00" },
  { id: "cnpj", label: "CNPJ", placeholder: "00.000.000/0000-00" },
  { id: "email", label: "E-mail", placeholder: "voce@email.com" },
  { id: "phone", label: "Celular", placeholder: "(00) 00000-0000" },
  { id: "random", label: "Chave aleatória", placeholder: "Cole a chave copiada do banco" },
];
export const ACCOUNT_TYPES: { id: AccountType; label: string }[] = [
  { id: "checking", label: "Conta corrente" },
  { id: "savings", label: "Poupança" },
  { id: "payment", label: "Conta de pagamento" },
];

export type PayoutAccount = {
  holder_name: string;
  holder_document: string;
  bank_name: string;
  branch: string | null;
  account_number: string | null;
  account_type: AccountType;
  pix_key_type: PixKeyType;
  pix_key: string;
  created_at?: string;
  updated_at?: string;
};
export type PayoutAccountForm = Record<
  "holder_name" | "holder_document" | "bank_name" | "branch" | "account_number" | "pix_key",
  string
> & { account_type: AccountType; pix_key_type: PixKeyType };

export type PartnerAccountData = {
  name: string;
  email: string;
  phone: string | null;
  avatar_path: string | null;
  pay_day: number;
  account: PayoutAccount | null;
  months: {
    month: string;
    open_cents: number;
    paid_cents: number;
    due_on: string;
    paid_on: string | null;
    closed: boolean;
  }[];
};

export type OpenPayout = {
  partner_id: string;
  name: string;
  email: string;
  phone: string | null;
  avatar_path: string | null;
  active: boolean;
  month: string;
  amount_cents: number;
  due_on: string;
  closed: boolean;
  commissions: {
    store: string;
    plan: string | null;
    pct: number;
    billing_cycle: string;
    paid_at: string;
    paid_cents: number;
    commission_cents: number;
  }[];
  account: PayoutAccount | null;
};
export type PaidPayout = {
  id: string;
  name: string;
  month: string;
  amount_cents: number;
  paid_on: string;
  pix_key: string | null;
  note: string | null;
};
export type PayoutAgenda = {
  pay_day: number;
  today: string;
  open: OpenPayout[];
  paid: PaidPayout[];
};

/** Chave Pix no formato que o banco guarda, ou null se não for válida para o tipo. */
export function normalizePixKey(type: PixKeyType, value: string): string | null {
  const v = value.trim();
  const digits = onlyDigits(v);
  switch (type) {
    case "cpf":
      return isValidCpf(digits) ? digits : null;
    case "cnpj":
      return isValidCnpj(digits) ? digits : null;
    case "phone": {
      const local = digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
      return /^[1-9]\d9\d{8}$/.test(local) ? `+55${local}` : null;
    }
    case "email":
      return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) && v.length <= 77 ? v.toLowerCase() : null;
    case "random":
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
        ? v.toLowerCase()
        : null;
  }
}

/** Chave Pix para ler na tela. Para pagar, copie sempre a chave original. */
export function pixKeyLabel(type: PixKeyType, key: string) {
  if (type === "cpf") return formatCpf(key);
  if (type === "cnpj") return formatCnpj(key);
  if (type === "phone") return formatPhone(key.replace(/^\+55/, ""));
  return key;
}
export const documentLabel = (d: string) => (d.length === 14 ? formatCnpj(d) : formatCpf(d));

/** Confere a conta digitada pelo parceiro e devolve os dados limpos ou o primeiro problema. */
export function payoutAccountFromForm(
  f: PayoutAccountForm,
): Omit<PayoutAccount, "created_at" | "updated_at"> | { error: string } {
  const holder = f.holder_name.trim().replace(/\s+/g, " ");
  const doc = onlyDigits(f.holder_document);
  const bank = f.bank_name.trim();
  const branch = f.branch.trim();
  const account = f.account_number.replace(/[\s.]/g, "");
  if (holder.length < 3) return { error: "Informe o nome do titular da conta." };
  if (!isValidCpf(doc) && !isValidCnpj(doc))
    return { error: "Informe um CPF ou CNPJ válido do titular." };
  if (bank.length < 2) return { error: "Informe o banco." };
  if (branch && !/^\d{1,6}(-[\dXx])?$/.test(branch)) return { error: "Agência inválida." };
  if (account && !/^\d{1,15}(-[\dXx])?$/.test(account))
    return { error: "Conta inválida. Use números e o dígito, como 12345-6." };
  const key = normalizePixKey(f.pix_key_type, f.pix_key);
  if (!key) return { error: "A chave Pix não confere com o tipo escolhido." };
  return {
    holder_name: holder,
    holder_document: doc,
    bank_name: bank,
    branch: branch || null,
    account_number: account || null,
    account_type: f.account_type,
    pix_key_type: f.pix_key_type,
    pix_key: key,
  };
}

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
/** "2027-02-10" → "10/02/2027", sem passar por fuso. */
export const dateLabel = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

const REMIND_DAYS = 5;
/** Situação de um pagamento em aberto. `remind`: entra no aviso da Central. */
export function payoutSituation(p: { closed: boolean; due_on: string }, today: string) {
  if (!p.closed)
    return { label: "Mês em andamento", tone: "neutral" as const, remind: false, late: false };
  const days = dayNumber(p.due_on) - dayNumber(today);
  if (days < 0)
    return {
      label: `Atrasado há ${-days} ${days === -1 ? "dia" : "dias"}`,
      tone: "danger" as const,
      remind: true,
      late: true,
    };
  if (days === 0) return { label: "Pagar hoje", tone: "warn" as const, remind: true, late: false };
  return {
    label: `Pagar em ${days} ${days === 1 ? "dia" : "dias"}`,
    tone: days <= REMIND_DAYS ? ("warn" as const) : ("neutral" as const),
    remind: days <= REMIND_DAYS,
    late: false,
  };
}

export function payoutReminders(a: Pick<PayoutAgenda, "open" | "today">) {
  const due = a.open.filter((p) => payoutSituation(p, a.today).remind);
  return {
    count: due.length,
    late: due.filter((p) => payoutSituation(p, a.today).late).length,
    total_cents: due.reduce((s, p) => s + Number(p.amount_cents), 0),
  };
}

/** Conta trocada há pouco (não é o primeiro cadastro): vale confirmar antes de pagar. */
export function accountChangedRecently(a: PayoutAccount, today: string) {
  if (!a.updated_at || !a.created_at || a.updated_at === a.created_at) return false;
  return dayNumber(today) - dayNumber(a.updated_at.slice(0, 10)) <= 30;
}

/** Foto do parceiro: sai sempre quadrada neste tamanho. */
export const AVATAR_SIZE = 400;
export const AVATAR_MIN = 200;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Recorte quadrado central da imagem. */
export function centerCrop(width: number, height: number) {
  const side = Math.min(width, height);
  return { x: Math.round((width - side) / 2), y: Math.round((height - side) / 2), side };
}
