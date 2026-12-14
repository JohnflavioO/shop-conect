import { useEffect, useState } from "react";
import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { AlertTriangle, ChevronDown, Loader2, RefreshCw } from "lucide-react";
import { isStaleChunkError, reloadForNewVersion } from "@/lib/chunkRecovery";

/**
 * Erro dentro de uma seção do painel. Aparece no lugar da seção, com o menu e o cabeçalho
 * em volta, em vez de derrubar a página toda. Se o erro é de versão antiga do site
 * (deploy novo com a aba aberta), recarrega sozinho.
 */
export function SectionError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const stale = isStaleChunkError(error);
  const [reloading, setReloading] = useState(false);
  const [details, setDetails] = useState(false);

  useEffect(() => {
    console.error(error);
    if (stale && reloadForNewVersion()) setReloading(true);
  }, [error, stale]);

  if (reloading)
    return (
      <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Atualizando o painel para a versão mais nova…
      </div>
    );

  const message = error instanceof Error ? error.message : String(error);
  return (
    <section
      role="alert"
      className="rounded-xl border border-amber-200 bg-amber-50/60 p-6 text-amber-950"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-amber-100 text-amber-700">
          <AlertTriangle className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Esta parte do painel não carregou</h2>
          <p className="mt-1 text-sm leading-6 text-amber-900/80">
            {stale
              ? "O painel foi atualizado enquanto esta aba estava aberta. Recarregue a página para usar a versão nova."
              : "Algo deu errado ao abrir esta seção. O resto do painel continua funcionando: tente de novo ou escolha outra opção no menu."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                if (stale) {
                  window.location.reload();
                  return;
                }
                void router.invalidate();
                reset();
              }}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0b1220] px-3 text-sm font-semibold text-white hover:bg-[#1f2937]"
            >
              <RefreshCw className="size-4" /> {stale ? "Recarregar página" : "Tentar de novo"}
            </button>
            {!stale && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex h-9 items-center rounded-lg border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-900 hover:bg-amber-100"
              >
                Recarregar página
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setDetails(!details)}
            className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-amber-800/80 hover:text-amber-900"
            aria-expanded={details}
          >
            <ChevronDown className={`size-3.5 transition ${details ? "rotate-180" : ""}`} />
            Detalhes para o suporte
          </button>
          {details && (
            <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-white/80 p-3 text-xs text-amber-950">
              {message}
            </pre>
          )}
        </div>
      </div>
    </section>
  );
}
