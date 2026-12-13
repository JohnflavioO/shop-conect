import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupportSettings } from "@/server/support/supportChat";

/** Lê, com a chave de serviço, tudo o que decide o chat da loja. Falha = sem chat ou só IA. */
export type Loaded = {
  settings: SupportSettings | null;
  store: { name: string; slug: string; status: string; internal: boolean } | null;
  plan: { name: string; support_ai: boolean | null; support_human_chat: boolean | null } | null;
  subscription: { status: string; trial_ends_at: string | null } | null;
  humanGrant: boolean;
  role: "owner" | "admin" | null;
};

export async function loadSupportContext(
  admin: SupabaseClient,
  storeId: string,
  userId: string,
): Promise<Loaded> {
  const [settings, store, sub, grant, member] = await Promise.all([
    admin
      .from("support_chat_settings")
      .select("enabled,test_mode,widget_public_key,connection_status,async_channel")
      .maybeSingle(),
    admin.from("stores").select("name,slug,status,internal").eq("id", storeId).maybeSingle(),
    admin
      .from("store_subscriptions")
      .select("status,trial_ends_at,plans(name,support_ai,support_human_chat)")
      .eq("store_id", storeId)
      .maybeSingle(),
    admin.rpc("store_feature_granted", { p_store: storeId, p_feature: "support_human_chat" }),
    admin
      .from("store_members")
      .select("role")
      .eq("store_id", storeId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  const subRow = sub.data as {
    status: string;
    trial_ends_at: string | null;
    plans: Loaded["plan"] | Loaded["plan"][] | null;
  } | null;
  const plan = Array.isArray(subRow?.plans) ? (subRow?.plans[0] ?? null) : (subRow?.plans ?? null);
  const role = (member.data as { role?: string } | null)?.role;
  return {
    settings: (settings.data as SupportSettings | null) ?? null,
    store: (store.data as Loaded["store"]) ?? null,
    plan,
    subscription: subRow ? { status: subRow.status, trial_ends_at: subRow.trial_ends_at } : null,
    // Falha ao ler a liberação = sem liberação.
    humanGrant: grant.error ? false : grant.data === true,
    role: role === "owner" || role === "admin" ? role : null,
  };
}
