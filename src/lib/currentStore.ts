import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

/** Loja nº 1 da plataforma (Bewê), com id fixo no banco (migração 20261215120000_lojas_base). */
export const BEWE_STORE_ID = "00000000-0000-4000-8000-000000000001";

/** Endereço que o visitante abriu: no servidor, o da requisição; no navegador, o da barra. */
export const currentHost = createIsomorphicFn()
  .server(() => {
    try {
      return getRequestHost({ xForwardedHost: true }) ?? "";
    } catch {
      return "";
    }
  })
  .client(() => window.location.host);

const CACHE_MS = 5 * 60_000;
const storeByHost = new Map<string, { id: Promise<string | null>; at: number }>();

/** Endereço sem loja: nenhuma loja é a padrão do sistema. */
export class StoreNotFoundError extends Error {
  constructor(host: string) {
    super(`Nenhuma loja neste endereço (${host || "sem endereço"}).`);
    this.name = "StoreNotFoundError";
  }
}

async function lookupStore(host: string): Promise<string | null> {
  const { data, error } = await getSupabase().rpc("storefront_store_id", { p_host: host });
  if (error) throw error;
  return typeof data === "string" ? data : null;
}

/**
 * Loja do endereço aberto (domínio próprio verificado ou <slug>.shopconect.com.br), ou null.
 * Sem fallback: endereço desconhecido não abre loja nenhuma.
 */
export function resolveStoreId(): Promise<string | null> {
  const host = (currentHost() ?? "").toLowerCase();
  if (!host || !isSupabaseConfigured()) return Promise.resolve(null);
  const cached = storeByHost.get(host);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.id;
  const id = lookupStore(host);
  id.catch(() => storeByHost.delete(host));
  storeByHost.set(host, { id, at: Date.now() });
  return id;
}

/** Loja que o visitante está vendo. Falha (não troca de loja) quando o endereço não tem loja. */
export async function currentStoreId(): Promise<string> {
  const id = await resolveStoreId();
  if (!id) throw new StoreNotFoundError(currentHost() ?? "");
  return id;
}

/** Loja que o usuário logado administra no painel, ou null se ele não administra nenhuma. */
export async function myAdminStoreId(): Promise<string | null> {
  const { data, error } = await getSupabase().rpc("my_admin_store_id");
  if (error) throw error;
  return typeof data === "string" ? data : null;
}

const adminStoreByUser = new Map<string, Promise<string>>();

/** Loja do painel para o usuário logado (guardada por usuário). Falha se ele não for admin. */
export async function adminStoreId(): Promise<string> {
  const { data } = await getSupabase().auth.getSession();
  const userId = data.session?.user.id ?? "";
  let store = adminStoreByUser.get(userId);
  if (!store) {
    store = myAdminStoreId().then((id) => {
      if (!id) throw new Error("Esta conta não administra nenhuma loja.");
      return id;
    });
    store.catch(() => adminStoreByUser.delete(userId));
    adminStoreByUser.set(userId, store);
  }
  return store;
}

/** Loja da página aberta: no painel (/admin), a do lojista; na vitrine, a do endereço. */
export function pageStoreId(): Promise<string> {
  const inAdmin = typeof window !== "undefined" && window.location.pathname.startsWith("/admin");
  return inAdmin ? adminStoreId() : currentStoreId();
}

/** Administrador geral da plataforma (tabela platform_admins). Falha de rede = não. */
export async function isPlatformAdmin(): Promise<boolean> {
  try {
    const { data } = await getSupabase().rpc("is_platform_admin");
    return data === true;
  } catch {
    return false;
  }
}
