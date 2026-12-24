import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Download, ExternalLink, FileText, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import {
  CHANNEL_LABEL,
  fillKitText,
  isImage,
  kitThumb,
  isPdf,
  kitFiles,
  whatsappShare,
  type KitItem,
} from "@/lib/partnerKit";

const copy = (text: string, what = "Texto copiado.") =>
  void navigator.clipboard.writeText(text).then(
    () => toast.success(what),
    () => toast.error("Não foi possível copiar."),
  );

/** Aba Kit de vendas: mensagens com o link do parceiro, materiais para baixar e roteiro. */
export function PartnerKit({ link, name }: { link: string; name: string }) {
  const q = useQuery({
    queryKey: ["parceiro", "kit"],
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("partner_kit_items")
        .select("*")
        .eq("published", true)
        .order("sort_order")
        .order("created_at");
      if (error) throw new Error("Não foi possível carregar o kit.");
      return (data ?? []) as KitItem[];
    },
  });
  if (q.isPending) return <p className="text-sm text-slate-600">Carregando o kit…</p>;
  if (q.isError)
    return (
      <p role="alert" className="text-sm text-red-700">
        {q.error.message}
      </p>
    );
  const fill = (t: string) => fillKitText(t, { link, parceiro: name.split(" ")[0] ?? name });
  const messages = q.data.filter((i) => i.kind === "message");
  // Avulsos primeiro, lado a lado; as galerias ocupam a linha inteira.
  const materials = q.data
    .filter((i) => i.kind === "material")
    .sort((a, b) => Number(kitFiles(a).length > 1) - Number(kitFiles(b).length > 1));
  const pitch = q.data.filter((i) => i.kind === "pitch");
  if (!q.data.length)
    return (
      <p className="rounded-xl border bg-white p-6 text-sm text-slate-600">
        O kit de vendas ainda está sendo preparado pela Shopconect. Enquanto isso, use o seu link de
        indicação.
      </p>
    );

  return (
    <div className="space-y-6">
      {messages.length > 0 && (
        <section className="rounded-xl border bg-white">
          <div className="border-b px-5 py-3">
            <h2 className="text-sm font-bold">Mensagens prontas</h2>
            <p className="text-xs text-slate-500">
              Já vão com o seu link. Copie ou abra direto no WhatsApp.
            </p>
          </div>
          <ul className="divide-y">
            {messages.map((m) => {
              const text = fill(m.body);
              return (
                <li key={m.id} className="space-y-2 px-5 py-4">
                  <p className="text-sm font-semibold">
                    {m.title}
                    {m.channel && (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        {CHANNEL_LABEL[m.channel]}
                      </span>
                    )}
                  </p>
                  <p className="whitespace-pre-line break-words rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                    {text}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => copy(text)}
                    >
                      <Copy className="size-3.5" /> Copiar
                    </Button>
                    {m.channel !== "email" && (
                      <a
                        href={whatsappShare(text)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#1fcf96] px-3 text-sm font-semibold text-[#0b1220] hover:bg-[#19b884]"
                      >
                        <MessageCircle className="size-3.5" /> Enviar no WhatsApp
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {materials.length > 0 && (
        <section className="rounded-xl border bg-white">
          <div className="border-b px-5 py-3">
            <h2 className="text-sm font-bold">Materiais para divulgar</h2>
            <p className="text-xs text-slate-500">
              Baixe e poste com o seu link na legenda ou na bio.
            </p>
          </div>
          <ul className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {materials.map((m) => {
              const files = kitFiles(m);
              if (files.length > 1)
                return (
                  <li key={m.id} className="rounded-lg border sm:col-span-2 lg:col-span-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-3 py-2">
                      <p className="text-sm font-semibold">
                        {m.title}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                          {files.length} artes
                        </span>
                      </p>
                      {m.body && <p className="text-xs text-slate-600">{fill(m.body)}</p>}
                    </div>
                    <ul className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-3 lg:grid-cols-4">
                      {files.map((u, n) => {
                        const own = u.includes("/storage/v1/object/public/partner-kit/");
                        return (
                          <li key={u} className="flex flex-col overflow-hidden rounded-md border">
                            {isImage(u) ? (
                              <a href={u} target="_blank" rel="noreferrer">
                                <img
                                  src={u}
                                  alt={`${m.title}, arte ${n + 1}`}
                                  className="aspect-[4/5] w-full bg-slate-50 object-cover"
                                  loading="lazy"
                                />
                              </a>
                            ) : (
                              <div className="flex aspect-[4/5] items-center justify-center bg-slate-50">
                                <FileText className="size-8 text-slate-400" />
                              </div>
                            )}
                            <a
                              href={own ? `${u}?download=` : u}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex h-8 items-center justify-center gap-1.5 border-t text-xs font-semibold hover:bg-slate-50"
                            >
                              <Download className="size-3.5" /> Baixar arte {n + 1}
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              const url = m.file_url ?? "";
              const thumb = kitThumb(m);
              const own = url.includes("/storage/v1/object/public/partner-kit/");
              return (
                <li key={m.id} className="flex flex-col overflow-hidden rounded-lg border">
                  {thumb ? (
                    <a href={url} target="_blank" rel="noreferrer">
                      <img
                        src={thumb}
                        alt={`Miniatura: ${m.title}`}
                        className={`aspect-video w-full border-b bg-slate-50 ${m.cover_url ? "object-cover object-top" : "object-contain"}`}
                        loading="lazy"
                      />
                    </a>
                  ) : (
                    <div className="flex aspect-video items-center justify-center bg-slate-50">
                      <FileText className="size-10 text-slate-400" />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <p className="text-sm font-semibold">{m.title}</p>
                    {m.body && <p className="text-xs text-slate-600">{fill(m.body)}</p>}
                    <a
                      href={own ? `${url}?download=` : url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-auto inline-flex h-8 items-center justify-center gap-1.5 rounded-md border text-sm font-semibold hover:bg-slate-50"
                    >
                      {own ? (
                        <Download className="size-3.5" />
                      ) : (
                        <ExternalLink className="size-3.5" />
                      )}
                      {own ? (isPdf(url) ? "Baixar PDF" : "Baixar arte") : "Abrir material"}
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {pitch.length > 0 && (
        <section className="rounded-xl border bg-white">
          <h2 className="border-b px-5 py-3 text-sm font-bold">Roteiro de venda</h2>
          <div className="divide-y">
            {pitch.map((p) => (
              <details key={p.id} className="group px-5 py-3" open={pitch.length <= 2}>
                <summary className="cursor-pointer text-sm font-semibold">{p.title}</summary>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                  {fill(p.body)}
                </p>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
