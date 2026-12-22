import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { isPrivatePath, isWhatsAppChat, recordStoreEvent } from "@/lib/storeEvents";

/** Conta a visita à loja (uma por aba) e os cliques em banner e WhatsApp, fora do painel. */
export function StoreVisit() {
  const inStore = useRouterState({ select: (s) => !isPrivatePath(s.location.pathname) });
  useEffect(() => {
    if (inStore) void recordStoreEvent("visit");
  }, [inStore]);
  useEffect(() => {
    // Um só ouvinte cobre todos os templates e botões da loja.
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link) return;
      if (link.dataset["banner"])
        void recordStoreEvent("banner", { bannerId: link.dataset["banner"] });
      if (isWhatsAppChat(link.href)) void recordStoreEvent("whatsapp");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
