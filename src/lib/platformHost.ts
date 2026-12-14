import { currentHost } from "@/lib/currentStore";

/**
 * Endereços da plataforma (Shopconect): landing page e Central de lojas.
 * Qualquer outro endereço é site de loja. Para testar localmente, defina
 * VITE_PLATFORM_HOSTS (ex.: "localhost:8080") no .env.local.
 */
const DEFAULT_PLATFORM_HOSTS = ["shopconect.com.br", "www.shopconect.com.br"];

export const PLATFORM_NAME = "Shopconect";

/** Domínio dos endereços automáticos das lojas: <endereço>.shopconect.com.br */
export const STORE_BASE_DOMAIN = "shopconect.com.br";

export const storeAddress = (slug: string) => `${slug}.${STORE_BASE_DOMAIN}`;

export function platformHosts(): string[] {
  const extra = String(import.meta.env["VITE_PLATFORM_HOSTS"] ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...DEFAULT_PLATFORM_HOSTS, ...extra];
}

/**
 * Endereço da plataforma: os oficiais, as versões de teste da Vercel (*.vercel.app) e o
 * computador local. Loja só abre no endereço dela (subdomínio ou domínio próprio).
 */
export function isPlatformHost(host: string): boolean {
  const clean = host.trim().toLowerCase().replace(/\.$/, "");
  const name = clean.split(":")[0] ?? "";
  const hosts = platformHosts();
  if (hosts.includes(clean) || hosts.includes(name)) return true;
  return name === "localhost" || name === "127.0.0.1" || name.endsWith(".vercel.app");
}

/** O visitante abriu um endereço da plataforma (e não o site de uma loja)? */
export function onPlatformHost(): boolean {
  return isPlatformHost(currentHost() ?? "");
}

/** Páginas institucionais da plataforma. */
export const LEGAL_PAGES = ["/sobre", "/termos", "/privacidade", "/lgpd-cookies"];

/** Endereços curtos da plataforma que levam à página certa (sem cair na landing). */
export const PLATFORM_ALIASES: Record<string, string> = {
  "/entrar": "/painel",
  "/login": "/painel",
  "/cadastro": "/criar-loja",
};

/** Caminhos que existem no domínio da plataforma; o resto volta para a landing. */
export function allowedOnPlatform(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/central" ||
    pathname.startsWith("/central/") ||
    pathname.startsWith("/api/") ||
    pathname === "/criar-loja" ||
    pathname === "/painel" ||
    pathname === "/admin-login" ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/recuperar-senha" ||
    pathname === "/redefinir-senha" ||
    pathname === "/criar-senha" ||
    pathname === "/parceiro" ||
    pathname === "/seja-parceiro" ||
    LEGAL_PAGES.includes(pathname)
  );
}

/** Endereço principal da plataforma (landing, Central e painel dos lojistas). */
export const PLATFORM_ORIGIN = "https://www.shopconect.com.br";

/** Entrada única dos lojistas: o sistema descobre a loja pela conta. */
export const PANEL_LOGIN_URL = `${PLATFORM_ORIGIN}/painel`;

/**
 * O painel da loja aberto neste endereço deve ir para a Shopconect? Sim nos sites das lojas
 * (subdomínio ou domínio próprio). Não na própria plataforma, no computador local e nos
 * endereços da Vercel (versões de teste), onde o painel segue funcionando para testes.
 */
export function panelMovesToPlatform(host: string): boolean {
  const name = host.trim().toLowerCase().split(":")[0] ?? "";
  if (!name || isPlatformHost(host)) return false;
  return !(name === "localhost" || name === "127.0.0.1" || name.endsWith(".vercel.app"));
}

/**
 * O que um endereço abre: a plataforma, a loja daquele endereço ou um aviso de que não há
 * loja. `findStore` devolve a loja do endereço (ou null); nunca há loja padrão.
 */
export async function routeForHost(
  host: string,
  findStore: (host: string) => Promise<string | null>,
): Promise<{ kind: "platform" } | { kind: "store"; storeId: string } | { kind: "no-store" }> {
  if (isPlatformHost(host)) return { kind: "platform" };
  const storeId = await findStore(host);
  return storeId ? { kind: "store", storeId } : { kind: "no-store" };
}
