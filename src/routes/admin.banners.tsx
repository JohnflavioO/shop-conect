import { createFileRoute } from "@tanstack/react-router";
import { SectionError } from "@/components/portal/SectionError";
import { adminStoreId } from "@/lib/currentStore";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Save, Trash2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { ensureAdminSession, friendlyAdminError } from "@/lib/adminSession";
import { Button } from "@/components/ui/button";
import { AdminGate } from "@/components/portal/AdminGate";
import { BANNER_SIZES, checkBannerImage } from "@/lib/bannerSizes";
import { BannerImageField, type BannerImageKind } from "@/components/portal/BannerImageField";
import { BannerDestinationField } from "@/components/portal/BannerDestinationField";
import { pageTitle } from "@/services/storeIdentity";
import { targetProblem, urlToTarget } from "@/lib/bannerLink";

/** Leva a tela até o campo com problema e coloca o cursor nele. */
function focusField(id: string) {
  const el = document.getElementById(id);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
  el?.focus({ preventScroll: true });
}

export const Route = createFileRoute("/admin/banners")({
  errorComponent: SectionError,
  head: ({ matches }) => ({ meta: [{ title: pageTitle("Banners da home", matches) }] }),
  component: () => (
    <AdminGate>
      <HomepageBannersPage />
    </AdminGate>
  ),
});

type Slide = {
  id: string;
  eyebrow: string;
  title: string;
  description: string | null;
  image_url: string;
  mobile_image_url: string | null;
  button_label: string;
  button_url: string;
  open_in_new_tab: boolean;
  sort_order: number;
  is_active: boolean;
  is_mini_banner: boolean;
  /** Título e botão por cima da arte (migração 20261213120000). */
  show_text?: boolean;
  /** Ausente enquanto a migração 20261202100000 não for aplicada. */
};
type SlideDraft = Omit<Slide, "id">;
const emptySlide = (): SlideDraft => ({
  eyebrow: "",
  title: "",
  description: "",
  image_url: "",
  mobile_image_url: "",
  button_label: "Ver produtos",
  button_url: "/catalogo",
  open_in_new_tab: false,
  sort_order: 0,
  is_active: false,
  is_mini_banner: false,
  show_text: false,
});

const urlField = (kind: BannerImageKind) => (kind === "desktop" ? "image_url" : "mobile_image_url");

function HomepageBannersPage() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<SlideDraft>(emptySlide());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState<"desktop" | "mobile" | null>(null);
  const [missingTitle, setMissingTitle] = useState(false);
  const [imageInfo, setImageInfo] = useState<{ desktop?: string; mobile?: string }>({});
  const slides = useQuery({
    queryKey: ["admin", "homepage-hero-slides"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("homepage_hero_slides")
        .select("*")
        .eq("store_id", await adminStoreId())
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as Slide[];
    },
    retry: false,
  });
  const setImageUrl = useCallback((kind: BannerImageKind, url: string) => {
    setDraft((current) => ({ ...current, [urlField(kind)]: url }));
  }, []);
  // Só atualiza quando o texto muda, para a prévia não provocar renders em cadeia.
  const setDimensions = useCallback((kind: BannerImageKind, label: string) => {
    setImageInfo((current) => (current[kind] === label ? current : { ...current, [kind]: label }));
  }, []);
  const uploadImage = async (kind: BannerImageKind, file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 8 MB.");
      return;
    }
    setUploading(kind);
    try {
      try {
        const bitmap = await createImageBitmap(file);
        if (!bitmap.width || !bitmap.height) throw new Error("sem dimensões");
        const { width, height } = bitmap;
        bitmap.close();
        // O banner ocupa a tela toda nessas proporções: fora delas, a imagem não é enviada.
        const problem = checkBannerImage(kind, width, height);
        if (problem) {
          toast.error(problem);
          return;
        }
        setDimensions(kind, `${width} × ${height}px`);
      } catch {
        toast.error("Não foi possível ler as dimensões da imagem. Tente outro arquivo.");
        return;
      }
      const extension =
        file.name
          .split(".")
          .pop()
          ?.toLowerCase()
          .replace(/[^a-z0-9]/g, "") || "jpg";
      const unique =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const path = `${kind}/${unique}.${extension}`;
      await ensureAdminSession(getSupabase());
      const { data, error } = await getSupabase()
        .storage.from("homepage-banners")
        .upload(path, file, {
          cacheControl: "31536000",
          upsert: false,
          contentType: file.type,
        });
      if (error) throw error;
      const { data: publicData } = getSupabase()
        .storage.from("homepage-banners")
        .getPublicUrl(data.path);
      setImageUrl(kind, publicData.publicUrl);
      toast.success(kind === "desktop" ? "Imagem desktop enviada." : "Imagem mobile enviada.");
    } catch (error) {
      const message = friendlyAdminError(error, "Não foi possível enviar a imagem.");
      toast.error(
        message.includes("Bucket not found")
          ? "O armazenamento de banners ainda não foi configurado. Aplique a migration atualizada do projeto."
          : message,
      );
    } finally {
      setUploading(null);
    }
  };
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["admin", "homepage-hero-slides"] });
    await qc.invalidateQueries({ queryKey: ["homepage-hero-slides"] });
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!draft.title.trim()) {
        setMissingTitle(true);
        focusField("banner-title");
        throw new Error("Preencha o título do banner (campo no topo do formulário).");
      }
      if (!draft.image_url.trim())
        throw new Error("Envie a imagem do computador (1920 × 480 px) antes de salvar.");
      if (!draft.image_url.startsWith("https://")) throw new Error("A imagem precisa usar HTTPS.");
      if (draft.mobile_image_url && !draft.mobile_image_url.startsWith("https://"))
        throw new Error("A imagem mobile precisa usar HTTPS.");
      const destinationProblem = targetProblem(urlToTarget(draft.button_url));
      if (destinationProblem) throw new Error(destinationProblem);
      const payload = {
        ...draft,
        title: draft.title.trim(),
        description: draft.description?.trim() || null,
        mobile_image_url: draft.mobile_image_url?.trim() || null,
        updated_at: new Date().toISOString(),
      };
      await ensureAdminSession(getSupabase());
      const request = editingId
        ? getSupabase().from("homepage_hero_slides").update(payload).eq("id", editingId)
        : getSupabase().from("homepage_hero_slides").insert(payload);
      let { error } = await request;
      // Sem a migração 20261213120000 a coluna show_text não existe.
      if (error && /show_text/.test(error.message)) {
        if (draft.show_text)
          throw new Error(
            "Para mostrar o texto sobre a arte, rode antes o SQL 20261213120000_texto_sobre_banner no Supabase.",
          );
        const { show_text: _ignored, ...withoutText } = payload;
        ({ error } = editingId
          ? await getSupabase().from("homepage_hero_slides").update(withoutText).eq("id", editingId)
          : await getSupabase().from("homepage_hero_slides").insert(withoutText));
      }
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Banner salvo.");
      setDraft(emptySlide());
      setEditingId(null);
      await refresh();
    },
    onError: (e: Error) => toast.error(friendlyAdminError(e)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await ensureAdminSession(getSupabase());
      const { error } = await getSupabase().from("homepage_hero_slides").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("Banner removido.");
      await refresh();
    },
    onError: (e: Error) => toast.error(friendlyAdminError(e)),
  });
  const edit = (slide: Slide) => {
    setEditingId(slide.id);
    setDraft({ ...slide });
  };
  const toggle = async (slide: Slide) => {
    try {
      await ensureAdminSession(getSupabase());
    } catch (error) {
      toast.error(friendlyAdminError(error));
      return;
    }
    const { error } = await getSupabase()
      .from("homepage_hero_slides")
      .update({ is_active: !slide.is_active, updated_at: new Date().toISOString() })
      .eq("id", slide.id);
    if (error) toast.error(friendlyAdminError(error));
    else {
      toast.success(slide.is_active ? "Banner desativado." : "Banner publicado.");
      await refresh();
    }
  };
  const move = async (slide: Slide, delta: number) => {
    const ordered = [...(slides.data ?? [])].sort((a, b) => a.sort_order - b.sort_order);
    const i = ordered.findIndex((s) => s.id === slide.id),
      j = i + delta;
    if (j < 0 || j >= ordered.length) return;
    const other = ordered[j]!;
    try {
      await ensureAdminSession(getSupabase());
    } catch (error) {
      toast.error(friendlyAdminError(error));
      return;
    }
    const { error } = await getSupabase()
      .from("homepage_hero_slides")
      .update({ sort_order: other.sort_order, updated_at: new Date().toISOString() })
      .eq("id", slide.id);
    if (error) {
      toast.error(friendlyAdminError(error));
      return;
    }
    const { error: secondError } = await getSupabase()
      .from("homepage_hero_slides")
      .update({ sort_order: slide.sort_order, updated_at: new Date().toISOString() })
      .eq("id", other.id);
    if (secondError) {
      toast.error(friendlyAdminError(secondError));
      return;
    }
    await refresh();
  };
  const field =
    "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          Vitrine da loja
        </p>
        <h2 className="mt-1 text-2xl font-bold">Banners da página inicial</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Gerencie a vitrine principal da loja. O banner desktop ocupa toda a largura da área
          comercial; cadastre também uma arte mobile para controlar o enquadramento em celulares.
          Use imagens de produtos, marcas e campanhas autorizadas. As imagens devem usar HTTPS.
        </p>
      </header>
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <ImagePlus className="size-5 text-brand" />
          <h3 className="font-semibold">{editingId ? "Editar banner" : "Adicionar banner"}</h3>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Título *
            <input
              id="banner-title"
              className={`${field} ${missingTitle ? "border-destructive ring-2 ring-destructive/30" : ""}`}
              value={draft.title}
              aria-invalid={missingTitle || undefined}
              onChange={(e) => {
                setMissingTitle(false);
                setDraft({ ...draft, title: e.target.value });
              }}
              placeholder="Ex.: Óculos & acessórios contemporâneos"
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Nome da campanha. Mesmo que a arte já tenha texto, ele descreve o banner para leitores
              de tela e buscadores. Só aparece na loja se marcar "Mostrar título e botão" abaixo.
            </span>
          </label>
          <label className="text-sm font-medium">
            Texto de apoio
            <input
              className={field}
              value={draft.description ?? ""}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="Frase curta da campanha"
            />
          </label>
          <label className="text-sm font-medium">
            Etiqueta superior
            <input
              className={field}
              value={draft.eyebrow}
              onChange={(e) => setDraft({ ...draft, eyebrow: e.target.value })}
              placeholder="Lançamento, marca ou categoria"
            />
          </label>
          <div className="sm:col-span-2 grid gap-4 lg:grid-cols-2">
            <BannerImageField
              kind="desktop"
              label="Imagem desktop *"
              url={draft.image_url}
              info={imageInfo.desktop}
              disabled={uploading !== null}
              fieldClassName={field}
              onFile={(kind, file) => void uploadImage(kind, file)}
              onUrlChange={setImageUrl}
              onDimensions={setDimensions}
              hint={`Tamanho: ${BANNER_SIZES.desktop.width} × ${BANNER_SIZES.desktop.height} px (proporção ${BANNER_SIZES.desktop.ratioLabel}). Ocupa a tela toda, de ponta a ponta. Deixe textos e rostos no centro. JPG, PNG, WebP ou AVIF; até 8 MB.`}
            />
            <BannerImageField
              kind="mobile"
              label="Imagem mobile (opcional)"
              url={draft.mobile_image_url ?? ""}
              info={imageInfo.mobile}
              disabled={uploading !== null}
              fieldClassName={field}
              onFile={(kind, file) => void uploadImage(kind, file)}
              onUrlChange={setImageUrl}
              onDimensions={setDimensions}
              hint={`Tamanho: ${BANNER_SIZES.mobile.width} × ${BANNER_SIZES.mobile.height} px (proporção ${BANNER_SIZES.mobile.ratioLabel}). Arte vertical para celulares; sem ela, o celular mostra a arte do computador inteira. Até 8 MB.`}
            />
          </div>
          <label className="text-sm font-medium">
            Texto do botão
            <input
              className={field}
              value={draft.button_label}
              onChange={(e) => setDraft({ ...draft, button_label: e.target.value })}
              placeholder="Ver produtos"
            />
          </label>
          <BannerDestinationField
            url={draft.button_url}
            onChange={(button_url) => setDraft({ ...draft, button_url })}
            fieldClassName={field}
          />
          <label className="text-sm font-medium">
            Comportamento do link
            <select
              className={field}
              value={draft.open_in_new_tab ? "new" : "same"}
              onChange={(e) => setDraft({ ...draft, open_in_new_tab: e.target.value === "new" })}
            >
              <option value="same">Abrir na mesma aba</option>
              <option value="new">Abrir em nova aba</option>
            </select>
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              Aplica-se ao clique na imagem do banner e no botão.
            </span>
          </label>
          <label className="text-sm font-medium">
            Ordem de exibição
            <input
              type="number"
              min={0}
              className={field}
              value={draft.sort_order}
              onChange={(e) => setDraft({ ...draft, sort_order: Number(e.target.value) || 0 })}
            />
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={draft.is_active}
              onChange={(e) => setDraft({ ...draft, is_active: e.target.checked })}
            />{" "}
            Publicar na home
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={draft.is_mini_banner}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  is_mini_banner: e.target.checked,
                  sort_order: e.target.checked ? 999 : draft.sort_order,
                })
              }
            />{" "}
            Usar como mini banner na seção de categorias
          </label>
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={!!draft.show_text}
                onChange={(e) => setDraft({ ...draft, show_text: e.target.checked })}
              />{" "}
              Mostrar título e botão por cima da arte
            </label>
            <p className="mt-1 text-xs text-muted-foreground">
              Deixe desmarcado quando a arte já tem o texto: aparece só a imagem, e o clique nela
              leva ao destino escolhido. Marcado, o título, o texto de apoio e o botão ficam no
              canto inferior esquerdo, com uma sombra suave para leitura.
            </p>
          </div>
          {draft.is_mini_banner && (
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Este banner será exibido ao lado do banner principal. Não será exibido no carrossel
              principal. Mantenha apenas um banner marcado com esta opção.
            </p>
          )}
        </div>
        <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-950">
          <strong>Medidas do banner principal:</strong> computador {BANNER_SIZES.desktop.width} ×{" "}
          {BANNER_SIZES.desktop.height} px ({BANNER_SIZES.desktop.ratioLabel}), de ponta a ponta da
          tela; celular {BANNER_SIZES.mobile.width} × {BANNER_SIZES.mobile.height} px (
          {BANNER_SIZES.mobile.ratioLabel}). Imagens em outra proporção não são aceitas, para o
          banner não aparecer cortado nem com faixas.
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending || uploading !== null}>
            {save.isPending || uploading !== null ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <Save className="mr-2 size-4" />
            )}
            {editingId ? "Salvar alterações" : "Cadastrar banner"}
          </Button>
          {editingId && (
            <Button
              variant="outline"
              onClick={() => {
                setDraft(emptySlide());
                setEditingId(null);
              }}
            >
              Cancelar edição
            </Button>
          )}
        </div>
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Slides cadastrados</h3>
          <span className="text-xs text-muted-foreground">
            {slides.data?.length ?? 0} banner(s)
          </span>
        </div>
        {slides.isPending ? (
          <p className="text-sm text-muted-foreground">Carregando banners…</p>
        ) : slides.isError ? (
          <p className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
            Não foi possível carregar. Verifique se a migration foi aplicada e se sua conta tem
            permissão administrativa.
          </p>
        ) : slides.data?.length ? (
          slides.data.map((slide, index) => (
            <article
              key={slide.id}
              className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:flex-row sm:items-center"
            >
              <div className="h-24 w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:w-40">
                <img src={slide.image_url} alt="" className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="font-semibold">{slide.title}</h4>
                  <span
                    className={
                      slide.is_active
                        ? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800"
                        : "rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                    }
                  >
                    {slide.is_active ? "Publicado" : "Rascunho"}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {slide.eyebrow} · {slide.button_label} · Ordem {slide.sort_order}
                  {slide.is_mini_banner ? " · Mini banner" : ""}
                </p>
                <p className="mt-1 truncate text-xs text-muted-foreground">{slide.image_url}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Mover para cima"
                  disabled={index === 0}
                  onClick={() => void move(slide, -1)}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Mover para baixo"
                  disabled={index === slides.data!.length - 1}
                  onClick={() => void move(slide, 1)}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <Button variant="outline" onClick={() => void toggle(slide)}>
                  {slide.is_active ? "Desativar" : "Publicar"}
                </Button>
                <Button variant="outline" onClick={() => edit(slide)}>
                  Editar
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Excluir banner"
                  onClick={() => {
                    if (confirm("Excluir este banner permanentemente?")) remove.mutate(slide.id);
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </article>
          ))
        ) : (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            Nenhum banner cadastrado. Cadastre o primeiro slide para ativar o carrossel da home.
          </p>
        )}
      </section>
    </div>
  );
}
