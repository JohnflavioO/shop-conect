/**
 * Regras do domínio próprio das lojas (usadas no painel e no servidor).
 * O lojista digita o domínio; aqui ele é limpo, validado e vira a lista de endereços
 * que a loja recebe (o domínio e, se for domínio principal, também o "www.").
 */

/** Terminações de dois níveis comuns (ex.: minhaloja.com.br é domínio principal). */
const SECOND_LEVEL = new Set([
  "com.br",
  "net.br",
  "org.br",
  "art.br",
  "blog.br",
  "app.br",
  "dev.br",
  "eco.br",
  "emp.br",
  "ind.br",
  "inf.br",
  "log.br",
  "med.br",
  "adv.br",
  "eng.br",
  "tec.br",
  "tur.br",
  "arq.br",
  "far.br",
  "odo.br",
  "psi.br",
  "vet.br",
  "com.pt",
  "co.uk",
  "com.ar",
  "com.mx",
  "com.co",
]);

/** Endereços que não podem ser usados como domínio de loja. */
/** Endereço técnico ou automático da plataforma: não é domínio próprio do lojista. */
export const isSystemHost = (host: string) =>
  host.endsWith(".shopconect.com.br") || host.endsWith(".vercel.app");

const BLOCKED_SUFFIXES = ["shopconect.com.br", "vercel.app", "vercel.com", "localhost"];

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export type DomainCheck = { ok: true; hostname: string } | { ok: false; error: string };

/** "https://WWW.MinhaLoja.com.br/produtos" -> "minhaloja.com.br" (tira protocolo, caminho e www). */
export function normalizeDomain(input: string): DomainCheck {
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  if (!host) return { ok: false, error: "Digite o domínio, por exemplo: minhaloja.com.br" };
  if (/[^a-z0-9.-]/.test(host))
    return {
      ok: false,
      error: "Use só letras sem acento, números, hífen e ponto. Ex.: minhaloja.com.br",
    };
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || host.length > 253)
    return { ok: false, error: "Esse domínio não parece válido. Ex.: minhaloja.com.br" };
  if (/^\d+$/.test(labels[labels.length - 1]!))
    return { ok: false, error: "Use um domínio, não um número de IP." };
  if (BLOCKED_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`)))
    return {
      ok: false,
      error: "Esse endereço é da plataforma. Use um domínio que você comprou.",
    };
  if (isApexDomain(host) === null)
    return { ok: false, error: "Digite o domínio completo, por exemplo: minhaloja.com.br" };
  return { ok: true, hostname: host };
}

/**
 * Domínio principal (minhaloja.com.br) = true; subdomínio (loja.meusite.com.br) = false;
 * só a terminação (com.br) = null.
 */
export function isApexDomain(host: string): boolean | null {
  const labels = host.split(".");
  const lastTwo = labels.slice(-2).join(".");
  const suffixLabels = SECOND_LEVEL.has(lastTwo) ? 2 : 1;
  if (labels.length <= suffixLabels) return null;
  return labels.length === suffixLabels + 1;
}

/** Endereços que a loja recebe: o domínio e, se for principal, também o www. */
export function domainHostnames(hostname: string): string[] {
  return isApexDomain(hostname) ? [hostname, `www.${hostname}`] : [hostname];
}

/** Registros de DNS que o lojista cria onde comprou o domínio. */
export type DnsRecord = { type: "A" | "CNAME"; name: string; value: string };

export const VERCEL_A_RECORD = "76.76.21.21";
export const VERCEL_CNAME = "cname.vercel-dns.com";

export function dnsRecords(
  hostname: string,
  a = VERCEL_A_RECORD,
  cname = VERCEL_CNAME,
): DnsRecord[] {
  if (isApexDomain(hostname))
    return [
      { type: "A", name: "@", value: a },
      { type: "CNAME", name: "www", value: cname },
    ];
  // Nome do registro: a parte antes do domínio principal (ex.: "loja" em loja.meusite.com.br).
  const labels = hostname.split(".");
  const suffix = SECOND_LEVEL.has(labels.slice(-2).join(".")) ? 3 : 2;
  return [{ type: "CNAME", name: labels.slice(0, -suffix).join("."), value: cname }];
}
