import { getSupabase } from "@/lib/supabase";

/** De qual login da Shopconect a pessoa pediu "Esqueci a senha" (sem valor: painel da loja). */
export type ResetOrigin = "parceiro" | "central";
export type LoginPath = "/parceiro" | "/central/entrar" | "/admin-login";

const KEY = "shopconect-senha-origem";
const MAX_AGE_MS = 24 * 3_600_000;

export function parseResetOrigin(value: unknown): ResetOrigin | undefined {
  return value === "parceiro" || value === "central" ? value : undefined;
}

export function loginPathFor(origin: ResetOrigin | undefined): LoginPath {
  if (origin === "parceiro") return "/parceiro";
  return origin === "central" ? "/central/entrar" : "/admin-login";
}

/** Guarda a origem até o link do e-mail ser aberto. Vindo do painel, apaga a anterior. */
export function rememberResetOrigin(origin: ResetOrigin | undefined): void {
  try {
    if (origin) window.localStorage.setItem(KEY, JSON.stringify({ origin, at: Date.now() }));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Navegador sem armazenamento: a conta decide o destino.
  }
}

function takeResetOrigin(): ResetOrigin | undefined {
  try {
    const raw = window.localStorage.getItem(KEY);
    window.localStorage.removeItem(KEY);
    const saved = raw ? (JSON.parse(raw) as { origin?: unknown; at?: unknown }) : null;
    if (typeof saved?.at !== "number" || Date.now() - saved.at > MAX_AGE_MS) return undefined;
    return parseResetOrigin(saved.origin);
  } catch {
    return undefined;
  }
}

/**
 * Para onde ir depois de criar a senha na Shopconect. Vale o login de onde a pessoa saiu; se o
 * link foi aberto em outro aparelho, quem é parceiro e não tem loja vai para a área do parceiro.
 */
export async function pathAfterPasswordReset(): Promise<LoginPath> {
  const origin = takeResetOrigin();
  if (origin) return loginPathFor(origin);
  try {
    const sb = getSupabase();
    const [partner, store] = await Promise.all([
      sb.rpc("my_partner_dashboard"),
      sb.rpc("my_admin_store_id"),
    ]);
    if (!partner.error && partner.data && !store.error && !store.data) return "/parceiro";
  } catch {
    // Sem resposta: segue para o login do painel.
  }
  return "/admin-login";
}
