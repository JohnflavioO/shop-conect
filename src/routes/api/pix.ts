import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { paymentPlatformEnv } from "@/server/payments/infinitepay-config";
import { mercadoPagoApp } from "@/server/payments/mercadopago";
import { freshMpAccount } from "@/server/payments/mercadopagoStore";
import {
  buildPixPayment,
  createPixPayment,
  pixIdempotencyKey,
} from "@/server/payments/mercadopagoPix";
import { resolveOrderAccount } from "@/server/payments/storeConnections";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * POST { order_id }: QR do Pix na própria loja, para um pedido do cliente da sessão.
 * Só pedido aguardando pagamento, pela conexão Mercado Pago gravada no pedido e com o Pix
 * ligado pela loja. Nunca outra conta. A confirmação vem pelo aviso do Mercado Pago, como
 * no Checkout Pro.
 */
export const Route = createFileRoute("/api/pix")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
        const publishableKey =
          process.env["SUPABASE_PUBLISHABLE_KEY"] ??
          process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
          "";
        const serviceRoleKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
        if (!url || !publishableKey || !serviceRoleKey)
          return reply({ error: "Pagamento indisponível no momento." }, 503);

        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        if (!token) return reply({ error: "Sessão expirada. Volte ao checkout." }, 401);
        const userClient = createClient(url, publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: auth, error: authError } = await userClient.auth.getUser(token);
        if (authError || !auth.user)
          return reply({ error: "Sessão expirada. Volte ao checkout." }, 401);

        const body = (await request.json().catch(() => ({}))) as { order_id?: unknown };
        const orderId = typeof body.order_id === "string" ? body.order_id : "";
        if (!UUID.test(orderId)) return reply({ error: "Pedido inválido." }, 400);

        const db = createClient(url, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: order, error: orderError } = await db
          .from("orders")
          .select(
            "id,user_id,store_id,status,total,provider,payment_connection_id,customer_name,customer_email,customer_document",
          )
          .eq("id", orderId)
          .maybeSingle();
        if (orderError) return reply({ error: "Não foi possível abrir o pedido." }, 503);
        if (!order || order.user_id !== auth.user.id)
          return reply({ error: "Pedido não encontrado." }, 404);
        if (order.status !== "pending_payment")
          return reply(
            { error: "Este pedido não está aguardando pagamento.", status: order.status },
            409,
          );
        if (order.provider !== "mercadopago" || !order.payment_connection_id)
          return reply({ error: "Pix na página não disponível para este pedido." }, 409);

        try {
          const resolved = await resolveOrderAccount(db, order);
          if (
            !resolved ||
            resolved.provider !== "mercadopago" ||
            resolved.kind !== "connection" ||
            resolved.row.status !== "active"
          )
            return reply({ error: "Pix na página não disponível para este pedido." }, 409);
          const { data: method } = await db
            .from("store_payment_methods")
            .select("method")
            .eq("store_id", order.store_id)
            .eq("connection_id", order.payment_connection_id)
            .eq("method", "pix")
            .maybeSingle();
          if (!method) return reply({ error: "Esta loja não recebe Pix." }, 409);

          const app = mercadoPagoApp();
          if (!app) return reply({ error: "Pagamento indisponível no momento." }, 503);
          const fresh = await freshMpAccount(db, resolved.row, resolved.account, app);
          if (!fresh) return reply({ error: "Pagamento indisponível no momento." }, 503);

          const platform = paymentPlatformEnv();
          if (!platform) return reply({ error: "Pagamento indisponível no momento." }, 503);
          const pix = await createPixPayment(
            fresh.accessToken,
            buildPixPayment(
              {
                id: order.id,
                total: Number(order.total),
                customer_name: order.customer_name,
                customer_email: order.customer_email,
                customer_document: order.customer_document,
              },
              { appBaseUrl: platform.appBaseUrl, connectionId: order.payment_connection_id },
            ),
            pixIdempotencyKey(order.id),
          );
          return reply({
            qr_code: pix.qrCode,
            qr_base64: pix.qrBase64,
            expires_at: pix.expiresAt,
            total: Number(order.total),
          });
        } catch {
          return reply(
            { error: "Não foi possível gerar o Pix agora. Use a outra forma de pagamento." },
            502,
          );
        }
      },
    },
  },
});
