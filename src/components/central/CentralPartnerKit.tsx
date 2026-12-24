import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, EyeOff, FileText, Loader2, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingFetch } from "@/lib/billingApi";
import {
  CHANNEL_LABEL,
  fillKitText,
  isImage,
  kitThumb,
  KIT_FILE_MAX,
  KIT_GALLERY_MAX,
  kitFiles,
  KIT_KINDS,
  type KitChannel,
  type KitInput,
  type KitItem,
  type KitKind,
} from "@/lib/partnerKit";

const KEY = ["central", "kit-parceiro"] as const;
type Draft = KitInput & { id?: string };
const empty = (kind: KitKind): Draft => ({
  kind,
  title: "",
  body: kind === "message" ? "\n{link}" : "",
  channel: kind === "message" ? "whatsapp" : null,
  file_url: null,
  gallery: [],
  sort_order: 0,
  published: false,
});
const SAMPLE = { link: "https://www.shopconect.com.br/criar-loja?ref=exemplo", parceiro: "Ana" };

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Central > Kit do parceiro: mensagens prontas, materiais e roteiro de venda. */
export function CentralPartnerKit() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => billingFetch<{ items: KitItem[] }>("/api/central/kit-parceiro"),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");

  const call = async (body: object, what: string) => {
    setBusy(what);
    try {
      const out = await billingFetch<{ id?: string; url?: string }>(
        "/api/central/kit-parceiro",
        body,
      );
      if (what !== "upload") await qc.invalidateQueries({ queryKey: KEY });
      return out;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
      return null;
    } finally {
      setBusy("");
    }
  };

  /** Envia um ou vários arquivos: o primeiro vira o arquivo principal, os demais entram na galeria. */
  const upload = async (files: File[]) => {
    if (!draft) return;
    let next: Draft = { ...draft, gallery: [...(draft.gallery ?? [])] };
    let sent = 0;
    for (const file of files) {
      if (file.size > KIT_FILE_MAX) {
        toast.error(`${file.name}: até 3 MB.`);
        continue;
      }
      if (next.file_url && next.gallery.length >= KIT_GALLERY_MAX) {
        toast.error(`Galeria: até ${KIT_GALLERY_MAX} artes por material.`);
        break;
      }
      const out = await call({ action: "upload", data: await toBase64(file) }, "upload");
      if (!out?.url) continue;
      sent++;
      if (!next.file_url) next = { ...next, file_url: out.url };
      else next = { ...next, gallery: [...next.gallery, out.url] };
      if (!next.title) next = { ...next, title: file.name.replace(/\.[^.]+$/, "") };
      setDraft(next);
    }
    if (sent) toast.success(sent === 1 ? "Arquivo enviado." : `${sent} arquivos enviados.`);
  };

  const uploadCover = async (file: File) => {
    if (!draft) return;
    if (!file.type.startsWith("image/") || file.size > KIT_FILE_MAX)
      return void toast.error("Capa: imagem JPG, PNG ou WebP de até 3 MB.");
    const out = await call({ action: "upload", data: await toBase64(file) }, "upload");
    if (out?.url) setDraft({ ...draft, cover_url: out.url });
  };

  /** Tira um arquivo do material; se for o principal, a próxima arte da galeria assume. */
  const removeFile = (url: string) => {
    if (!draft) return;
    const rest = kitFiles(draft).filter((u) => u !== url);
    setDraft({ ...draft, file_url: rest[0] ?? null, gallery: rest.slice(1) });
  };

  const save = async () => {
    if (!draft) return;
    const out = await call({ action: "save", ...draft }, "save");
    if (!out) return;
    toast.success(
      draft.published ? "Salvo e publicado para os parceiros." : "Salvo como rascunho.",
    );
    setDraft(null);
  };

  if (q.isPending) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (q.isError)
    return (
      <p
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
      >
        {q.error instanceof Error ? q.error.message : "Não foi possível carregar o kit."}
      </p>
    );
  const items = q.data.items;

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        O que você publicar aqui aparece na aba <strong>Kit de vendas</strong> da área do parceiro.
        Nas mensagens, <code className="rounded bg-secondary px-1">{"{link}"}</code> vira o link de
        indicação de cada parceiro e{" "}
        <code className="rounded bg-secondary px-1">{"{parceiro}"}</code>, o nome dele.
      </p>

      {draft && (
        <section className="space-y-4 rounded-xl border bg-card p-6">
          <h3 className="text-base font-bold">
            {draft.id ? "Editar" : "Novo"}: {KIT_KINDS.find((k) => k.kind === draft.kind)?.label}
          </h3>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="kit-titulo">Título</Label>
              <Input
                id="kit-titulo"
                value={draft.title}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </div>
            {draft.kind === "message" && (
              <div className="space-y-1.5">
                <Label htmlFor="kit-canal">Canal</Label>
                <select
                  id="kit-canal"
                  value={draft.channel ?? "whatsapp"}
                  onChange={(e) => setDraft({ ...draft, channel: e.target.value as KitChannel })}
                  className="h-9 rounded-md border bg-card px-2 text-sm"
                >
                  {Object.entries(CHANNEL_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="kit-ordem">Ordem</Label>
              <Input
                id="kit-ordem"
                inputMode="numeric"
                className="w-20"
                value={String(draft.sort_order)}
                onChange={(e) =>
                  setDraft({ ...draft, sort_order: Number(e.target.value.replace(/\D/g, "")) || 0 })
                }
              />
            </div>
          </div>

          {draft.kind === "material" && (
            <div className="space-y-2">
              <Label htmlFor="kit-arquivo">
                Arquivo (arte JPG, PNG, WebP ou PDF até 3 MB) ou link
              </Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="kit-arquivo"
                  placeholder="https://… (Canva, Google Drive) ou envie o arquivo"
                  className="min-w-64 flex-1"
                  value={draft.file_url ?? ""}
                  onChange={(e) => setDraft({ ...draft, file_url: e.target.value })}
                />
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium hover:bg-secondary">
                  {busy === "upload" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Upload className="size-4" />
                  )}
                  Enviar arquivos
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="sr-only"
                    disabled={busy !== ""}
                    onChange={(e) => {
                      const fs = Array.from(e.target.files ?? []);
                      if (fs.length) void upload(fs);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              <p className="text-xs text-muted-foreground">
                Selecione várias artes de uma vez para montar uma galeria de posts (até{" "}
                {KIT_GALLERY_MAX + 1}). O parceiro vê todas em grade e baixa cada uma.
              </p>
              {kitFiles(draft).length > 0 && (
                <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-6">
                  {kitFiles(draft).map((u, n) => (
                    <li
                      key={u}
                      className="relative overflow-hidden rounded-md border bg-secondary/40"
                    >
                      {isImage(u) ? (
                        <img
                          src={u}
                          alt={`Arte ${n + 1}`}
                          className="aspect-[4/5] w-full object-cover"
                        />
                      ) : (
                        <div className="flex aspect-[4/5] items-center justify-center">
                          <FileText className="size-6 text-muted-foreground" />
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={`Tirar arte ${n + 1}`}
                        title="Tirar do material"
                        onClick={() => removeFile(u)}
                        className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-700 shadow hover:text-red-700"
                      >
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {draft.kind === "material" && draft.file_url && !isImage(draft.file_url) && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Miniatura (para PDF ou link)</p>
              <div className="flex flex-wrap items-center gap-3">
                {draft.cover_url && (
                  <img
                    src={draft.cover_url}
                    alt="Miniatura atual"
                    className="aspect-video w-40 rounded-md border object-cover object-top"
                  />
                )}
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 text-sm font-medium hover:bg-secondary">
                  <Upload className="size-4" />{" "}
                  {draft.cover_url ? "Trocar miniatura" : "Enviar miniatura"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    disabled={busy !== ""}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void uploadCover(file);
                    }}
                  />
                </label>
                {draft.cover_url && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDraft({ ...draft, cover_url: null })}
                  >
                    Remover
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Ideal: 1120 x 630 px (deitada, 16:9).</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="kit-texto">
              {draft.kind === "message"
                ? "Mensagem"
                : draft.kind === "pitch"
                  ? "Texto do roteiro"
                  : "Descrição (opcional)"}
            </Label>
            <textarea
              id="kit-texto"
              rows={draft.kind === "material" ? 3 : 8}
              maxLength={4000}
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              className="w-full rounded-md border bg-card p-3 text-sm"
            />
            {draft.kind === "message" && (
              <div className="rounded-md bg-secondary/60 p-3 text-sm">
                <p className="mb-1 text-xs font-semibold text-muted-foreground">
                  Como o parceiro vê (exemplo):
                </p>
                <p className="whitespace-pre-line break-words">{fillKitText(draft.body, SAMPLE)}</p>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.published}
              onChange={(e) => setDraft({ ...draft, published: e.target.checked })}
            />
            Publicado (aparece para os parceiros)
          </label>
          <div className="flex gap-2">
            <Button disabled={busy !== ""} onClick={() => void save()}>
              Salvar
            </Button>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Cancelar
            </Button>
          </div>
        </section>
      )}

      {KIT_KINDS.map((k) => {
        const list = items.filter((i) => i.kind === k.kind);
        return (
          <section key={k.kind} className="space-y-3 rounded-xl border bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">{k.label}</h3>
                <p className="text-sm text-muted-foreground">{k.hint}</p>
              </div>
              <Button size="sm" className="gap-1.5" onClick={() => setDraft(empty(k.kind))}>
                <Plus className="size-4" /> Adicionar
              </Button>
            </div>
            {list.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nada aqui ainda.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {list.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                    {i.kind === "material" && kitThumb(i) ? (
                      <span className="relative">
                        <img src={kitThumb(i)!} alt="" className="size-10 rounded object-cover" />
                        {(i.gallery?.length ?? 0) > 0 && (
                          <span className="absolute -right-2 -top-2 rounded-full bg-slate-900 px-1.5 text-[10px] font-bold text-white">
                            {kitFiles(i).length}
                          </span>
                        )}
                      </span>
                    ) : i.kind === "material" ? (
                      <FileText className="size-5 text-muted-foreground" />
                    ) : null}
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{i.title}</span>
                      {i.channel && (
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          · {CHANNEL_LABEL[i.channel]}
                        </span>
                      )}
                      <span className="block truncate text-xs text-muted-foreground">{i.body}</span>
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-semibold ${i.published ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}
                    >
                      {i.published ? "Publicado" : "Rascunho"}
                    </span>
                    <button
                      type="button"
                      title={i.published ? "Despublicar" : "Publicar"}
                      aria-label={`${i.published ? "Despublicar" : "Publicar"} ${i.title}`}
                      disabled={busy !== ""}
                      onClick={() =>
                        void call({ action: "save", ...i, published: !i.published }, "toggle")
                      }
                      className="rounded p-1 text-slate-500 hover:bg-secondary hover:text-slate-900"
                    >
                      {i.published ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                    <button
                      type="button"
                      title="Editar"
                      aria-label={`Editar ${i.title}`}
                      onClick={() => setDraft({ ...i, gallery: i.gallery ?? [] })}
                      className="rounded p-1 text-slate-500 hover:bg-secondary hover:text-slate-900"
                    >
                      <Pencil className="size-4" />
                    </button>
                    <button
                      type="button"
                      title="Apagar"
                      aria-label={`Apagar ${i.title}`}
                      disabled={busy !== ""}
                      onClick={() =>
                        window.confirm(`Apagar "${i.title}"? Os parceiros deixam de ver.`) &&
                        void call({ action: "delete", id: i.id }, "delete")
                      }
                      className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
