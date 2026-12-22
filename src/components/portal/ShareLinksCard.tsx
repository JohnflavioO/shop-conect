import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMyStorePlan } from "@/lib/myStorePlan";
import { storeAddress } from "@/lib/platformHost";
import { SHARE_CHANNELS, shareLink, sharePage } from "@/lib/shareLinks";
import { getSupabase } from "@/lib/supabase";

/** Links prontos por canal: a origem já vai marcada e aparece no Desempenho. */
export function ShareLinksCard() {
  const plan = useMyStorePlan().data;
  const [page, setPage] = useState("");
  const [campaign, setCampaign] = useState("");
  const custom = useQuery({
    queryKey: ["admin", "share-hosts", plan?.store_id],
    enabled: !!plan?.store_id,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("store_domains")
        .select("hostname")
        .eq("store_id", plan!.store_id)
        .eq("kind", "custom")
        .not("verified_at", "is", null);
      if (error) throw error;
      // O endereço sem www vem primeiro.
      return (data as { hostname: string }[])
        .map((d) => d.hostname)
        .sort((a, b) => Number(a.startsWith("www.")) - Number(b.startsWith("www.")));
    },
  });
  if (!plan || custom.isPending) return null;
  const hosts = [...(custom.data ?? []), storeAddress(plan.store_slug)];
  const target = sharePage(page, hosts);
  const copy = async (link: string, label: string) => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(`Link para ${label} copiado.`);
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie.");
    }
  };

  return (
    <section className="rounded-xl border bg-card p-5">
      <h3 className="font-semibold">Links para divulgar</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Use um link diferente em cada lugar. Assim você sabe quantas visitas vieram de cada um.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Página (opcional)
          <Input
            className="mt-1"
            value={page}
            onChange={(e) => setPage(e.target.value)}
            placeholder="Cole o endereço de um produto ou deixe vazio"
            aria-invalid={!target}
          />
        </label>
        <label className="text-sm font-medium">
          Campanha (opcional)
          <Input
            className="mt-1"
            value={campaign}
            maxLength={60}
            onChange={(e) => setCampaign(e.target.value)}
            placeholder="Ex.: Dia das Mães"
          />
        </label>
      </div>
      {!target ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Use o endereço de uma página da sua loja ({hosts[0]}).
        </p>
      ) : (
        <ul className="mt-4 divide-y">
          {SHARE_CHANNELS.map((c) => {
            const link = shareLink(target, c.source, campaign || c.campaign);
            return (
              <li key={c.key} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{c.label}</p>
                  <p className="truncate text-xs text-muted-foreground" title={link}>
                    {link}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Copiar link para ${c.label}`}
                  onClick={() => void copy(link, c.label)}
                >
                  <Copy className="size-4" /> Copiar
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
