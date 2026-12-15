/**
 * Link de indicação do parceiro de vendas: ?ref=codigo no site da Shopconect.
 * O código fica guardado 60 dias neste navegador e vai junto no cadastro da loja.
 * O banco só liga a loja se o código for de um parceiro ativo; código errado é ignorado.
 */
const KEY = "shopconect:parceiro-ref";
const TTL_MS = 60 * 24 * 60 * 60 * 1000;
export const REFERRAL_CODE = /^[a-z0-9][a-z0-9-]{2,30}$/;

export function normalizeReferral(value: string | null | undefined): string | null {
  const code = (value ?? "").trim().toLowerCase();
  return REFERRAL_CODE.test(code) ? code : null;
}

/** Guarda o ?ref= da URL atual (o último link clicado vale). Devolve o código guardado. */
export function captureReferral(
  search: string = typeof window === "undefined" ? "" : window.location.search,
): string | null {
  const code = normalizeReferral(new URLSearchParams(search).get("ref"));
  if (!code) return null;
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));
  } catch {
    /* sem armazenamento: só vale se criar a loja direto pelo link */
  }
  return code;
}

const VISITOR_KEY = "shopconect:visitante";

/** Identificador aleatório deste navegador, só para contar cada visitante uma vez no funil. */
export function visitorId(): string | null {
  try {
    const saved = localStorage.getItem(VISITOR_KEY);
    if (saved && /^[0-9a-f-]{36}$/.test(saved)) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(VISITOR_KEY, id);
    return id;
  } catch {
    return null;
  }
}

/** Registra uma etapa do funil do parceiro. Falha em silêncio: nunca atrapalha o visitante. */
export async function trackReferral(code: string, kind: "click" | "signup") {
  const visitor = visitorId();
  if (!visitor) return;
  try {
    const { getSupabase, isSupabaseConfigured } = await import("@/lib/supabase");
    if (!isSupabaseConfigured()) return;
    await getSupabase().rpc("track_referral", { p_code: code, p_kind: kind, p_visitor: visitor });
  } catch {
    /* funil é só estatística */
  }
}

export function readReferral(now = Date.now()): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      code?: string;
      at?: number;
    } | null;
    if (!saved?.code || typeof saved.at !== "number" || now - saved.at > TTL_MS) return null;
    return normalizeReferral(saved.code);
  } catch {
    return null;
  }
}

export function clearReferral() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nada a limpar */
  }
}
