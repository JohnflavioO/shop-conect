import { getConsent } from "@/lib/consent";
import { currentStoreId } from "@/lib/currentStore";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

/**
 * Medição própria da loja (tela Desempenho do lojista). Vale para toda loja.
 *
 * - Anônima: nada de nome, e-mail ou id de usuário; o código da visita some ao fechar a aba.
 * - Quem recusou a medição no aviso de cookies não é contado.
 * - Nunca interfere na compra: qualquer falha é ignorada.
 */
export type StoreEventType = "visit" | "product_view" | "add_to_cart" | "checkout" | "payment";
export type VisitSource =
  "instagram" | "facebook" | "whatsapp" | "google" | "tiktok" | "direto" | "outro";

const SESSION_KEY = "store-visit-id";
const sent = new Set<string>();
let memorySession: string | null = null;

/** Áreas internas não contam como visita à loja. */
export const isPrivatePath = (path: string) => /^\/(admin|admin-login)(\/|$)/.test(path);

function sessionId(): string {
  try {
    const saved = window.sessionStorage.getItem(SESSION_KEY);
    if (saved) return saved;
    const id = memorySession ?? crypto.randomUUID();
    window.sessionStorage.setItem(SESSION_KEY, id);
    return id;
  } catch {
    return (memorySession ??= crypto.randomUUID());
  }
}

const NAMES: [RegExp, VisitSource][] = [
  [/instagram|^ig$/, "instagram"],
  [/whatsapp|^wa\.me$|^wa$/, "whatsapp"],
  [/facebook|^fb$|^fb\.|^meta$/, "facebook"],
  [/tiktok/, "tiktok"],
  [/google/, "google"],
];
const byName = (value: string) => NAMES.find(([re]) => re.test(value))?.[1];

/** De onde veio a visita: primeiro o utm_source do link, depois o site anterior. */
export function visitSource(search: string, referrer: string, host: string): VisitSource {
  const params = new URLSearchParams(search);
  const utm = params.get("utm_source")?.trim().toLowerCase();
  if (utm) return byName(utm) ?? "outro";
  if (params.has("gclid")) return "google";
  let from = "";
  try {
    from = referrer ? new URL(referrer).host.toLowerCase() : "";
  } catch {
    /* endereço anterior inválido: trata como direto */
  }
  if (from && from !== host.toLowerCase()) return byName(from) ?? "outro";
  return params.has("fbclid") ? "facebook" : "direto";
}

const isPhone = () => /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

/** Registra um evento da vitrine, no máximo uma vez por página carregada. */
export async function recordStoreEvent(type: StoreEventType, productId?: string): Promise<void> {
  try {
    if (typeof window === "undefined" || !isSupabaseConfigured()) return;
    if (isPrivatePath(window.location.pathname) || navigator.webdriver) return;
    if (getConsent() === "denied") return;
    const key = `${type}:${productId ?? ""}`;
    if (sent.has(key)) return;
    sent.add(key);
    const visit = type === "visit";
    const source = visit
      ? visitSource(window.location.search, document.referrer, window.location.host)
      : null;
    const { error } = await getSupabase().rpc("record_store_event", {
      p_store: await currentStoreId(),
      p_session: sessionId(),
      p_type: type,
      p_product: productId ?? null,
      p_source: source,
      p_device: visit ? (isPhone() ? "celular" : "computador") : null,
    });
    if (error) sent.delete(key);
  } catch {
    /* medição nunca atrapalha a loja */
  }
}
