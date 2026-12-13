import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

/**
 * Suporte da Shopconect no painel do lojista: ícone na barra superior com selo de não lidas,
 * que abre a gaveta do chat (widget do TendiDesk em modo embutido, sem balão).
 * O servidor decide se aparece e se há atendente; aqui só se mostra o que ele mandou.
 * Só existe dentro do painel (PortalLayout): nunca na vitrine nem para cliente final.
 */

const SCRIPT_ORIGIN = "https://tendidesk.com.br";
export const SUPPORT_CHAT_KEY = ["admin", "suporte-chat"] as const;

type SupportConfig =
  | { enabled: false }
  | { enabled: true; publicKey: string; script: string; identity: string; humanAllowed: boolean };

type Widget = {
  init: (opts: {
    getIdentity: () => Promise<string>;
    onUnread: (n: number) => void;
    onOpenChange: (open: boolean) => void;
  }) => void;
  toggle: () => void;
  close: () => void;
};
declare global {
  interface Window {
    TendiDeskWebchat?: Widget;
  }
}

export async function fetchSupportConfig(): Promise<SupportConfig> {
  if (!isSupabaseConfigured()) return { enabled: false };
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { enabled: false };
  let body: SupportConfig;
  try {
    const res = await fetch("/api/admin/suporte-chat", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return { enabled: false };
    body = (await res.json()) as SupportConfig;
  } catch {
    return { enabled: false };
  }
  if (!body || typeof body !== "object") return { enabled: false };
  // Script só do domínio fixo do TendiDesk; qualquer outra coisa é ignorada.
  if (
    body.enabled &&
    !(typeof body.script === "string" && body.script.startsWith(`${SCRIPT_ORIGIN}/`))
  )
    return { enabled: false };
  return body;
}

/** Carrega o widget uma vez e liga a gaveta ao ícone. */
function useWidget(
  config: SupportConfig | undefined,
  onUnread: (n: number) => void,
  onOpen: (o: boolean) => void,
) {
  const started = useRef(false);
  useEffect(() => {
    if (!config?.enabled || started.current) return;
    started.current = true;
    // A primeira identidade já veio com a configuração; as próximas são pedidas ao servidor.
    let first: string | null = config.identity;
    const getIdentity = async () => {
      if (first) {
        const token = first;
        first = null;
        return token;
      }
      const next = await fetchSupportConfig();
      if (!next.enabled) throw new Error("Chat indisponível.");
      return next.identity;
    };
    const ready = () =>
      window.TendiDeskWebchat?.init({ getIdentity, onUnread, onOpenChange: onOpen });
    if (window.TendiDeskWebchat) {
      ready();
      return;
    }
    window.addEventListener("tendidesk:webchat-ready", ready, { once: true });
    const script = document.createElement("script");
    script.src = `${SCRIPT_ORIGIN}/webchat.js`;
    script.async = true;
    script.setAttribute("data-tendi-key", config.publicKey);
    script.setAttribute("data-mode", "embedded");
    document.body.appendChild(script);
  }, [config, onUnread, onOpen]);
}

export function SupportChatButton() {
  const config = useQuery({
    queryKey: SUPPORT_CHAT_KEY,
    queryFn: fetchSupportConfig,
    enabled: isSupabaseConfigured(),
    // Plano, liberação e chat ligado são relidos a cada carregamento do painel.
    staleTime: 0,
    retry: false,
  });
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  useWidget(config.data, setUnread, setOpen);

  // Chat desligado na Central (ou plano sem suporte): some e fecha a gaveta.
  const enabled = config.data?.enabled === true;
  useEffect(() => {
    if (!enabled) window.TendiDeskWebchat?.close();
  }, [enabled]);
  if (!enabled) return null;

  const label = unread
    ? `Suporte da Shopconect, ${unread} mensage${unread > 1 ? "ns" : "m"} nova${unread > 1 ? "s" : ""}`
    : "Suporte da Shopconect";
  return (
    <button
      type="button"
      onClick={() => window.TendiDeskWebchat?.toggle()}
      aria-label={label}
      aria-expanded={open}
      title="Suporte"
      className="relative inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-slate-700 shadow-xs hover:bg-secondary"
    >
      <MessageCircle className="size-4" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="absolute -right-1.5 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[#0b1220] px-1 text-[11px] font-bold leading-5 text-white"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </button>
  );
}

/** Qualquer falha do suporte some com o ícone; o painel do lojista nunca cai por causa dele. */
class SupportBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error("[suporte] ícone desligado por erro:", error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function SafeSupportChatButton() {
  return (
    <SupportBoundary>
      <SupportChatButton />
    </SupportBoundary>
  );
}
