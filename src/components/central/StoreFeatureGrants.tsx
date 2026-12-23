import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabase } from "@/lib/supabase";

type Grant = {
  id: string;
  feature:
    | "comparison"
    | "loyalty"
    | "templates"
    | "support_human_chat"
    | "finance"
    | "cart_email"
    | "full_performance";
  reason: string;
  granted_by: string | null;
  granted_at: string;
  expires_at: string | null;
  revoked_at: string | null;
};

const FEATURES = {
  comparison: "Comparação de produtos",
  loyalty: "Clube de pontos",
  templates: "Templates",
  support_human_chat: "Suporte humano no chat",
  finance: "Financeiro (custos e margem)",
  cart_email: "E-mail de carrinho abandonado",
  full_performance: "Desempenho completo",
} as const;
const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

/**
 * Liberação de recurso para uma loja, além do plano: recurso, motivo, quem liberou, quando e
 * validade. Revogar mantém o registro no histórico.
 */
export function StoreFeatureGrants({
  storeId,
  onChanged,
}: {
  storeId: string;
  onChanged?: (detail: string) => void;
}) {
  const qc = useQueryClient();
  const key = ["central", "feature-grants", storeId];
  const grants = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Grant[]> => {
      const { data, error } = await getSupabase()
        .from("store_feature_grants")
        .select("id,feature,reason,granted_by,granted_at,expires_at,revoked_at")
        .eq("store_id", storeId)
        .order("granted_at", { ascending: false });
      if (error) throw new Error("Não foi possível carregar as liberações.");
      return data as Grant[];
    },
  });
  const [feature, setFeature] = useState<Grant["feature"]>("comparison");
  const [reason, setReason] = useState("");
  const [expires, setExpires] = useState("");
  const [busy, setBusy] = useState(false);

  const grant = async () => {
    if (reason.trim().length < 3) return void toast.error("Informe o motivo da liberação.");
    setBusy(true);
    const { error } = await getSupabase().rpc("platform_grant_feature", {
      p_store: storeId,
      p_feature: feature,
      p_reason: reason.trim(),
      p_expires_at: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
    });
    setBusy(false);
    if (error) return void toast.error(error.message);
    toast.success("Recurso liberado.");
    onChanged?.(`Liberou ${FEATURES[feature]}: ${reason.trim()}`);
    setReason("");
    setExpires("");
    await qc.invalidateQueries({ queryKey: key });
  };
  const revoke = async (g: Grant) => {
    const { error } = await getSupabase().rpc("platform_revoke_feature", { p_grant: g.id });
    if (error) return void toast.error(error.message);
    toast.success("Liberação revogada.");
    onChanged?.(`Revogou ${FEATURES[g.feature]}`);
    await qc.invalidateQueries({ queryKey: key });
  };

  const remove = async (g: Grant) => {
    if (
      !window.confirm(
        `Apagar do histórico a liberação de ${FEATURES[g.feature]}? Isso não pode ser desfeito.`,
      )
    )
      return;
    const { error } = await getSupabase().rpc("platform_delete_feature_grant", { p_grant: g.id });
    if (error) return void toast.error(error.message);
    toast.success("Liberação apagada do histórico.");
    onChanged?.(`Apagou do histórico a liberação de ${FEATURES[g.feature]}`);
    await qc.invalidateQueries({ queryKey: key });
  };

  const now = Date.now();
  return (
    <div className="space-y-3 text-sm">
      {grants.isError && <p className="text-destructive">{grants.error.message}</p>}
      {grants.data?.length === 0 && (
        <p className="text-muted-foreground">Nenhuma liberação: a loja segue só o plano.</p>
      )}
      <ul className="space-y-2">
        {grants.data?.map((g) => {
          const expired = g.expires_at != null && new Date(g.expires_at).getTime() <= now;
          const active = !g.revoked_at && !expired;
          return (
            <li key={g.id} className="rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{FEATURES[g.feature]}</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}
                >
                  {g.revoked_at ? "Revogada" : expired ? "Vencida" : "Ativa"}
                </span>
              </div>
              <p className="mt-1 text-muted-foreground">{g.reason}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Liberada em {date(g.granted_at)}
                {g.granted_by ? "" : " (pela migração)"}
                {g.expires_at ? ` · válida até ${date(g.expires_at)}` : " · sem validade"}
                {g.revoked_at ? ` · revogada em ${date(g.revoked_at)}` : ""}
              </p>
              {active ? (
                <Button variant="outline" size="sm" className="mt-2" onClick={() => revoke(g)}>
                  Revogar
                </Button>
              ) : (
                <Button variant="outline" size="sm" className="mt-2" onClick={() => remove(g)}>
                  Apagar do histórico
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:grid-cols-2">
        <select
          aria-label="Recurso"
          className="h-9 rounded-md border bg-background px-2"
          value={feature}
          onChange={(e) => setFeature(e.target.value as Grant["feature"])}
        >
          {Object.entries(FEATURES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <Input
          aria-label="Motivo"
          placeholder="Motivo da liberação (ex.: pedido da loja)"
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="sm:col-span-2 sm:row-start-2"
        />
        <Input
          aria-label="Válida até (opcional)"
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
        />
        <Button disabled={busy} onClick={grant}>
          Liberar
        </Button>
      </div>
    </div>
  );
}
