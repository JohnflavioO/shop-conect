/**
 * Campanhas no painel do lojista: regras puras (sem banco), usadas pelas rotas da Central e do painel.
 * O servidor decide tudo pela loja da sessão; nada que o navegador mande entra na escolha.
 */

export type StoreSituation = "teste" | "ativa" | "suspensa";
export const STORE_SITUATIONS: readonly StoreSituation[] = ["teste", "ativa", "suspensa"];

/** banner: faixa 4:1 na Visão geral. popup: janela 4:5, no máximo 1 vez por dia. */
export type CampaignFormat = "banner" | "popup";
export const CAMPAIGN_FORMATS: readonly CampaignFormat[] = ["banner", "popup"];

export type Campaign = {
  id: string;
  format: CampaignFormat;
  status: "draft" | "published" | "paused";
  title: string;
  body: string;
  cta_label: string;
  link: string;
  image_url: string | null;
  image_alt: string;
  plan_ids: string[];
  store_statuses: string[];
  starts_at: string | null;
  ends_at: string | null;
  priority: number;
  dismissible: boolean;
  max_impressions_per_store: number | null;
};

/** O que o lojista recebe: só o necessário para desenhar o banner. */
export type PublicCampaign = Pick<
  Campaign,
  | "id"
  | "format"
  | "title"
  | "body"
  | "cta_label"
  | "link"
  | "image_url"
  | "image_alt"
  | "dismissible"
>;

export const LIMITS = { title: 60, body: 140, cta: 24, alt: 140, link: 300 } as const;
export const IMAGE = {
  maxBytes: 512_000,
  types: ["image/jpeg", "image/png", "image/webp"] as const,
} as const;

/** Proporção e largura mínima da arte de cada formato. */
export const IMAGE_FORMAT = {
  banner: { ratio: 4, minWidth: 800, label: "4:1", example: "1200×300" },
  popup: { ratio: 0.8, minWidth: 600, label: "4:5", example: "1080×1350" },
} as const satisfies Record<CampaignFormat, unknown>;

/** Dia (AAAA-MM-DD) no horário de Brasília (UTC-3, sem horário de verão). */
export const brDay = (t: number) => new Date(t - 3 * 3_600_000).toISOString().slice(0, 10);

/**
 * Situação da loja para o público da campanha. Fora das três (atraso, cancelada, teste vencido,
 * sem assinatura): nenhuma campanha.
 */
export function storeSituation(
  store: { status: string } | null,
  sub: { status: string; trial_ends_at: string | null } | null,
  now: Date,
): StoreSituation | null {
  if (!store) return null;
  if (store.status === "suspended") return "suspensa";
  if (store.status !== "active" || !sub) return null;
  if (sub.status === "trialing") {
    const end = sub.trial_ends_at ? Date.parse(sub.trial_ends_at) : NaN;
    return Number.isFinite(end) && end > now.getTime() ? "teste" : null;
  }
  if (sub.status === "active" || sub.status === "courtesy") return "ativa";
  return null;
}

const HTML = /[<>]/;
const SHOPCONECT_HOSTS = new Set(["shopconect.com.br", "www.shopconect.com.br"]);

/** Destino do botão: página do painel (/admin/...) ou endereço https da Shopconect. */
export function linkAllowed(link: string): boolean {
  const value = link.trim();
  if (/^\/admin(\/[A-Za-z0-9\-._~/?=&%#]*)?$/.test(value) && !value.startsWith("//")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && SHOPCONECT_HOSTS.has(url.hostname) && !url.username;
  } catch {
    return false;
  }
}

/** Confere tudo que uma campanha precisa para ir ao ar. Lista vazia = pode publicar. */
export function publishErrors(c: Campaign, knownPlanIds: readonly string[]): string[] {
  const errors: string[] = [];
  const text = (value: string, label: string, max: number) => {
    const v = value.trim();
    if (!v) errors.push(`${label} é obrigatório.`);
    else if (v.length > max) errors.push(`${label}: até ${max} caracteres.`);
    else if (HTML.test(v)) errors.push(`${label} não pode ter < ou >.`);
  };
  text(c.title, "Título", LIMITS.title);
  text(c.body, "Texto", LIMITS.body);
  text(c.cta_label, "Texto do botão", LIMITS.cta);
  text(c.image_alt, "Texto alternativo da imagem", LIMITS.alt);
  if (!c.image_url) errors.push("Envie a imagem.");
  if (!c.link.trim()) errors.push("Link de destino é obrigatório.");
  else if (!linkAllowed(c.link))
    errors.push("Link: use uma página do painel (/admin/...) ou https://shopconect.com.br.");
  const plans = c.plan_ids.filter((id) => knownPlanIds.includes(id));
  if (!plans.length) errors.push("Escolha ao menos um plano.");
  if (plans.length !== c.plan_ids.length) errors.push("Há plano que não existe mais no público.");
  if (!c.store_statuses.length) errors.push("Escolha ao menos uma situação da loja.");
  if (c.store_statuses.some((s) => !STORE_SITUATIONS.includes(s as StoreSituation)))
    errors.push("Situação da loja inválida.");
  const start = c.starts_at ? Date.parse(c.starts_at) : NaN;
  const end = c.ends_at ? Date.parse(c.ends_at) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end)) errors.push("Informe início e fim.");
  else if (end <= start) errors.push("O fim precisa ser depois do início.");
  if (!Number.isInteger(c.priority) || c.priority < 0 || c.priority > 1000)
    errors.push("Prioridade: de 0 a 1000.");
  if (
    c.max_impressions_per_store !== null &&
    (!Number.isInteger(c.max_impressions_per_store) ||
      c.max_impressions_per_store < 1 ||
      c.max_impressions_per_store > 10_000)
  )
    errors.push("Limite de exibições: de 1 a 10000, ou vazio para sem limite.");
  return errors;
}

export type StoreHistory = {
  impressions: Record<string, number>;
  dismissed: ReadonlySet<string>;
  /** Última exibição de cada campanha para a loja (ISO). */
  lastImpression?: Record<string, string>;
};

/**
 * No máximo uma campanha para a loja: publicada, no período, para o plano e a situação dela,
 * não fechada e abaixo do limite de exibições. Maior prioridade; empate = início mais recente.
 */
/** Banners que se revezam no carrossel do painel (no máximo). */
export const MAX_BANNERS = 5;

/**
 * Todas as campanhas do formato que a loja pode ver agora, na ordem do carrossel:
 * maior prioridade primeiro; empate = início mais recente.
 */
export function pickCampaigns(
  campaigns: readonly Campaign[],
  store: { planId: string | null; situation: StoreSituation | null },
  history: StoreHistory,
  now: Date,
  format: CampaignFormat = "banner",
): Campaign[] {
  if (!store.planId || !store.situation) return [];
  const t = now.getTime();
  const today = brDay(t);
  const eligible = campaigns.filter((c) => {
    if ((c.format ?? "banner") !== format) return false;
    // Popup: no máximo 1 vez por dia (Brasília).
    const last = history.lastImpression?.[c.id];
    if (format === "popup" && last && brDay(Date.parse(last)) === today) return false;
    if (c.status !== "published" || !c.starts_at || !c.ends_at || !c.image_url) return false;
    if (Date.parse(c.starts_at) > t || Date.parse(c.ends_at) <= t) return false;
    if (!c.plan_ids.includes(store.planId!)) return false;
    if (!c.store_statuses.includes(store.situation!)) return false;
    if (history.dismissed.has(c.id)) return false;
    const seen = history.impressions[c.id] ?? 0;
    return c.max_impressions_per_store === null || seen < c.max_impressions_per_store;
  });
  eligible.sort(
    (a, b) => b.priority - a.priority || Date.parse(b.starts_at!) - Date.parse(a.starts_at!),
  );
  return eligible;
}

/** A primeira da fila (o popup usa só uma). */
export function pickCampaign(
  campaigns: readonly Campaign[],
  store: { planId: string | null; situation: StoreSituation | null },
  history: StoreHistory,
  now: Date,
  format: CampaignFormat = "banner",
): Campaign | null {
  return pickCampaigns(campaigns, store, history, now, format)[0] ?? null;
}

export function toPublic(c: Campaign): PublicCampaign {
  return {
    id: c.id,
    format: c.format ?? "banner",
    title: c.title,
    body: c.body,
    cta_label: c.cta_label,
    link: c.link,
    image_url: c.image_url,
    image_alt: c.image_alt,
    dismissible: c.dismissible,
  };
}

/** Tipo e dimensões lidos dos bytes (não do nome nem do tipo declarado). */
export function imageInfo(
  bytes: Uint8Array,
): { type: (typeof IMAGE.types)[number]; width: number; height: number } | null {
  const b = bytes;
  const u16 = (i: number) => (b[i]! << 8) | b[i + 1]!;
  const u32 = (i: number) =>
    ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
  const le24 = (i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
  if (b.length > 24 && u32(0) === 0x89504e47 && u32(4) === 0x0d0a1a0a)
    return { type: "image/png", width: u32(16), height: u32(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      const len = u16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { type: "image/jpeg", width: u16(i + 7), height: u16(i + 5) };
      i += 2 + len;
    }
    return null;
  }
  const ascii = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  if (b.length > 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    if (kind === "VP8X") return { type: "image/webp", width: le24(24) + 1, height: le24(27) + 1 };
    if (kind === "VP8 ")
      return { type: "image/webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (kind === "VP8L") {
      const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
      return {
        type: "image/webp",
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
  }
  return null;
}
const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);

/** Imagem aceita: JPG, PNG ou WebP de verdade, até 500 KB, na proporção do formato (±3%). */
export function imageErrors(bytes: Uint8Array, format: CampaignFormat = "banner"): string[] {
  const spec = IMAGE_FORMAT[format];
  if (bytes.length > IMAGE.maxBytes) return ["Imagem: até 500 KB."];
  const info = imageInfo(bytes);
  if (!info) return ["Imagem: use JPG, PNG ou WebP."];
  const errors: string[] = [];
  if (info.width < spec.minWidth) errors.push(`Imagem: largura mínima ${spec.minWidth}px.`);
  const ratio = info.width / Math.max(1, info.height);
  if (Math.abs(ratio - spec.ratio) / spec.ratio > 0.03)
    errors.push(
      `Imagem: proporção ${spec.label} (ex.: ${spec.example}). Recebida ${info.width}×${info.height}.`,
    );
  return errors;
}
