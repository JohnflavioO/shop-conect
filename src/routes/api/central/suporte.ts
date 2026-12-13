import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reply, requestUser, siteOrigin } from "@/server/billing/context";
import { buildClaims, signIdentity, TENDIDESK_ORIGIN } from "@/server/support/supportChat";

/**
 * Central > Suporte (só o super admin).
 * GET: configuração do chat, estado da conexão e se o segredo está na Vercel (nunca o segredo).
 * POST {action:"save", enabled, test_mode, widget_public_key, async_channel}
 *      {action:"test"}: confere no TendiDesk se o widget existe, exige identidade assinada e
 *      aceita a assinatura desta Shopconect (token de teste que não abre conversa).
 * Não existe campo de script: o script é sempre o de https://tendidesk.com.br.
 */

const KEY_RE = /^[0-9a-f]{32}$/;

async function platformAdmin(request: Request) {
  const ctx = await requestUser(request);
  if ("error" in ctx) return ctx;
  const { data, error } = await ctx.user.rpc("is_platform_admin");
  if (error || data !== true)
    return { error: reply({ error: "Acesso restrito ao administrador da plataforma." }, 403) };
  return ctx;
}

const secret = () => process.env["TENDIDESK_WEBCHAT_SECRET"] ?? "";

async function current(db: SupabaseClient) {
  const { data, error } = await db
    .from("support_chat_settings")
    .select(
      "enabled,test_mode,widget_public_key,connection_status,connection_checked_at,connection_error,async_channel,updated_at",
    )
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { ...(data ?? {}), secretConfigured: secret().length >= 43 };
}

/** Testa a conexão de ponta a ponta sem criar conversa (create:false). */
export async function testConnection(
  publicKey: string,
  origin: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!KEY_RE.test(publicKey)) return { ok: false, error: "Chave pública inválida." };
  const key = secret();
  if (key.length < 43) return { ok: false, error: "TENDIDESK_WEBCHAT_SECRET não está na Vercel." };
  try {
    const config = await fetcher(`${TENDIDESK_ORIGIN}/api/webchat/${publicKey}`, {
      cache: "no-store",
    });
    if (!config.ok) return { ok: false, error: "Widget não encontrado ou desligado no TendiDesk." };
    const body = (await config.json()) as { signed?: boolean };
    if (body.signed !== true)
      return { ok: false, error: "O widget não exige identidade assinada no TendiDesk." };
    const now = new Date();
    const claims = buildClaims({
      decision: {
        show: true,
        humanAllowed: false,
        status: "ativa",
        tags: ["origem:teste-central"],
      },
      publicKey,
      userId: "teste-de-conexao-da-central",
      userName: "Teste de conexão",
      store: { name: "Teste", slug: "teste" },
      planName: null,
      role: "admin",
      asyncChannel: "Teste.",
      now,
    });
    const start = await fetcher(`${TENDIDESK_ORIGIN}/api/webchat/${publicKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ identity: signIdentity(key, claims), create: false }),
    });
    if (start.status === 403)
      return { ok: false, error: `Origem ${origin} não permitida no widget.` };
    if (start.status === 401)
      return { ok: false, error: "O TendiDesk recusou a assinatura: confira o segredo na Vercel." };
    if (!start.ok) return { ok: false, error: `O TendiDesk respondeu ${start.status}.` };
    return { ok: true };
  } catch {
    return { ok: false, error: "Não foi possível falar com o TendiDesk." };
  }
}

export const Route = createFileRoute("/api/central/suporte")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        return reply(await current(ctx.admin));
      },
      POST: async ({ request }) => {
        const ctx = await platformAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const action = body?.["action"];
        if (action === "save") {
          const key =
            typeof body?.["widget_public_key"] === "string" ? body["widget_public_key"].trim() : "";
          const asyncChannel =
            typeof body?.["async_channel"] === "string" ? body["async_channel"].trim() : "";
          if (key && !KEY_RE.test(key))
            return reply({ error: "Chave pública inválida: 32 caracteres hexadecimais." }, 400);
          if (asyncChannel.length < 10 || asyncChannel.length > 500)
            return reply({ error: "Descreva o canal assíncrono (10 a 500 caracteres)." }, 400);
          const before = await current(ctx.admin);
          const keyChanged =
            (before as { widget_public_key?: string | null }).widget_public_key !== (key || null);
          const { error } = await ctx.admin
            .from("support_chat_settings")
            .update({
              enabled: body?.["enabled"] === true,
              test_mode: body?.["test_mode"] !== false,
              widget_public_key: key || null,
              async_channel: asyncChannel,
              // Chave nova precisa ser testada de novo antes de o chat aparecer.
              ...(keyChanged
                ? {
                    connection_status: "unverified",
                    connection_error: null,
                    connection_checked_at: null,
                  }
                : {}),
              updated_by: ctx.auth.id,
              updated_at: new Date().toISOString(),
            })
            .eq("id", true);
          if (error) return reply({ error: "Não foi possível salvar." }, 500);
          return reply(await current(ctx.admin));
        }
        if (action === "test") {
          const before = (await current(ctx.admin)) as { widget_public_key?: string | null };
          const result = await testConnection(before.widget_public_key ?? "", siteOrigin(request));
          await ctx.admin
            .from("support_chat_settings")
            .update({
              connection_status: result.ok ? "ok" : "error",
              connection_error: result.ok ? null : result.error.slice(0, 300),
              connection_checked_at: new Date().toISOString(),
            })
            .eq("id", true);
          return reply({ ...(await current(ctx.admin)), test: result });
        }
        return reply({ error: "Ação desconhecida." }, 400);
      },
    },
  },
});
