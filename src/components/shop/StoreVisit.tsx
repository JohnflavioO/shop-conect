import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { isPrivatePath, recordStoreEvent } from "@/lib/storeEvents";

/** Conta a visita à loja (uma por aba), fora do painel. */
export function StoreVisit() {
  const inStore = useRouterState({ select: (s) => !isPrivatePath(s.location.pathname) });
  useEffect(() => {
    if (inStore) void recordStoreEvent("visit");
  }, [inStore]);
  return null;
}
