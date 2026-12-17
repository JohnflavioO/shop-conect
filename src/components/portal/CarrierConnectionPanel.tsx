import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Truck } from "lucide-react";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type CarrierStatus = {
  melhor_envio: {
    environment: "production" | "sandbox";
    token_last4: string;
    account_label: string | null;
    services: string[];
    connected_at: string;
    updated_at: string;
    connected_by: string | null;
  } | null;
};

async function post<T>(body: object): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre de novo no painel.");
  const r = await fetch("/api/admin/entregas", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(json.error || "Não foi possível salvar.");
  return json;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/**
 * Melhor Envio da PRÓPRIA loja. O token é colado uma vez, conferido no Melhor Envio e gravado
 * criptografado no servidor; a tela só volta a ver o final (…a3f9).
 */
export function CarrierConnectionPanel({
  status,
  quotedServices,
}: {
  status: CarrierStatus;
  /** Serviços que a última "Testar cotação" trouxe, para o lojista escolher. */
  quotedServices: string[];
}) {
  const qc = useQueryClient();
  const me = status.melhor_envio;
  const [editing, setEditing] = useState(!me);
  const [token, setToken] = useState("");
  const [chosen, setChosen] = useState<string[]>(me?.services ?? []);
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-entregas"] });

  const connect = useMutation({
    mutationFn: () => post({ action: "connect_carrier", provider: "melhor_envio", token }),
    onSuccess: async () => {
      setToken("");
      setEditing(false);
      toast.success("Melhor Envio conectado.");
      await refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível conectar."),
  });
  const disconnect = useMutation({
    mutationFn: () => post({ action: "disconnect_carrier", provider: "melhor_envio" }),
    onSuccess: async () => {
      setEditing(true);
      setChosen([]);
      toast.success("Melhor Envio desconectado. A loja não cota mais transportadora.");
      await refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível desconectar."),
  });
  const saveServices = useMutation({
    mutationFn: () => post({ action: "save_carrier_services", services: chosen }),
    onSuccess: async () => {
      toast.success("Serviços salvos.");
      await refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar."),
  });

  const options = [...new Set([...quotedServices, ...(me?.services ?? [])])].sort();

  return (
    <section className="rounded-xl border bg-card p-5 shadow-sm" aria-label="Melhor Envio">
      <h3 className="mb-1 flex items-center gap-2 font-semibold">
        <Truck className="h-5 w-5" /> Melhor Envio (sua conta)
      </h3>
      <p className="mb-4 text-sm text-muted-foreground">
        Cota Correios, Loggi, Jadlog e outras pela conta do Melhor Envio da sua loja. As etiquetas e
        a cobrança do frete ficam na sua conta; a Shopconect não participa.
      </p>

      {me && !editing ? (
        <div className="space-y-3 text-sm">
          <p>
            <span className="font-medium text-emerald-700">● Conectado</span> · token …
            {me.token_last4}
            {me.account_label ? ` · ${me.account_label}` : ""}
            {me.environment === "sandbox" ? " · ambiente de testes" : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            Conectado em {when(me.connected_at)}
            {me.connected_by ? ` por ${me.connected_by}` : ""}. Última alteração em{" "}
            {when(me.updated_at)}.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              Trocar token
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-destructive"
              disabled={disconnect.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    "Desconectar o Melhor Envio? O checkout deixa de mostrar transportadoras.",
                  )
                )
                  disconnect.mutate();
              }}
            >
              Desconectar
            </Button>
          </div>

          <fieldset className="mt-4 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Serviços no checkout</legend>
            {options.length ? (
              <>
                <p className="mb-2 text-xs text-muted-foreground">
                  Nenhum marcado = todos os que a sua conta cotar.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {options.map((s) => (
                    <label key={s} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={chosen.includes(s)}
                        onChange={(e) =>
                          setChosen((old) =>
                            e.target.checked ? [...old, s] : old.filter((x) => x !== s),
                          )
                        }
                      />
                      {s}
                    </label>
                  ))}
                </div>
                <Button
                  size="sm"
                  className="mt-3"
                  disabled={saveServices.isPending}
                  onClick={() => saveServices.mutate()}
                >
                  Salvar serviços
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Use "Testar cotação" com um CEP de outro estado para ver os serviços da sua conta e
                escolher quais aparecem. Até lá, entram todos.
              </p>
            )}
          </fieldset>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate();
          }}
        >
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Entre na sua conta em melhorenvio.com.br.</li>
            <li>Abra Integrações &gt; Permissões de acesso e gere um novo token.</li>
            <li>Marque a permissão de cotação de frete (shipping-calculate) e copie o token.</li>
            <li>Cole aqui. Não envie o token por WhatsApp nem para o suporte.</li>
          </ol>
          <div className="space-y-1.5">
            <Label htmlFor="me-token">Token do Melhor Envio</Label>
            <Input
              id="me-token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={connect.isPending || token.trim().length < 20}>
              {connect.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Conferir e conectar
            </Button>
            {me && (
              <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                Cancelar
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
