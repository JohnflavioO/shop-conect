import { Component, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { brDay, type PublicCampaign } from "@/lib/campaigns";
import { PanelCampaignBanner } from "./PanelCampaignBanner";
import { PanelCampaignPopup } from "./PanelCampaignPopup";

export const PANEL_CAMPAIGN_KEY = ["admin", "campanha"] as const;

async function token(): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const { data } = await getSupabase().auth.getSession();
  return data.session?.access_token ?? null;
}

type PanelCampaigns = { banner: PublicCampaign | null; popup: PublicCampaign | null };

const valid = (c: unknown): PublicCampaign | null =>
  c &&
  typeof c === "object" &&
  typeof (c as PublicCampaign).id === "string" &&
  typeof (c as PublicCampaign).title === "string"
    ? (c as PublicCampaign)
    : null;

/** Banner e popup da loja da sessão. Qualquer falha = nenhuma campanha (o painel segue). */
export async function fetchPanelCampaigns(): Promise<PanelCampaigns> {
  const none = { banner: null, popup: null };
  try {
    const t = await token();
    if (!t) return none;
    const res = await fetch("/api/admin/campanha", {
      headers: { Authorization: `Bearer ${t}` },
      cache: "no-store",
    });
    if (!res.ok) return none;
    const body = (await res.json()) as { campaign?: unknown; popup?: unknown };
    return { banner: valid(body?.campaign), popup: valid(body?.popup) };
  } catch {
    return none;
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

/** Popup fechado hoje neste navegador (o servidor também só manda 1 vez por dia). */
const popupKey = (id: string) => `sc-campaign-popup:${id}`;
function closedToday(id: string): boolean {
  try {
    return localStorage.getItem(popupKey(id)) === brDay(Date.now());
  } catch {
    return false;
  }
}
function markClosed(id: string) {
  try {
    localStorage.setItem(popupKey(id), brDay(Date.now()));
  } catch {
    /* sem armazenamento: o servidor ainda limita a 1 vez por dia */
  }
}

function Slot() {
  const q = useQuery({
    queryKey: PANEL_CAMPAIGN_KEY,
    queryFn: fetchPanelCampaigns,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [closed, setClosed] = useState<string | null>(null);
  const [popupClosed, setPopupClosed] = useState<string | null>(null);
  // Espaço reservado só enquanto carrega; sem campanha, nada (nem buraco).
  if (q.isPending)
    return <div aria-hidden="true" className="h-[88px] animate-pulse rounded-xl bg-secondary/60" />;
  const c = q.data?.banner ?? null;
  const p = q.data?.popup ?? null;
  const closePopup = (id: string) => {
    markClosed(id);
    setPopupClosed(id);
  };
  return (
    <>
      {c && closed !== c.id && (
        <PanelCampaignBanner
          campaign={c}
          onClick={() => sendEvent(c.id, "click")}
          onDismiss={() => {
            setClosed(c.id);
            sendEvent(c.id, "dismiss");
          }}
        />
      )}
      {p && popupClosed !== p.id && !closedToday(p.id) && (
        <PanelCampaignPopup
          campaign={p}
          onClick={() => {
            sendEvent(p.id, "click");
            closePopup(p.id);
          }}
          onClose={() => closePopup(p.id)}
          onNever={() => {
            closePopup(p.id);
            sendEvent(p.id, "dismiss");
          }}
        />
      )}
    </>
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
