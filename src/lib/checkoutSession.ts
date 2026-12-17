import type { Session, SupabaseClient, User } from "@supabase/supabase-js";

/** Cliente que comprou sem criar conta (sessão anônima do Supabase). */
export const isGuest = (user: Pick<User, "is_anonymous"> | null | undefined) =>
  user?.is_anonymous === true;

export const GUEST_UNAVAILABLE =
  "Não foi possível iniciar a compra sem cadastro agora. Entre ou crie sua conta para continuar.";

/**
 * Sessão para o checkout: usa a do cliente, ou abre uma sessão de convidado
 * (sem e-mail e sem senha). Os pedidos continuam ligados a um usuário, então
 * estoque, limites e "Meus pedidos" funcionam igual para convidado e cliente.
 */
export async function ensureCheckoutSession(sb: SupabaseClient): Promise<Session> {
  const { data } = await sb.auth.getSession();
  if (data.session) return data.session;
  const guest = await sb.auth.signInAnonymously().catch(() => null);
  const session = guest?.data.session;
  if (!session || guest?.error) throw new Error(GUEST_UNAVAILABLE);
  return session;
}
