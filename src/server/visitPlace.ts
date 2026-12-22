export type VisitPlace = { city: string | null; region: string | null };

/** Cidade e estado (UF) no Brasil; fora dele, só "Exterior". Sem cabeçalho: desconhecido. */
export function visitPlace(headers: Headers): VisitPlace {
  const country = headers.get("x-vercel-ip-country")?.toUpperCase();
  if (!country) return { city: null, region: null };
  if (country !== "BR") return { city: null, region: "Exterior" };
  const uf = headers.get("x-vercel-ip-country-region")?.toUpperCase() ?? "";
  if (!/^[A-Z]{2}$/.test(uf)) return { city: null, region: null };
  let city: string | null = null;
  try {
    city = decodeURIComponent(headers.get("x-vercel-ip-city") ?? "").trim() || null;
  } catch {
    /* cidade ilegível: fica só o estado */
  }
  return { city, region: uf };
}
