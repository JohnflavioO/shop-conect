import { isSystemHost } from "@/lib/customDomain";
import { storeAddress } from "@/lib/platformHost";

/** Links de divulgação com a origem marcada, para a tela Desempenho separar cada canal. */
export const SHARE_CHANNELS = [
  { key: "instagram-bio", label: "Instagram (bio)", source: "instagram", campaign: "bio" },
  {
    key: "instagram-stories",
    label: "Instagram (stories)",
    source: "instagram",
    campaign: "stories",
  },
  { key: "whatsapp", label: "WhatsApp", source: "whatsapp", campaign: "" },
  { key: "facebook", label: "Facebook", source: "facebook", campaign: "" },
  { key: "tiktok", label: "TikTok", source: "tiktok", campaign: "" },
] as const;

/** "Dia das Mães 2027" → "dia-das-maes-2027" */
export const campaignSlug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/**
 * Endereços da loja; o primeiro é o divulgado: domínio próprio (sem www, se houver) ou
 * <loja>.shopconect.com.br. Endereço técnico (*.vercel.app) nunca é divulgado.
 */
export function shareHosts(verified: string[], slug: string): string[] {
  const own = verified
    .filter((h) => !isSystemHost(h))
    .sort((a, b) => Number(a.startsWith("www.")) - Number(b.startsWith("www.")));
  return [...new Set([...own, storeAddress(slug), ...verified])];
}

/** Página a divulgar, sempre no endereço principal. Vazio = início; outro site = null. */
export function sharePage(input: string, hosts: string[]): URL | null {
  const main = hosts[0];
  if (!main) return null;
  const value = input.trim();
  try {
    if (!value) return new URL(`https://${main}/`);
    if (value.startsWith("/") && !value.startsWith("//")) return new URL(value, `https://${main}`);
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    url.protocol = "https:";
    if (!hosts.includes(url.host.toLowerCase())) return null;
    url.host = main;
    return url;
  } catch {
    return null;
  }
}

export function shareLink(page: URL, source: string, campaign: string): string {
  const url = new URL(page);
  for (const key of [...url.searchParams.keys()])
    if (key.startsWith("utm_")) url.searchParams.delete(key);
  url.searchParams.set("utm_source", source);
  const slug = campaignSlug(campaign);
  if (slug) url.searchParams.set("utm_campaign", slug);
  return url.toString();
}
