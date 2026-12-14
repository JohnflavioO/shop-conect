import { Component, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import type { PublicCampaign } from "@/server/campaigns/campaigns";
import { PanelCampaignBanner } from "./PanelCampaignBanner";

export const PANEL_CAMPAIGN_KEY = ["admin", "campanha"] as const;

async function token(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const { data } = await getSupabase().auth.getSession();
  return data.session?.access_token ?? null;
}

/** Campanha da loja da sessão. Qualquer falha = nenhuma campanha (o painel segue). */
export async function fetchPanelCampaign(): Promise<PublicCampaign | null> {
  try {
    const t = await token();
    if (!t) return null;
    const res = await fetch("/api/admin/campanha", {
      headers: { Authorization: `Bearer ${t}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { campaign?: PublicCampaign | null };
    const c = body?.campaign;
    if (!c || typeof c.id !== "string" || typeof c.title !== "string") return null;
    return c;
  } catch {
    return null;
  }
}

function sendEvent(id: string, kind: "click" | "dismiss") {
  void token().then((t) => {
    if (!t) return;
    void fetch("/api/admin/campanha", {
      method: "POST",
      headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
      body: JSON.stringify({ id, kind }),
      keepalive: true,
    }).catch(() => undefined);
  });
}

function Slot() {
  const q = useQuery({
    queryKey: PANEL_CAMPAIGN_KEY,
    queryFn: fetchPanelCampaign,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [closed, setClosed] = useState<string | null>(null);
  // Espaço reservado só enquanto carrega; sem campanha, nada (nem buraco).
  if (q.isPending)
    return <div aria-hidden="true" className="h-[88px] animate-pulse rounded-xl bg-secondary/60" />;
  const c = q.data;
  if (!c || closed === c.id) return null;
  return (
    <PanelCampaignBanner
      campaign={c}
      onClick={() => sendEvent(c.id, "click")}
      onDismiss={() => {
        setClosed(c.id);
        sendEvent(c.id, "dismiss");
      }}
    />
  );
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error("[campanha] banner desligado por erro:", error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Banner de campanha do painel: nunca bloqueia nem derruba o painel. */
export function PanelCampaignSlot() {
  return (
    <Boundary>
      <Slot />
    </Boundary>
  );
}
