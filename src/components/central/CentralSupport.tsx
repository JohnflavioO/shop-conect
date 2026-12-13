import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { billingFetch } from "@/lib/billingApi";

type Settings = {
  enabled?: boolean;
  test_mode?: boolean;
  widget_public_key?: string | null;
  connection_status?: "unverified" | "ok" | "error";
  connection_checked_at?: string | null;
  connection_error?: string | null;
  async_channel?: string;
  secretConfigured: boolean;
};

const KEY = ["central", "suporte"] as const;
const STATUS = {
  ok: { text: "Conectado", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  error: { text: "Falhou", cls: "bg-rose-50 text-rose-800 border-rose-200" },
  unverified: { text: "Não testado", cls: "bg-slate-50 text-slate-700 border-slate-200" },
} as const;

/**
 * Central > Suporte: chat de suporte do painel dos lojistas, atendido no TendiDesk.
 * Guarda só a chave pública validada do widget; o script vem sempre de tendidesk.com.br e o
 * segredo de assinatura fica na variável TENDIDESK_WEBCHAT_SECRET da Vercel (nunca aqui).
 */
export function CentralSupport() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => billingFetch<Settings>("/api/central/suporte"),
  });
  const [enabled, setEnabled] = useState(false);
  const [testMode, setTestMode] = useState(true);
  const [publicKey, setPublicKey] = useState("");
  const [asyncChannel, setAsyncChannel] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  useEffect(() => {
    if (!q.data) return;
    setEnabled(q.data.enabled === true);
    setTestMode(q.data.test_mode !== false);
    setPublicKey(q.data.widget_public_key ?? "");
    setAsyncChannel(q.data.async_channel ?? "");
  }, [q.data]);

  const run = async (body: object, kind: "save" | "test") => {
    setBusy(kind);
    try {
      const next = await billingFetch<Settings & { test?: { ok: boolean; error?: string } }>(
        "/api/central/suporte",
        body,
      );
      qc.setQueryData(KEY, next);
      if (kind === "save") toast.success("Suporte salvo.");
      else if (next.test?.ok) toast.success("Conexão com o TendiDesk confirmada.");
      else toast.error(next.test?.error ?? "Teste falhou.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy("");
    }
  };

  if (q.isPending) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (q.isError)
    return (
      <section role="alert" className="space-y-3 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-bold">Não deu para abrir o Suporte</h2>
        <p className="text-sm text-muted-foreground">{q.error.message}</p>
        <Button
          type="button"
          variant="outline"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          {q.isFetching ? "Tentando…" : "Tentar de novo"}
        </Button>
      </section>
    );
  const d = q.data;
  const status = STATUS[d.connection_status ?? "unverified"];

  return (
    <section className="space-y-6 rounded-xl border bg-card p-6">
      <div>
        <h2 className="text-lg font-bold">Suporte no painel do lojista</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Chat atendido pela Shopconect no TendiDesk. Essencial: só IA. Venda+ (ou loja com
          liberação): IA e atendente em horário comercial. Loja suspensa ou em atraso: só IA.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={`rounded-md border px-2 py-1 font-medium ${status.cls}`}>
          {status.text}
        </span>
        {d.connection_checked_at && (
          <span className="text-muted-foreground">
            Testado em {new Date(d.connection_checked_at).toLocaleString("pt-BR")}
          </span>
        )}
        <span className={d.secretConfigured ? "text-emerald-800" : "text-rose-800"}>
          {d.secretConfigured
            ? "Segredo de assinatura configurado na Vercel"
            : "Falta TENDIDESK_WEBCHAT_SECRET na Vercel"}
        </span>
      </div>
      {d.connection_status === "error" && d.connection_error && (
        <p
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {d.connection_error}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Chat de suporte ligado
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={testMode}
            onChange={(e) => setTestMode(e.target.checked)}
          />
          Modo de teste (só lojas internas veem o chat)
        </label>
        <div className="md:col-span-2">
          <Label htmlFor="sup-key">Chave pública do widget no TendiDesk</Label>
          <Input
            id="sup-key"
            value={publicKey}
            onChange={(e) => setPublicKey(e.target.value.trim().toLowerCase())}
            placeholder="32 caracteres, ex.: 3f9a…"
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            className="mt-1 font-mono"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Só a chave pública. O script é sempre carregado de https://tendidesk.com.br.
          </p>
        </div>
        <div className="md:col-span-2">
          <Label htmlFor="sup-async">Canal assíncrono (quando não há atendente)</Label>
          <textarea
            id="sup-async"
            value={asyncChannel}
            onChange={(e) => setAsyncChannel(e.target.value)}
            rows={3}
            maxLength={500}
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button
          disabled={busy !== ""}
          onClick={() =>
            void run(
              {
                action: "save",
                enabled,
                test_mode: testMode,
                widget_public_key: publicKey,
                async_channel: asyncChannel,
              },
              "save",
            )
          }
        >
          {busy === "save" ? "Salvando…" : "Salvar"}
        </Button>
        <Button
          variant="outline"
          disabled={busy !== "" || !d.widget_public_key}
          onClick={() => void run({ action: "test" }, "test")}
        >
          {busy === "test" ? "Testando…" : "Testar conexão"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        O chat só aparece com ele ligado, conexão testada com sucesso e o segredo na Vercel. Trocar
        a chave exige testar de novo.
      </p>
    </section>
  );
}
