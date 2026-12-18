import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { abandonedCartEmail, type CartEmailItem } from "@/lib/cartEmail";
import { storeAddress } from "@/lib/platformHost";

/** Segredos do envio. Sem eles, nada é enviado. */
export function emailEnv() {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  const resendKey = process.env["RESEND_API_KEY"] ?? "";
  const cronSecret = process.env["CRON_SECRET"] ?? "";
  const from = process.env["EMAIL_FROM"] || "nao-responda@shopconect.com.br";
  if (!url || !serviceKey || !resendKey || cronSecret.length < 32) return null;
  return { url, serviceKey, resendKey, cronSecret, from };
}

/** Compara o segredo do agendamento sem vazar o tamanho pelo tempo de resposta. */
export function sameSecret(got: string, expected: string) {
  const a = createHmac("sha256", "cmp").update(got).digest();
  const b = createHmac("sha256", "cmp").update(expected).digest();
  return expected.length > 0 && timingSafeEqual(a, b);
}

/** Assinatura do link de descadastro: só quem recebeu o e-mail consegue sair daquela loja. */
export function unsubscribeToken(user: string, store: string, secret: string) {
  return createHmac("sha256", secret).update(`descadastro|${user}|${store}`).digest("hex");
}

export function validUnsubscribe(user: string, store: string, token: string, secret: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  return timingSafeEqual(
    Buffer.from(token, "hex"),
    Buffer.from(unsubscribeToken(user, store, secret), "hex"),
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

type BatchRow = {
  user_id: string;
  store_id: string;
  email: string;
  name: string | null;
  items: CartEmailItem[];
  updated_at: string;
  store_name: string;
  store_slug: string;
};

/** Até 40 e-mails por rodada (a rodada é de hora em hora), um de cada vez. */
const BATCH = 40;

export async function sendAbandonedCartEmails(env: NonNullable<ReturnType<typeof emailEnv>>) {
  const db = createClient(env.url, env.serviceKey, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("abandoned_cart_email_batch", { p_limit: BATCH });
  if (error) throw new Error("Não foi possível ler os carrinhos.");
  let sent = 0;
  let failed = 0;
  for (const row of (data ?? []) as BatchRow[]) {
    const storeUrl = `https://${storeAddress(row.store_slug)}`;
    const unsubscribeUrl = `${storeUrl}/api/public/descadastrar?u=${row.user_id}&s=${row.store_id}&t=${unsubscribeToken(row.user_id, row.store_id, env.cronSecret)}`;
    const email = abandonedCartEmail({
      storeName: row.store_name,
      storeUrl,
      customerName: row.name,
      items: Array.isArray(row.items) ? row.items : [],
      unsubscribeUrl,
    });
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        // O nome da loja aparece como remetente; aspas e sinais saem para não quebrar o cabeçalho.
        from: `${row.store_name.replace(/["<>\r\n]/g, "").trim() || "Loja"} <${env.from}>`,
        to: [row.email],
        subject: email.subject,
        html: email.html,
        text: email.text,
        headers: {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    }).catch(() => null);
    if (response?.ok) {
      await db.rpc("mark_abandoned_cart_emailed", {
        p_user: row.user_id,
        p_store: row.store_id,
        p_updated_at: row.updated_at,
      });
      sent++;
    } else {
      failed++;
      // Limite do serviço de e-mail: para e tenta na próxima rodada.
      if (response?.status === 429) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  return { sent, failed };
}
