/** Kit do parceiro: tipos, conferência do cadastro na Central e mensagens com o link do parceiro. */
import { imageInfo } from "@/lib/campaigns";

export type KitKind = "material" | "message" | "pitch";
export type KitChannel = "whatsapp" | "instagram" | "email";

export type KitItem = {
  id: string;
  kind: KitKind;
  title: string;
  body: string;
  channel: KitChannel | null;
  file_url: string | null;
  /** Artes adicionais do material (a primeira fica em file_url). */
  gallery: string[];
  /** Miniatura de PDF ou link. Ausente enquanto a coluna não existir no banco. */
  cover_url?: string | null;
  sort_order: number;
  published: boolean;
};

export type KitInput = Omit<KitItem, "id">;

export const KIT_KINDS: { kind: KitKind; label: string; hint: string }[] = [
  {
    kind: "message",
    label: "Mensagens prontas",
    hint: "Use {link} e {parceiro}: cada parceiro vê com os dados dele.",
  },
  {
    kind: "material",
    label: "Materiais",
    hint: "Artes, apresentação em PDF ou link (Canva, Drive).",
  },
  { kind: "pitch", label: "Roteiro de venda", hint: "Argumentos e respostas para dúvidas comuns." },
];

export const CHANNEL_LABEL: Record<KitChannel, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  email: "E-mail",
};

/** Arquivo do kit: até 3 MB, imagem (JPG, PNG, WebP) ou PDF, conferido pelos bytes. */
export const KIT_FILE_MAX = 3 * 1024 * 1024;
/** Máximo de artes adicionais num material (galeria). */
export const KIT_GALLERY_MAX = 30;

/** Todas as artes/arquivos do material, na ordem: file_url e depois a galeria. */
export const kitFiles = (i: Pick<KitItem, "file_url" | "gallery">) =>
  [i.file_url, ...(i.gallery ?? [])].filter((u): u is string => !!u);

export function kitFileType(
  bytes: Uint8Array,
): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (bytes.length > 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-")
    return "application/pdf";
  return imageInfo(bytes)?.type ?? null;
}

/** Troca {link} e {parceiro} pelos dados do parceiro. */
export function fillKitText(text: string, data: { link: string; parceiro: string }) {
  return text.replace(/\{link\}/gi, data.link).replace(/\{parceiro\}/gi, data.parceiro);
}

/** Abre o WhatsApp com a mensagem pronta (o parceiro escolhe o contato). */
export const whatsappShare = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** Confere e limpa o item vindo da Central. */
export function kitItemFromBody(b: Record<string, unknown> | null): KitInput | { error: string } {
  const kind = b?.["kind"];
  if (kind !== "material" && kind !== "message" && kind !== "pitch")
    return { error: "Tipo inválido." };
  const title = typeof b?.["title"] === "string" ? b["title"].trim() : "";
  const body = typeof b?.["body"] === "string" ? b["body"].replace(/\r\n/g, "\n").trim() : "";
  const fileRaw = typeof b?.["file_url"] === "string" ? b["file_url"].trim() : "";
  const galleryRaw = Array.isArray(b?.["gallery"]) ? (b["gallery"] as unknown[]) : [];
  const gallery = galleryRaw
    .filter((u): u is string => typeof u === "string")
    .map((u) => u.trim())
    .filter(Boolean);
  const cover = typeof b?.["cover_url"] === "string" ? b["cover_url"].trim() : "";
  const channelRaw = b?.["channel"];
  const order = Number(b?.["sort_order"] ?? 0);
  if (title.length < 2 || title.length > 120) return { error: "Título: de 2 a 120 letras." };
  if (body.length > 4000) return { error: "Texto: até 4.000 letras." };
  if (kind === "message" && !/\{link\}/i.test(body))
    return { error: "A mensagem precisa ter {link}, para levar o link de indicação do parceiro." };
  if (kind === "pitch" && body.length < 10) return { error: "Escreva o texto do roteiro." };
  if (kind === "material" && !fileRaw)
    return { error: "Envie o arquivo ou informe o link do material." };
  if (fileRaw && (!/^https:\/\//i.test(fileRaw) || fileRaw.length > 2048))
    return { error: "O link do material precisa começar com https://." };
  if (gallery.length > KIT_GALLERY_MAX)
    return { error: `Galeria: até ${KIT_GALLERY_MAX} artes por material.` };
  if (gallery.some((u) => !/^https:\/\//i.test(u) || u.length > 2048))
    return { error: "As artes da galeria precisam de endereço https://." };
  if (cover && (!/^https:\/\//i.test(cover) || cover.length > 2048))
    return { error: "A capa precisa de endereço https://." };
  const channel =
    kind === "message" &&
    (channelRaw === "whatsapp" || channelRaw === "instagram" || channelRaw === "email")
      ? channelRaw
      : kind === "message"
        ? "whatsapp"
        : null;
  return {
    kind,
    title,
    body,
    channel,
    file_url: kind === "material" ? fileRaw : null,
    gallery: kind === "material" ? gallery : [],
    // Só vai ao banco quando há capa ou quando ela foi retirada.
    ...(kind === "material" && "cover_url" in (b ?? {}) ? { cover_url: cover || null } : {}),
    sort_order: Number.isFinite(order) ? Math.max(0, Math.min(9999, Math.round(order))) : 0,
    published: b?.["published"] === true,
  };
}

/** O arquivo é PDF (pelo endereço)? */
export const isPdf = (url: string) => /\.pdf($|\?)/i.test(url);
/** Imagem para mostrar no cartão: a própria arte ou a capa do PDF/link. */
export const kitThumb = (i: Pick<KitItem, "file_url" | "cover_url">) =>
  i.cover_url || (i.file_url && isImage(i.file_url) ? i.file_url : null);
export const isImage = (url: string) => /\.(png|jpe?g|webp)($|\?)/i.test(url);
