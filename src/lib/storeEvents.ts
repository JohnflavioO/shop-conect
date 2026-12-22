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
export type StoreEventType =
  | "visit"
  | "product_view"
  | "add_to_cart"
  | "checkout"
  | "payment"
  | "banner"
  | "category"
  | "search"
  | "whatsapp";
export type StoreEventDetail = {
  productId?: string;
  bannerId?: string;
  /** Categoria aberta ou texto buscado. */
  label?: string;
  /** Na busca: se algum produto apareceu. */
  found?: boolean;
};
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

/** Campanha do link e, quando a origem não é uma rede conhecida, o site ou nome dela. */
export function visitDetail(search: string, referrer: string, host: string) {
  const params = new URLSearchParams(search);
  const campaign = params.get("utm_campaign")?.trim().slice(0, 60) || null;
  if (visitSource(search, referrer, host) !== "outro") return { campaign, referrer: null };
  const utm = params.get("utm_source")?.trim().slice(0, 80);
  return { campaign, referrer: utm || new URL(referrer).host.replace(/^www\./, "").slice(0, 80) };
}

/** Link de conversa com a loja (wa.me/55…), não os de compartilhar. */
export const isWhatsAppChat = (href: string) =>
  /^https:\/\/(wa\.me\/\d|(api|web)\.whatsapp\.com\/send\/?\?(.*&)?phone=\d)/i.test(href);

type Place = { city: string | null; region: string | null };
/** Cidade aproximada. Se demorar ou falhar, a visita conta sem ela. */
async function fetchPlace(): Promise<Place> {
  try {
    const res = await fetch("/api/public/local", { signal: AbortSignal.timeout(2000) });
    if (res.ok) return (await res.json()) as Place;
  } catch {
    /* sem cidade */
  }
  return { city: null, region: null };
}

const isPhone = () => /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

/** Registra um evento da vitrine, no máximo uma vez por página carregada. */
export async function recordStoreEvent(
  type: StoreEventType,
  detail: StoreEventDetail = {},
): Promise<void> {
  try {
    if (typeof window === "undefined" || !isSupabaseConfigured()) return;
    if (isPrivatePath(window.location.pathname) || navigator.webdriver) return;
    if (getConsent() === "denied") return;
    const key = `${type}:${detail.productId ?? detail.bannerId ?? detail.label ?? ""}`;
    if (sent.has(key)) return;
    sent.add(key);
    const visit = type === "visit";
    // Lido já: o visitante pode mudar de página enquanto a cidade é consultada.
    const from = [window.location.search, document.referrer, window.location.host] as const;
    const origin = visit
      ? {
          p_source: visitSource(...from),
          p_device: isPhone() ? "celular" : "computador",
          p_campaign: visitDetail(...from).campaign,
          p_referrer: visitDetail(...from).referrer,
        }
      : {};
    const [store, place] = await Promise.all([currentStoreId(), visit ? fetchPlace() : null]);
    const { error } = await getSupabase().rpc("record_store_event", {
      p_store: store,
      p_session: sessionId(),
      p_type: type,
      ...(detail.productId ? { p_product: detail.productId } : {}),
      ...(detail.bannerId ? { p_banner: detail.bannerId } : {}),
      ...(detail.label ? { p_label: detail.label } : {}),
      ...(detail.found === undefined ? {} : { p_found: detail.found }),
      ...origin,
      ...(place ? { p_city: place.city, p_region: place.region } : {}),
    });
    if (error) sent.delete(key);
  } catch {
    /* medição nunca atrapalha a loja */
  }
}
