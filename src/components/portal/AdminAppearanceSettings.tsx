import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { adminStoreId } from "@/lib/currentStore";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  LoaderCircle,
  Palette,
  RotateCcw,
  Save,
  ShoppingBag,
} from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { ensureAdminSession, friendlyAdminError } from "@/lib/adminSession";
import {
  DEFAULT_THEME,
  THEME_FIELDS,
  THEME_PRESETS,
  parseTheme,
  sameTheme,
  themeProblems,
  themeVariables,
  type StoreTheme,
} from "@/lib/storeTheme";
import { fallbackTheme, STORE_THEME_KEY } from "@/services/storeTheme";
import { Button } from "@/components/ui/button";
import { TemplatePicker } from "@/components/portal/TemplatePicker";
import { ComparisonFeatureCard } from "@/components/portal/ComparisonFeatureCard";
import { HomeShelfOrderCard } from "@/components/portal/HomeShelfOrderCard";

const MIGRATION = "20261210120000_tema_da_loja.sql";
const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /storefront_theme/.test(error.message ?? ""));

/** Aparência: o lojista escolhe as cores predominantes da vitrine. */
export function AdminAppearanceSettings() {
  const qc = useQueryClient();
  const [theme, setTheme] = useState<StoreTheme>(DEFAULT_THEME);
  const [saving, setSaving] = useState(false);
  const current = useQuery({
    queryKey: ["admin", "store-theme"],
    queryFn: async () => {
      const storeId = await adminStoreId();
      const { data, error } = await getSupabase()
        .from("storefront_theme")
        .select("colors,updated_at")
        .eq("store_id", storeId)
        .maybeSingle();
      if (isMissingTable(error)) return "missing" as const;
      if (error) throw error;
      const row = data as { colors: unknown; updated_at: string } | null;
      return {
        theme: row ? parseTheme(row.colors) : fallbackTheme(storeId),
        updatedAt: row?.updated_at ?? null,
      };
    },
    retry: false,
  });
  useEffect(() => {
    if (current.data && current.data !== "missing") setTheme(current.data.theme);
  }, [current.data]);

  const problems = useMemo(() => themeProblems(theme), [theme]);
  const saved = current.data && current.data !== "missing" ? current.data.theme : DEFAULT_THEME;
  const changed = !sameTheme(theme, saved);

  const save = async () => {
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    setSaving(true);
    try {
      const session = await ensureAdminSession(getSupabase());
      const { error } = await getSupabase()
        .from("storefront_theme")
        .upsert(
          {
            store_id: await adminStoreId(),
            colors: theme,
            updated_at: new Date().toISOString(),
            updated_by: session.user.id,
          },
          { onConflict: "store_id" },
        );
      if (isMissingTable(error))
        throw new Error(`Rode a atualização ${MIGRATION} no Supabase antes de salvar as cores.`);
      if (error) throw error;
      toast.success("Cores salvas. A loja já aparece com elas para os visitantes.");
      await qc.invalidateQueries({ queryKey: ["admin", "store-theme"] });
      await qc.invalidateQueries({ queryKey: STORE_THEME_KEY });
    } catch (error) {
      toast.error(friendlyAdminError(error, "Não foi possível salvar as cores."));
    } finally {
      setSaving(false);
    }
  };

  if (current.isPending)
    return <p className="text-sm text-muted-foreground">Carregando as cores da loja…</p>;
  if (current.data === "missing")
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
        <p className="font-semibold">Falta preparar o banco para as cores da loja.</p>
        <p className="mt-1">
          Aplique no Supabase (SQL Editor) a atualização{" "}
          <code className="rounded bg-white px-1">{MIGRATION}</code> e recarregue esta página.
        </p>
      </div>
    );
  if (current.isError)
    return (
      <p className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
        {friendlyAdminError(current.error, "Não foi possível carregar as cores da loja.")}
      </p>
    );

  const updatedAt = current.data?.updatedAt
    ? new Date(current.data.updatedAt).toLocaleString("pt-BR")
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <TemplatePicker />
      <ComparisonFeatureCard />
      <HomeShelfOrderCard />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="space-y-5 rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
              <Palette className="size-5" />
            </span>
            <div>
              <h3 className="font-semibold">Cores da loja</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Escolha uma combinação pronta ou ajuste cada cor. O painel administrativo continua
                neutro; as cores valem para a loja que o cliente vê.
              </p>
            </div>
          </div>

          <div>
            <p className="text-sm font-medium">Combinações prontas</p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {THEME_PRESETS.map((preset) => {
                const active = sameTheme(preset.theme, theme);
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => setTheme(preset.theme)}
                    aria-pressed={active}
                    className={`rounded-lg border p-2 text-left text-xs font-medium transition hover:border-foreground/40 ${active ? "border-foreground ring-1 ring-foreground" : ""}`}
                  >
                    <span className="mb-1.5 flex h-6 overflow-hidden rounded">
                      {(["header", "brand", "ink", "background"] as const).map((key) => (
                        <span
                          key={key}
                          className="flex-1"
                          style={{ backgroundColor: preset.theme[key] }}
                        />
                      ))}
                    </span>
                    <span className="flex items-center gap-1">
                      {active && <Check className="size-3" />}
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3">
            {THEME_FIELDS.map((field) => (
              <label key={field.key} className="flex items-center gap-3">
                <input
                  type="color"
                  value={theme[field.key]}
                  onChange={(e) => setTheme((t) => ({ ...t, [field.key]: e.target.value }))}
                  className="size-10 shrink-0 cursor-pointer rounded border bg-transparent p-0.5"
                  aria-label={field.label}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{field.label}</span>
                  <span className="block text-xs text-muted-foreground">{field.help}</span>
                </span>
                <input
                  value={theme[field.key]}
                  onChange={(e) =>
                    setTheme((t) => ({ ...t, [field.key]: e.target.value.trim().toLowerCase() }))
                  }
                  maxLength={7}
                  spellCheck={false}
                  className="w-24 rounded-md border bg-background px-2 py-1.5 font-mono text-xs uppercase"
                  aria-label={`${field.label} (código)`}
                />
              </label>
            ))}
          </div>

          {problems.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="size-4" />
                Ajuste antes de salvar:
              </p>
              <ul className="mt-1 list-disc pl-6">
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => void save()}
              disabled={saving || !changed || problems.length > 0}
            >
              {saving ? (
                <LoaderCircle className="mr-2 size-4 animate-spin" />
              ) : (
                <Save className="mr-2 size-4" />
              )}
              Salvar cores
            </Button>
            {changed && (
              <Button variant="outline" onClick={() => setTheme(saved)} disabled={saving}>
                <RotateCcw className="mr-2 size-4" />
                Desfazer
              </Button>
            )}
            {updatedAt && (
              <span className="text-xs text-muted-foreground">Última alteração: {updatedAt}</span>
            )}
          </div>
        </section>

        <section aria-label="Prévia da loja" className="space-y-2">
          <p className="text-sm font-medium">Prévia</p>
          <ThemePreview theme={theme} />
          <p className="text-xs text-muted-foreground">
            A prévia muda na hora; a loja só muda depois de salvar.
          </p>
        </section>
      </div>
    </div>
  );
}

/** Miniatura da vitrine com as cores escolhidas (as variáveis valem só dentro dela). */
function ThemePreview({ theme }: { theme: StoreTheme }) {
  const style = themeVariables(theme) as CSSProperties;
  return (
    <div
      style={style}
      className="overflow-hidden rounded-xl border bg-background text-foreground shadow-sm"
    >
      <div className="bg-graphite py-1 text-center text-[10px] font-semibold text-graphite-foreground">
        Compra segura · Enviamos para todo o Brasil
      </div>
      <div className="flex items-center justify-between gap-3 bg-sand px-4 py-3">
        <span className="text-sm font-semibold tracking-[0.3em]">LOJA</span>
        <span className="hidden h-7 flex-1 rounded-md border border-border bg-white sm:block" />
        <ShoppingBag className="size-4" />
      </div>
      <div className="flex justify-center gap-5 border-b border-border bg-white py-2 text-[10px] font-semibold uppercase">
        <span className="border-b-2 border-graphite pb-0.5">Início</span>
        <span>Óculos de sol</span>
        <span>Armações</span>
      </div>
      <div className="bg-sand px-5 py-7">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-strong">
          Nova coleção
        </p>
        <p className="mt-1 text-lg font-semibold leading-tight">Óculos para o seu estilo</p>
        <span className="mt-3 inline-block rounded-md bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground">
          Ver produtos
        </span>
      </div>
      <div className="grid grid-cols-3 gap-3 p-4">
        {["Aviador", "Redondo", "Gatinho"].map((name) => (
          <div key={name} className="rounded-lg border border-border bg-card p-2">
            <div className="aspect-square rounded bg-muted" />
            <p className="mt-2 truncate text-[11px]">Óculos {name}</p>
            <p className="text-xs font-semibold text-brand">R$ 189,90</p>
            <span className="mt-1.5 block rounded bg-graphite py-1 text-center text-[10px] font-bold text-graphite-foreground">
              Adicionar
            </span>
          </div>
        ))}
      </div>
      <div className="bg-sand px-4 py-3 text-[10px] text-muted-foreground">
        Rodapé · Atendimento · Trocas e devoluções
      </div>
    </div>
  );
}
