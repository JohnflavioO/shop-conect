import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { sumByProduct } from "@/lib/quoteItems";
import { loadCarrierConnection, storeCarrierQuoter } from "@/server/shipping/storeCarriers";
import { loadStoreShipping, quoteStore, type CartLine } from "@/server/shipping/storeShipping";

type Product = {
  id: string;
  name: string;
  store_id: string;
  product_prices:
    | { customer_price: number | string | null }
    | { customer_price: number | string | null }[]
    | null;
  weight_kg: number | string | null;
  height_cm: number | string | null;
  width_cm: number | string | null;
  length_cm: number | string | null;
};
const digits = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");
const positive = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Cotação de entregas da LOJA dos produtos (retirada, entrega própria e, só na Bewê durante a
 * transição, transportadoras). Não exige login. O preço final é conferido ao criar o pedido.
 */
export const Route = createFileRoute("/api/shipping")({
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
          return Response.json(
            { error: "Serviço de frete não configurado no servidor." },
            { status: 503 },
          );
        const sessionToken = (request.headers.get("authorization") ?? "").replace(
          /^Bearer\s+/i,
          "",
        );
        if (sessionToken) {
          const user = createClient(url, publishableKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data: auth, error } = await user.auth.getUser(sessionToken);
          if (error || !auth.user)
            return Response.json({ error: "Sessão inválida." }, { status: 401 });
        }
        const body = (await request.json().catch(() => null)) as {
          cep?: unknown;
          items?: unknown;
          discount?: unknown;
        } | null;
        // CEP vazio: o cliente só quer ver a retirada.
        const cep = digits(body?.cep);
        if (cep && cep.length !== 8)
          return Response.json({ error: "Informe um CEP de destino válido." }, { status: 400 });
        if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 50)
          return Response.json({ error: "Carrinho inválido para cotação." }, { status: 400 });
        const lines = body.items.map((item) => {
          const row = item as { product_id?: unknown; qty?: unknown };
          return {
            id: typeof row.product_id === "string" ? row.product_id : "",
            qty: Number(row.qty),
          };
        });
        const requested = lines.some((i) => !Number.isInteger(i.qty)) ? lines : sumByProduct(lines);
        if (
          requested.some(
            (i) =>
              !/^[0-9a-f-]{36}$/i.test(i.id) ||
              !Number.isInteger(i.qty) ||
              i.qty < 1 ||
              i.qty > 999,
          )
        )
          return Response.json({ error: "Produtos ou quantidades inválidos." }, { status: 400 });

        const db = createClient(url, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const ids = [...new Set(requested.map((i) => i.id))];
        const { data: products, error: productsError } = await db
          .from("products")
          .select(
            "id,name,store_id,weight_kg,height_cm,width_cm,length_cm,product_prices(customer_price)",
          )
          .in("id", ids)
          .eq("status", "published");
        if (productsError || !products || products.length !== ids.length)
          return Response.json(
            { error: "Não foi possível validar os produtos do carrinho." },
            { status: 400 },
          );
        const storeIds = new Set((products as Product[]).map((p) => p.store_id));
        if (storeIds.size !== 1)
          return Response.json(
            { error: "O carrinho tem produtos de lojas diferentes. Finalize uma loja por vez." },
            { status: 400 },
          );
        const storeId = [...storeIds][0]!;

        // Limite por cliente (IP) e loja: protege a conta da transportadora.
        const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || "sem-ip";
        const { data: allowed } = await db.rpc("shipping_quote_allow", {
          p_key: `quote:${storeId}:${ip}`,
          p_limit: 30,
          p_window_seconds: 60,
        });
        if (allowed === false)
          return Response.json(
            { error: "Muitas cotações seguidas. Aguarde um minuto e tente de novo." },
            { status: 429 },
          );

        const byId = new Map((products as Product[]).map((p) => [p.id, p]));
        const cart: CartLine[] = requested.map((item) => {
          const p = byId.get(item.id)!;
          const price = positive(
            Array.isArray(p.product_prices)
              ? p.product_prices[0]?.customer_price
              : p.product_prices?.customer_price,
          );
          return {
            id: p.id,
            qty: item.qty,
            price,
            weight: positive(p.weight_kg) || null,
            height: positive(p.height_cm) || null,
            width: positive(p.width_cm) || null,
            length: positive(p.length_cm) || null,
          };
        });
        const productsSubtotal = Number(cart.reduce((s, l) => s + l.price * l.qty, 0).toFixed(2));
        // Desconto já escolhido no checkout (pontos): só serve para mostrar o frete grátis /
        // pedido mínimo certo; o servidor confere de novo ao criar o pedido.
        const discount = Math.min(Math.max(Number(body?.discount) || 0, 0), productsSubtotal);
        const subtotal = Number((productsSubtotal - discount).toFixed(2));

        try {
          const config = await loadStoreShipping(db, storeId);
          const carrier = cep ? await loadCarrierConnection(db, storeId) : null;
          const quote = await quoteStore({
            db,
            storeId,
            config,
            cep,
            lines: cart,
            subtotal,
            secret: process.env["SHIPPING_QUOTE_SECRET"] || serviceRoleKey,
            carrierQuoter: carrier ? storeCarrierQuoter(db, carrier) : null,
          });
          const anyMethod =
            config.methods.some((m) => m.enabled) ||
            config.carrierConnected === true ||
            quote.carriers !== "not_configured";
          return Response.json({
            options: quote.options.map((o) => ({
              id: o.id,
              kind: o.kind,
              provider: o.provider,
              service: o.service,
              price: o.price,
              original_price: o.originalPrice,
              delivery_days: o.deliveryDays,
              estimated_date: o.estimatedDate,
              description: o.description,
              requires_cpf: o.requiresCpf,
              requires_plate: o.requiresPlate,
              quote_token: o.quoteToken,
            })),
            products_subtotal: productsSubtotal,
            providers: {
              melhor_envio: quote.carriers,
              pickup: config.methods.some((m) => m.kind === "pickup" && m.enabled)
                ? "ready"
                : "disabled",
            },
            notices: [
              ...(!anyMethod
                ? ["Esta loja ainda não configurou as entregas. Tente mais tarde."]
                : []),
              ...quote.notices.map((n) => n.message),
              ...(anyMethod && !quote.options.length && cep
                ? ["Esta loja não entrega neste CEP."]
                : []),
            ],
          });
        } catch (error) {
          console.error("shipping quote failed", error instanceof Error ? error.message : error);
          return Response.json({ error: "Falha ao consultar opções de frete." }, { status: 502 });
        }
      },
    },
  },
});
