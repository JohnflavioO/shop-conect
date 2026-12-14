import type { SupabaseClient } from "@supabase/supabase-js";
import {
  storeSituation,
  type Campaign,
  type StoreHistory,
  type StoreSituation,
} from "@/lib/campaigns";

export const CAMPAIGN_COLUMNS =
  "id,format,status,title,body,cta_label,link,image_url,image_alt,plan_ids,store_statuses,starts_at,ends_at,priority,dismissible,max_impressions_per_store";

/** Plano e situação atuais da loja, lidos com a chave de serviço. */
export async function loadStoreAudience(
  admin: SupabaseClient,
  storeId: string,
  now: Date,
): Promise<{ planId: string | null; situation: StoreSituation | null }> {
  const [store, sub] = await Promise.all([
    admin.from("stores").select("status").eq("id", storeId).maybeSingle(),
    admin
      .from("store_subscriptions")
      .select("plan_id,status,trial_ends_at")
      .eq("store_id", storeId)
      .maybeSingle(),
  ]);
  const s = sub.data as {
    plan_id: string | null;
    status: string;
    trial_ends_at: string | null;
  } | null;
  return {
    planId: s?.plan_id ?? null,
    situation: storeSituation(store.data as { status: string } | null, s, now),
  };
}

/** Campanhas publicadas ainda não vencidas. */
export async function loadLiveCampaigns(admin: SupabaseClient, now: Date): Promise<Campaign[]> {
  const { data, error } = await admin
    .from("panel_campaigns")
    .select(CAMPAIGN_COLUMNS)
    .eq("status", "published")
    .gt("ends_at", now.toISOString());
  if (error) throw new Error(error.message);
  return (data ?? []) as Campaign[];
}

/** Exibições e fechamentos desta loja nas campanhas em jogo. */
export async function loadStoreHistory(
  admin: SupabaseClient,
  storeId: string,
  campaignIds: string[],
): Promise<StoreHistory> {
  if (!campaignIds.length) return { impressions: {}, dismissed: new Set() };
  const { data, error } = await admin
    .from("panel_campaign_events")
    .select("campaign_id,kind,created_at")
    .eq("store_id", storeId)
    .in("campaign_id", campaignIds)
    .in("kind", ["impression", "dismiss"]);
  if (error) throw new Error(error.message);
  const impressions: Record<string, number> = {};
  const dismissed = new Set<string>();
  const lastImpression: Record<string, string> = {};
  for (const row of (data ?? []) as Array<{
    campaign_id: string;
    kind: string;
    created_at?: string;
  }>) {
    if (row.kind === "dismiss") dismissed.add(row.campaign_id);
    else {
      impressions[row.campaign_id] = (impressions[row.campaign_id] ?? 0) + 1;
      const at = row.created_at;
      const prev = lastImpression[row.campaign_id];
      if (at && (!prev || Date.parse(at) > Date.parse(prev))) lastImpression[row.campaign_id] = at;
    }
  }
  return { impressions, dismissed, lastImpression };
}
