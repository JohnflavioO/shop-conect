import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { legacyInfinitePayAccount, paymentPlatformEnv } from "@/server/payments/infinitepay-config";
import { connectInfinitePay } from "@/server/payments/connectInfinitePay";
import { CredentialsKeyMissingError } from "@/server/payments/credentials";
import {
  credentialsOf,
  legacyAllowed,
  pagarmeAccountFrom,
  type ConnectionRow,
} from "@/server/payments/storeConnections";
import { connectPagarme, stoneWebhookUrl } from "@/server/payments/connectPagarme";
import { connectC6 } from "@/server/payments/connectC6";
import { authorizeUrl, mercadoPagoApp, signState } from "@/server/payments/mercadopago";

/**
 * Meios de pagamento da LOJA de quem está no painel (vendas -> conta do lojista).
 * GET: conexões da loja (só situação, ambiente e final mascarado; nunca a credencial),
 *      formas de pagamento e se a loja já pode vender.
 * POST {action:"disconnect", connectionId}: desconecta (só dono/admin da loja). Pedidos já
 *      criados continuam confirmando com a conexão deles.
 * A loja vem só da sessão (my_admin_store_id), nunca do corpo do pedido.
 */
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function storeAdmin(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return { error: reply({ error: "Autenticação necessária." }, 401) };
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ?? "";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
  if (!url || !key || !serviceKey)
    return { error: reply({ error: "Servidor não configurado." }, 503) };
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const user = createClient(url, key, {
    ...options,
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data, error } = await user.auth.getUser(token);
  if (error || !data.user) return { error: reply({ error: "Sessão inválida." }, 401) };
  const { data: storeId, error: storeError } = await user.rpc("my_admin_store_id");
  if (storeError || typeof storeId !== "string")
    return { error: reply({ error: "Acesso restrito a quem administra a loja." }, 403) };
  const { data: allowed } = await user.rpc("is_store_admin", { p_store: storeId });
  if (allowed !== true)
    return { error: reply({ error: "Acesso restrito a quem administra a loja." }, 403) };
  return { storeId, actorId: data.user.id, admin: createClient(url, serviceKey, options) };
}

export const Route = createFileRoute("/api/admin/payment-settings")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await storeAdmin(request);
        if ("error" in ctx) return ctx.error;
        const [connections, methods] = await Promise.all([
          ctx.admin
            .from("store_payment_connections")
            .select(
              "id,provider,environment,status,source,account_label,secret_last4,created_at,status_changed_at",
            )
            .eq("store_id", ctx.storeId)
            .order("created_at", { ascending: false }),
          ctx.admin
            .from("store_payment_methods")
            .select("method,connection_id")
            .eq("store_id", ctx.storeId),
        ]);
        if (connections.error || methods.error)
          return reply({ error: "Não foi possível consultar os meios de pagamento." }, 503);
        const list = connections.data ?? [];
        const active = list.filter((c) => c.status === "active");
        const covered = (methods.data ?? []).filter((m) =>
          active.some((c) => c.id === m.connection_id),
        );
        // Transição (sai no PR 1b): a Bewê ainda vende pela configuração antiga até migrar.
        const legacy =
          legacyAllowed(ctx.storeId, list.length > 0) && legacyInfinitePayAccount() !== null;
        // Endereço do aviso de cada Stone ativa, para o lojista colar no painel da Pagar.me.
        const platform = paymentPlatformEnv();
        const webhookUrls: Record<string, string> = {};
        const stone = active.filter((c) => c.provider === "pagarme").map((c) => c.id);
        if (platform && stone.length) {
          const { data: rows } = await ctx.admin
            .from("store_payment_connections")
            .select(
              "id,store_id,provider,environment,status,credentials_ciphertext,credentials_iv,credentials_tag,credentials_key_version",
            )
            .in("id", stone);
          for (const row of (rows ?? []) as ConnectionRow[]) {
            try {
              const account = pagarmeAccountFrom(credentialsOf(row));
              if (account)
                webhookUrls[row.id] = stoneWebhookUrl(
                  platform.appBaseUrl,
                  row.id,
                  account.webhookToken,
                );
            } catch {
              // Sem a chave do servidor: a tela só não mostra o endereço.
            }
          }
        }
        return reply({
          canSell: covered.length > 0 || legacy,
          legacyTransition: legacy,
          webhookUrls,
          mercadoPagoAvailable: mercadoPagoApp() !== null,
          connections: list,
          methods: methods.data ?? [],
        });
      },
      POST: async ({ request }) => {
        const ctx = await storeAdmin(request);
        if ("error" in ctx) return ctx.error;
        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (body?.["action"] === "mercadopago-authorize") {
          const platform = paymentPlatformEnv();
          const app = mercadoPagoApp();
          if (!platform || !app)
            return reply({ error: "Mercado Pago ainda não está disponível." }, 503);
          try {
            const state = signState({ storeId: ctx.storeId, actorId: ctx.actorId });
            return reply({ url: authorizeUrl(app, platform.appBaseUrl, state) });
          } catch (e) {
            if (e instanceof CredentialsKeyMissingError)
              return reply({ error: "Pagamentos ainda não liberados no servidor." }, 503);
            throw e;
          }
        }
        if (body?.["action"] === "connect-pagarme") {
          if (body["confirmOwner"] !== true)
            return reply({ error: "Confirme que a conta Stone/Pagar.me é da sua loja." }, 400);
          const platform = paymentPlatformEnv();
          if (!platform) return reply({ error: "Servidor não configurado." }, 503);
          try {
            const result = await connectPagarme(
              ctx.admin,
              {
                storeId: ctx.storeId,
                actorId: ctx.actorId,
                secretKey: typeof body["secretKey"] === "string" ? body["secretKey"] : "",
                methods: Array.isArray(body["methods"])
                  ? body["methods"].filter((m): m is string => typeof m === "string")
                  : [],
              },
              platform,
            );
            return result.ok ? reply(result) : reply({ error: result.error }, result.status);
          } catch (e) {
            if (e instanceof CredentialsKeyMissingError)
              return reply({ error: "Pagamentos ainda não liberados no servidor." }, 503);
            return reply({ error: "Não foi possível conectar. Tente de novo." }, 503);
          }
        }
        if (body?.["action"] === "connect-c6") {
          if (body["confirmOwner"] !== true)
            return reply({ error: "Confirme que a conta C6 é da sua loja." }, 400);
          const text = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
          const cert = body["certificate"] as Record<string, unknown> | null | undefined;
          const str = (v: unknown) => (typeof v === "string" ? v : "");
          try {
            const result = await connectC6(ctx.admin, {
              storeId: ctx.storeId,
              actorId: ctx.actorId,
              environment: text("environment"),
              clientId: text("clientId"),
              clientSecret: text("clientSecret"),
              pixKey: text("pixKey"),
              certificate:
                cert?.["kind"] === "pem"
                  ? { kind: "pem", cert: str(cert["cert"]), key: str(cert["key"]) }
                  : cert?.["kind"] === "pfx"
                    ? {
                        kind: "pfx",
                        pfxBase64: str(cert["pfxBase64"]),
                        passphrase: str(cert["passphrase"]),
                      }
                    : null,
            });
            return result.ok ? reply(result) : reply({ error: result.error }, result.status);
          } catch (e) {
            if (e instanceof CredentialsKeyMissingError)
              return reply({ error: "Pagamentos ainda não liberados no servidor." }, 503);
            return reply({ error: "Não foi possível conectar. Tente de novo." }, 503);
          }
        }
        if (body?.["action"] === "connect-infinitepay") {
          if (body["confirmOwner"] !== true)
            return reply({ error: "Confirme que a conta InfinitePay é da sua loja." }, 400);
          const platform = paymentPlatformEnv();
          if (!platform) return reply({ error: "Servidor não configurado." }, 503);
          try {
            const result = await connectInfinitePay(
              ctx.admin,
              {
                storeId: ctx.storeId,
                actorId: ctx.actorId,
                tag: typeof body["tag"] === "string" ? body["tag"] : "",
              },
              platform,
            );
            if (result.ok) return reply(result);
            return reply(
              {
                error:
                  result.reason === "invalid_tag"
                    ? "InfiniteTag inválida. Use o nome da sua conta, como aparece no app ($sualoja)."
                    : result.reason === "checkout_not_enabled"
                      ? "A InfinitePay recusou essa InfiniteTag. Confira o nome no app da InfinitePay e se o Checkout está liberado na sua conta."
                      : "Não foi possível salvar a conexão. Tente de novo.",
              },
              result.reason === "save_failed" ? 503 : 400,
            );
          } catch (e) {
            if (e instanceof CredentialsKeyMissingError)
              return reply({ error: "Pagamentos ainda não liberados no servidor." }, 503);
            return reply({ error: "Não foi possível conectar. Tente de novo." }, 503);
          }
        }
        if (body?.["action"] !== "disconnect") return reply({ error: "Ação inválida." }, 400);
        const connectionId = typeof body["connectionId"] === "string" ? body["connectionId"] : "";
        if (!UUID.test(connectionId)) return reply({ error: "Conexão inválida." }, 400);
        const { data, error } = await ctx.admin.rpc("store_payment_disconnect", {
          p_store: ctx.storeId,
          p_connection: connectionId,
          p_actor: ctx.actorId,
        });
        if (error) return reply({ error: "Não foi possível desconectar." }, 503);
        if (data !== true) return reply({ error: "Conexão não encontrada ou já desligada." }, 404);
        return reply({ ok: true });
      },
    },
  },
});
