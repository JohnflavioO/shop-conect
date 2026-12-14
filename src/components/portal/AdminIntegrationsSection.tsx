import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import {
  productsToCsv,
  readProductSheet,
  SHEET_COLUMNS,
  templateCsv,
  type ExportedProduct,
  type SheetResult,
} from "@/lib/productSheet";

const LABELS: Record<string, string> = Object.fromEntries(
  SHEET_COLUMNS.map((c) => [c.field, c.header]),
);

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** ERPs no Windows costumam salvar em Latin-1: se o UTF-8 quebrar acentos, lê de novo. */
async function readText(file: File) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(buf);
  return utf8.includes("�") ? new TextDecoder("windows-1252").decode(buf) : utf8;
}

async function exportProducts() {
  const { data, error } = await getSupabase().rpc("admin_export_products");
  if (error) throw new Error("Não foi possível ler os produtos da loja.");
  return (data ?? []) as ExportedProduct[];
}

type Preview = SheetResult & { file: string; existing: Set<string> };

/** Integrações do lojista: planilha de produtos (qualquer ERP) e, depois, conexões diretas. */
export function AdminIntegrationsSection() {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "export" | "read" | "import">("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");

  const onExport = async () => {
    setBusy("export");
    try {
      const rows = await exportProducts();
      if (!rows.length) return void toast.info("A loja ainda não tem produtos para exportar.");
      download(`produtos-${new Date().toISOString().slice(0, 10)}.csv`, productsToCsv(rows));
      toast.success(`${rows.length} produtos exportados.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível exportar.");
    } finally {
      setBusy("");
    }
  };

  const onFile = async (file: File | undefined) => {
    setError("");
    setPreview(null);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError("Arquivo grande demais (máximo 5 MB).");
    if (!/\.(csv|txt)$/i.test(file.name))
      return setError(
        "Envie o arquivo em CSV. No Excel: Arquivo > Salvar como > CSV (separado por ponto e vírgula).",
      );
    setBusy("read");
    try {
      const sheet = readProductSheet(await readText(file));
      if ("error" in sheet) return setError(sheet.error);
      const existing = new Set((await exportProducts()).map((p) => (p.sku ?? "").toUpperCase()));
      setPreview({ ...sheet, file: file.name, existing });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.");
    } finally {
      setBusy("");
      if (input.current) input.current.value = "";
    }
  };

  const onImport = async () => {
    if (!preview?.rows.length) return;
    setBusy("import");
    const { data, error: err } = await getSupabase().rpc("admin_import_products", {
      p_rows: preview.rows,
    });
    setBusy("");
    if (err) return setError(err.message || "Não foi possível importar.");
    const r = data as { created: number; updated: number };
    toast.success(
      `Importação concluída: ${r.created} novos (rascunho) e ${r.updated} atualizados.`,
    );
    setPreview(null);
    await qc.invalidateQueries({ queryKey: ["admin", "supabase-products"] });
    await qc.invalidateQueries({ queryKey: ["catalog"] });
  };

  const updates = preview
    ? preview.rows.filter((r) => r.sku && preview.existing.has(String(r.sku))).length
    : 0;
  const creates = preview ? preview.rows.length - updates : 0;

  return (
    <div className="space-y-6">
      <div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Traga os produtos do seu ERP ou de outra plataforma e leve os da loja para lá. A planilha
          funciona com qualquer sistema que exporte ou importe CSV (Bling, Tiny/Olist, Excel e
          outros).
        </p>
      </div>

      <section className="rounded-xl border bg-card p-6">
        <h3 className="flex items-center gap-2 text-base font-bold">
          <Download className="size-4" /> Exportar produtos
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Baixa todos os produtos da loja em planilha (abre no Excel). Serve para levar ao ERP,
          fazer cópia de segurança ou editar em massa e importar de volta.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button className="gap-2" disabled={busy !== ""} onClick={() => void onExport()}>
            {busy === "export" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
            Exportar produtos (CSV)
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => download("modelo-produtos-shopconect.csv", templateCsv())}
          >
            <FileSpreadsheet className="size-4" /> Baixar modelo em branco
          </Button>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-6">
        <h3 className="flex items-center gap-2 text-base font-bold">
          <Upload className="size-4" /> Importar produtos
        </h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>
            <strong>SKU igual</strong> a um produto da loja: atualiza esse produto. Célula vazia não
            apaga nada.
          </li>
          <li>
            <strong>SKU novo ou vazio:</strong> cria o produto como <strong>rascunho</strong>, para
            você revisar e publicar em Produtos.
          </li>
          <li>Antes de gravar, mostramos o que vai mudar e as linhas com problema.</li>
        </ul>
        <input
          ref={input}
          type="file"
          accept=".csv,.txt,text/csv"
          className="sr-only"
          id="planilha-produtos"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <Button
          variant="outline"
          className="mt-4 gap-2"
          disabled={busy !== ""}
          onClick={() => input.current?.click()}
        >
          {busy === "read" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Upload className="size-4" />
          )}
          Escolher planilha (CSV)
        </Button>

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {error}
          </p>
        )}

        {preview && (
          <div className="mt-5 space-y-4 rounded-lg border p-4">
            <p className="text-sm">
              <strong>{preview.file}</strong> · colunas reconhecidas:{" "}
              {preview.columns.map((c) => LABELS[c]).join(", ")}
            </p>
            <dl className="grid grid-cols-3 gap-3 text-center text-sm">
              <div className="rounded-md bg-emerald-50 p-3 text-emerald-800">
                <dt className="text-xs">Novos (rascunho)</dt>
                <dd className="text-xl font-bold">{creates}</dd>
              </div>
              <div className="rounded-md bg-sky-50 p-3 text-sky-800">
                <dt className="text-xs">Atualizados</dt>
                <dd className="text-xl font-bold">{updates}</dd>
              </div>
              <div className="rounded-md bg-red-50 p-3 text-red-800">
                <dt className="text-xs">Com erro (ficam de fora)</dt>
                <dd className="text-xl font-bold">{preview.issues.length}</dd>
              </div>
            </dl>
            {(preview.issues.length > 0 || preview.warnings.length > 0) && (
              <ul className="max-h-56 space-y-1 overflow-auto text-sm">
                {preview.issues.slice(0, 100).map((i) => (
                  <li key={`e${i.line}`} className="flex gap-2 text-red-800">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Linha {i.line}: {i.message}
                  </li>
                ))}
                {preview.warnings.slice(0, 50).map((i) => (
                  <li key={`w${i.line}`} className="flex gap-2 text-amber-800">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Linha {i.line}: {i.message}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                className="gap-2"
                disabled={!preview.rows.length || busy !== ""}
                onClick={() => void onImport()}
              >
                {busy === "import" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                Importar {preview.rows.length} produtos
              </Button>
              <Button variant="outline" onClick={() => setPreview(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}

        <details className="mt-5 text-sm">
          <summary className="cursor-pointer font-medium">Colunas aceitas</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {SHEET_COLUMNS.map((c) => (
              <li key={c.field}>
                <code className="rounded bg-secondary px-1">{c.header}</code> — {c.hint}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted-foreground">
            A exportação do Bling e do Tiny também é aceita como vem: reconhecemos Código,
            Descrição, Preço, Estoque, Marca, Peso, medidas e URL das imagens.
          </p>
        </details>
      </section>

      <section className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        <strong className="text-foreground">Conexão direta com ERP</strong> (sincronizar sem
        planilha): em breve. Enquanto isso, exporte do ERP e importe aqui.
      </section>
    </div>
  );
}
