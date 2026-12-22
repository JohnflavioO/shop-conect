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

/** Página da loja a divulgar. Vazio = página inicial; endereço de outro site = null. */
export function sharePage(input: string, hosts: string[]): URL | null {
  const main = hosts[0];
  if (!main) return null;
  const value = input.trim();
  try {
    if (!value) return new URL(`https://${main}/`);
    if (value.startsWith("/") && !value.startsWith("//")) return new URL(value, `https://${main}`);
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    url.protocol = "https:";
    return hosts.includes(url.host.toLowerCase()) ? url : null;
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
