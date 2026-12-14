import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingFetch } from "@/lib/billingApi";
import { PanelCampaignBanner } from "@/components/portal/PanelCampaignBanner";
import { PanelCampaignPopupPreview } from "@/components/portal/PanelCampaignPopup";
import {
  IMAGE_FORMAT,
  LIMITS,
  MAX_BANNERS,
  publishErrors,
  STORE_SITUATIONS,
  type Campaign,
} from "@/lib/campaigns";

type Plan = { id: string; name: string };
type ListResponse = { campaigns: Campaign[]; plans: Plan[] };
type Report = {
  totals: { impression: number; click: number; dismiss: number; stores: number };
  byPlan: { plan: string; impression: number; click: number; dismiss: number }[];
  byStore: { store: string; impression: number; click: number; dismiss: number }[];
};

const KEY = ["central", "campanhas"] as const;
const SITUATION_LABEL = { teste: "Em teste", ativa: "Ativa", suspensa: "Suspensa" } as const;
const STATUS_LABEL = { draft: "Rascunho", published: "No ar", paused: "Pausada" } as const;

const EMPTY: Campaign = {
  id: "",
  format: "banner",
  status: "draft",
  title: "",
  body: "",
  cta_label: "",
  link: "",
  image_url: null,
  image_alt: "",
  plan_ids: [],
  store_statuses: [],
  starts_at: null,
  ends_at: null,
  priority: 0,
  dismissible: true,
  max_impressions_per_store: null,
};

/** Situação que o lojista vê: no ar, agendada ou encerrada pela data. */
export function liveState(c: Campaign, now = new Date()): string {
  if (c.status !== "published") return STATUS_LABEL[c.status];
  if (c.ends_at && Date.parse(c.ends_at) <= now.getTime()) return "Encerrada";
  if (c.starts_at && Date.parse(c.starts_at) > now.getTime()) return "Agendada";
  return "No ar";
}

const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Central > Campanhas no painel: cadastro, prévia obrigatória, publicação e relatório. */
export function CentralCampaigns() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => billingFetch<ListResponse>("/api/central/campanhas"),
  });
  const [draft, setDraft] = useState<Campaign | null>(null);
  const [previewed, setPreviewed] = useState(false);
  const [busy, setBusy] = useState("");
  const [reportId, setReportId] = useState<string | null>(null);
  const report = useQuery({
    queryKey: [...KEY, "relatorio", reportId],
    enabled: Boolean(reportId),
    queryFn: () => billingFetch<Report>(`/api/central/campanhas?report=${reportId}`),
  });

  // Qualquer mudança no conteúdo exige ver a prévia de novo antes de publicar.
  useEffect(() => setPreviewed(false), [draft]);

  if (q.isPending) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (q.isError)
    return (
      <section role="alert" className="space-y-3 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-bold">Não deu para abrir as campanhas</h2>
        <p className="text-sm text-muted-foreground">{q.error.message}</p>
        <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
          {q.isFetching ? "Tentando…" : "Tentar de novo"}
        </Button>
      </section>
    );
  const { campaigns, plans } = q.data;
  const set = (patch: Partial<Campaign>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const errors = draft
    ? publishErrors(
        draft,
        plans.map((p) => p.id),
      )
    : [];

  const call = async (body: object, label: string) => {
    setBusy(label);
    try {
      const out = await billingFetch<{ id?: string }>("/api/central/campanhas", body);
      await qc.invalidateQueries({ queryKey: KEY });
      return out;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir.");
      return null;
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    if (!draft) return null;
    const out = await call({ action: "save", ...draft, id: draft.id || undefined }, "save");
    if (out?.id) {
      setDraft((d) => (d ? { ...d, id: out.id! } : d));
      toast.success("Campanha salva.");
    }
    return out?.id ?? null;
  };

  const publish = async () => {
    const id = await save();
    if (!id) return;
    const out = await call({ action: "publish", id }, "publish");
    if (out) {
      toast.success("Campanha publicada.");
      setDraft(null);
    }
  };

  const upload = async (file: File) => {
    setBusy("upload");
    try {
      const { url } = await billingFetch<{ url: string }>("/api/central/campanhas", {
        action: "upload",
        format: draft?.format ?? "banner",
        type: file.type,
        data: await toBase64(file),
      });
      set({ image_url: url });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar a imagem.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Campanhas no painel</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Um banner por vez no painel do lojista, abaixo do card do plano. Só para os planos e
              situações escolhidos; some sozinho no fim do período.
            </p>
          </div>
          <Button onClick={() => setDraft({ ...EMPTY })}>Nova campanha</Button>
        </div>
        {campaigns.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma campanha cadastrada.</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">
              Banners no ar se revezam no painel do lojista, até {MAX_BANNERS} por loja, trocando a
              cada 8 segundos. A ordem segue a prioridade: maior primeiro. O popup aparece à parte,
              1 vez por dia.
            </p>
            <ul className="divide-y rounded-lg border">
              {campaigns.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {c.title || "Sem título"}
                  </span>
                  <span className="rounded bg-secondary px-2 py-0.5 text-xs font-semibold">
                    {c.format === "popup" ? "Popup" : "Banner"}
                  </span>
                  <span className="text-muted-foreground">
                    {plans
                      .filter((p) => c.plan_ids.includes(p.id))
                      .map((p) => p.name)
                      .join(", ") || "—"}
                  </span>
                  <span className="rounded border px-2 py-0.5 text-xs">{liveState(c)}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDraft({ ...c, format: c.format === "popup" ? "popup" : "banner" })
                    }
                  >
                    Editar
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setReportId(c.id)}>
                    Relatório
                  </Button>
                  {c.status === "published" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== ""}
                      onClick={() => void call({ action: "pause", id: c.id }, "pause")}
                    >
                      Pausar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {draft && (
        <section className="space-y-5 rounded-xl border bg-card p-6">
          <h3 className="text-base font-bold">{draft.id ? "Editar campanha" : "Nova campanha"}</h3>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">Formato</legend>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["banner", "Banner", "Faixa na Visão geral · arte 1200×300"],
                  ["popup", "Popup", "Janela 1 vez por dia na Visão geral · arte 1080×1350"],
                ] as const
              ).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer flex-col rounded-lg border px-4 py-2 text-sm ${
                    draft.format === value
                      ? "border-[#1fcf96] bg-[#1fcf96]/10 ring-1 ring-[#1fcf96]"
                      : "hover:bg-secondary"
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    <input
                      type="radio"
                      name="campanha-formato"
                      checked={draft.format === value}
                      onChange={() =>
                        // Cada formato tem sua proporção: a arte antiga não serve mais.
                        draft.format !== value && set({ format: value, image_url: null })
                      }
                    />
                    {label}
                  </span>
                  <span className="text-xs text-muted-foreground">{hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={`Título (até ${LIMITS.title})`}
              value={draft.title}
              max={LIMITS.title}
              onChange={(v) => set({ title: v })}
            />
            <Field
              label="Link de destino (/admin/... ou https://shopconect.com.br)"
              value={draft.link}
              max={LIMITS.link}
              onChange={(v) => set({ link: v })}
            />
            <div className="sm:col-span-2">
              <Field
                label={`Texto (até ${LIMITS.body})`}
                value={draft.body}
                max={LIMITS.body}
                onChange={(v) => set({ body: v })}
              />
            </div>
            <Field
              label={`Texto do botão (até ${LIMITS.cta})`}
              value={draft.cta_label}
              max={LIMITS.cta}
              onChange={(v) => set({ cta_label: v })}
            />
            <Field
              label={`Texto alternativo da imagem (até ${LIMITS.alt})`}
              value={draft.image_alt}
              max={LIMITS.alt}
              onChange={(v) => set({ image_alt: v })}
            />
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="campanha-imagem">
                Imagem (JPG, PNG ou WebP, até 500 KB, proporção{" "}
                {IMAGE_FORMAT[draft.format === "popup" ? "popup" : "banner"].label}, ex.:{" "}
                {IMAGE_FORMAT[draft.format === "popup" ? "popup" : "banner"].example})
              </Label>
              <Input
                id="campanha-imagem"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy === "upload"}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void upload(f);
                }}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <fieldset className="space-y-1 text-sm">
              <legend className="mb-1 font-medium">Planos</legend>
              {plans.map((p) => (
                <Check
                  key={p.id}
                  label={p.name}
                  checked={draft.plan_ids.includes(p.id)}
                  onChange={(on) =>
                    set({
                      plan_ids: on
                        ? [...draft.plan_ids, p.id]
                        : draft.plan_ids.filter((x) => x !== p.id),
                    })
                  }
                />
              ))}
            </fieldset>
            <fieldset className="space-y-1 text-sm">
              <legend className="mb-1 font-medium">Situação da loja</legend>
              {STORE_SITUATIONS.map((s) => (
                <Check
                  key={s}
                  label={SITUATION_LABEL[s]}
                  checked={draft.store_statuses.includes(s)}
                  onChange={(on) =>
                    set({
                      store_statuses: on
                        ? [...draft.store_statuses, s]
                        : draft.store_statuses.filter((x) => x !== s),
                    })
                  }
                />
              ))}
            </fieldset>
            <div className="space-y-2 text-sm">
              <Label htmlFor="campanha-inicio">Início</Label>
              <Input
                id="campanha-inicio"
                type="datetime-local"
                value={toLocal(draft.starts_at)}
                onChange={(e) => set({ starts_at: fromLocal(e.target.value) })}
              />
              <Label htmlFor="campanha-fim">Fim</Label>
              <Input
                id="campanha-fim"
                type="datetime-local"
                value={toLocal(draft.ends_at)}
                onChange={(e) => set({ ends_at: fromLocal(e.target.value) })}
              />
            </div>
            <div className="space-y-2 text-sm">
              <Label htmlFor="campanha-prioridade">
                Prioridade (0 a 1000): maior aparece primeiro no carrossel
              </Label>
              <Input
                id="campanha-prioridade"
                type="number"
                min={0}
                max={1000}
                value={draft.priority}
                onChange={(e) => set({ priority: Math.trunc(Number(e.target.value) || 0) })}
              />
              <Label htmlFor="campanha-max">
                Máximo de exibições por loja (vazio = sem limite)
              </Label>
              <Input
                id="campanha-max"
                type="number"
                min={1}
                value={draft.max_impressions_per_store ?? ""}
                onChange={(e) =>
                  set({
                    max_impressions_per_store: e.target.value
                      ? Math.trunc(Number(e.target.value))
                      : null,
                  })
                }
              />
              <Check
                label={
                  draft.format === "popup"
                    ? 'Mostrar "Não mostrar mais" no popup'
                    : "Lojista pode fechar"
                }
                checked={draft.dismissible}
                onChange={(on) => set({ dismissible: on })}
              />
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-bold">Prévia como o lojista vê</h4>
            {draft.format === "popup" ? (
              <>
                <p className="text-xs text-muted-foreground">
                  Popup (abre sobre a Visão geral, no máximo 1 vez por dia)
                </p>
                <PanelCampaignPopupPreview campaign={draft} />
                <p className="text-xs text-muted-foreground">Celular (390px)</p>
                <div className="w-[390px] max-w-full">
                  <PanelCampaignPopupPreview campaign={draft} />
                </div>
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">Computador</p>
                <div className="rounded-xl bg-secondary/50 p-4">
                  <PanelCampaignBanner campaign={{ ...draft, image_url: draft.image_url }} />
                </div>
                <p className="text-xs text-muted-foreground">Celular (390px)</p>
                <div className="w-[390px] max-w-full rounded-xl bg-secondary/50 p-3">
                  <PanelCampaignBanner campaign={draft} compact />
                </div>
              </>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={previewed}
                onChange={(e) => setPreviewed(e.target.checked)}
              />
              Conferi a prévia no computador e em 390px
            </label>
          </div>

          {errors.length > 0 && (
            <ul
              role="alert"
              className="list-disc space-y-0.5 rounded-lg border border-rose-200 bg-rose-50 py-2 pl-7 pr-3 text-sm text-rose-800"
            >
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy !== ""} onClick={() => void save()}>
              Salvar rascunho
            </Button>
            <Button
              disabled={busy !== "" || errors.length > 0 || !previewed}
              onClick={() => void publish()}
            >
              Publicar
            </Button>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Fechar
            </Button>
          </div>
        </section>
      )}

      {reportId && (
        <section className="space-y-4 rounded-xl border bg-card p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold">
              Relatório: {campaigns.find((c) => c.id === reportId)?.title || "campanha"}
            </h3>
            <Button variant="ghost" size="sm" onClick={() => setReportId(null)}>
              Fechar
            </Button>
          </div>
          {report.isPending ? (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          ) : report.isError ? (
            <p className="text-sm text-destructive">{report.error.message}</p>
          ) : (
            <ReportView r={report.data} />
          )}
        </section>
      )}
    </div>
  );
}

function ReportView({ r }: { r: Report }) {
  const rate = (click: number, imp: number) => (imp ? `${((click / imp) * 100).toFixed(1)}%` : "—");
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ["Impressões", r.totals.impression],
          ["Cliques", r.totals.click],
          ["Taxa de clique", rate(r.totals.click, r.totals.impression)],
          ["Fechamentos", r.totals.dismiss],
          ["Lojas alcançadas", r.totals.stores],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-secondary/60 p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-lg font-bold">{value}</p>
          </div>
        ))}
      </div>
      {(
        [
          ["Por plano", r.byPlan.map((x) => ({ name: x.plan, ...x }))],
          ["Por loja", r.byStore.map((x) => ({ name: x.store, ...x }))],
        ] as const
      ).map(([title, rows]) => (
        <div key={title}>
          <h4 className="mb-1 font-bold">{title}</h4>
          {rows.length === 0 ? (
            <p className="text-muted-foreground">Sem eventos ainda.</p>
          ) : (
            <table className="w-full text-left">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1">Nome</th>
                  <th>Impressões</th>
                  <th>Cliques</th>
                  <th>Taxa</th>
                  <th>Fechamentos</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.name} className="border-t">
                    <td className="py-1">{x.name}</td>
                    <td>{x.impression}</td>
                    <td>{x.click}</td>
                    <td>{rate(x.click, x.impression)}</td>
                    <td>{x.dismiss}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
    </div>
  );
}

function Field({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  onChange: (v: string) => void;
}) {
  const id = `campo-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
