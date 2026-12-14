import { Component, useEffect, useState, type ReactNode } from "react";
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

type PanelCampaigns = { banners: PublicCampaign[]; popup: PublicCampaign | null };

const valid = (c: unknown): PublicCampaign | null =>
  c &&
  typeof c === "object" &&
  typeof (c as PublicCampaign).id === "string" &&
  typeof (c as PublicCampaign).title === "string"
    ? (c as PublicCampaign)
    : null;

/** Banner e popup da loja da sessão. Qualquer falha = nenhuma campanha (o painel segue). */
export async function fetchPanelCampaigns(): Promise<PanelCampaigns> {
  const none: PanelCampaigns = { banners: [], popup: null };
  try {
    const t = await token();
    if (!t) return none;
    const res = await fetch("/api/admin/campanha", {
      headers: { Authorization: `Bearer ${t}` },
      cache: "no-store",
    });
    if (!res.ok) return none;
    const body = (await res.json()) as { campaign?: unknown; campaigns?: unknown; popup?: unknown };
    // campaigns: fila do carrossel; campaign: resposta antiga, com um banner só.
    const list = Array.isArray(body?.campaigns) ? body.campaigns : [body?.campaign];
    const banners = list.map(valid).filter((c): c is PublicCampaign => c !== null);
    return { banners, popup: valid(body?.popup) };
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

const ROTATE_MS = 8000;

/** Banners se revezando a cada 8 s (pausa com o mouse em cima); bolinhas para escolher. */
function BannerCarousel({
  banners,
  onClick,
  onDismiss,
}: {
  banners: PublicCampaign[];
  onClick: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = banners.length;
  const current = banners[Math.min(index, count - 1)]!;
  useEffect(() => {
    if (count < 2 || paused) return;
    const t = window.setInterval(() => setIndex((i) => (i + 1) % count), ROTATE_MS);
    return () => window.clearInterval(t);
  }, [count, paused]);
  useEffect(() => {
    if (index >= count) setIndex(0);
  }, [index, count]);
  const controls =
    count > 1 ? (
      <div
        className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1.5"
        role="tablist"
        aria-label="Anúncios"
      >
        {banners.map((b, i) => (
          <button
            key={b.id}
            type="button"
            role="tab"
            aria-selected={b.id === current.id}
            aria-label={`Anúncio ${i + 1} de ${count}`}
            onClick={() => setIndex(i)}
            className={`h-2 rounded-full transition-all ${
              b.id === current.id ? "w-5 bg-[#1fcf96]" : "w-2 bg-white/70 hover:bg-white"
            }`}
          />
        ))}
      </div>
    ) : null;
  return (
    <div
      className="flex min-w-0 flex-col [&>aside]:flex-1"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <PanelCampaignBanner
        key={current.id}
        campaign={current}
        controls={controls}
        onClick={() => onClick(current.id)}
        onDismiss={() => onDismiss(current.id)}
      />
    </div>
  );
}

function Slot() {
  const q = useQuery({
    queryKey: PANEL_CAMPAIGN_KEY,
    queryFn: fetchPanelCampaigns,
    staleTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [closed, setClosed] = useState<string[]>([]);
  const [popupClosed, setPopupClosed] = useState<string | null>(null);
  // Espaço reservado só enquanto carrega; sem campanha, nada (nem buraco).
  if (q.isPending)
    return <div aria-hidden="true" className="h-[88px] animate-pulse rounded-xl bg-secondary/60" />;
  const banners = (q.data?.banners ?? []).filter((b) => !closed.includes(b.id));
  const p = q.data?.popup ?? null;
  const closePopup = (id: string) => {
    markClosed(id);
    setPopupClosed(id);
  };
  return (
    <>
      {banners.length > 0 && (
        <BannerCarousel
          banners={banners}
          onClick={(id) => sendEvent(id, "click")}
          onDismiss={(id) => {
            setClosed((list) => [...list, id]);
            sendEvent(id, "dismiss");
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
