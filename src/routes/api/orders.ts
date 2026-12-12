import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { checkoutFor, type CheckoutProvider } from "@/server/payments/checkout-provider";
import { paymentPlatformEnv } from "@/server/payments/infinitepay-config";
import { resolveCheckoutAccount } from "@/server/payments/storeConnections";
import { sumByProduct } from "@/lib/quoteItems";
import { loyaltyError } from "@/lib/loyalty";
import {
  checkClosingOption,
  loadStoreShipping,
  readQuote,
  shippingSnapshot,
  type StoreShipping,
} from "@/server/shipping/storeShipping";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clean = (value: unknown, max = 200) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const normalizeBrazilianPhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("55")) return `+${digits}`;
  if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
  return value;
};

export const Route = createFileRoute("/api/orders")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"] ?? "";
        const publishableKey =
          process.env["SUPABASE_PUBLISHABLE_KEY"] ??
          process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
          "";
        const serviceRoleKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
        const platform = paymentPlatformEnv();
        if (!url || !publishableKey || !serviceRoleKey || !platform)
          return Response.json(
            { error: "Criação de pedidos não configurada no servidor." },
            { status: 503 },
          );
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        if (!token)
          return Response.json(
            { error: "Entre na sua conta antes de finalizar." },
            { status: 401 },
          );
        const userClient = createClient(url, publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: auth, error: authError } = await userClient.auth.getUser(token);
        if (authError || !auth.user)
          return Response.json({ error: "Sessão inválida." }, { status: 401 });
        const body = (await request.json().catch(() => null)) as {
          items?: unknown;
          idempotency_key?: unknown;
          customer?: { name?: unknown; document?: unknown; email?: unknown; phone?: unknown };
          address?: {
            cep?: unknown;
            street?: unknown;
            number?: unknown;
            complement?: unknown;
            district?: unknown;
            city?: unknown;
            state?: unknown;
          };
          shipping?: { provider?: unknown; service?: unknown; quote_token?: unknown };
          pickup_authorization?: { name?: unknown; cpf?: unknown; plate?: unknown } | null;
          loyalty_points?: unknown;
        } | null;
        if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 50)
          return Response.json({ error: "Itens do pedido inválidos." }, { status: 400 });
        const items = body.items.map((item) => {
          const row = item as { product_id?: unknown; qty?: unknown; color?: unknown };
          // Cor é opcional; o banco confere se o produto exige e se ela está disponível.
          const color = typeof row.color === "string" ? row.color.trim() : null;
          return { product_id: row.product_id, qty: row.qty, color: color || null };
        });
        if (
          items.some(
            (item) =>
              typeof item.product_id !== "string" ||
              !UUID.test(item.product_id) ||
              !Number.isInteger(item.qty) ||
              Number(item.qty) < 1 ||
              Number(item.qty) > 999 ||
              (item.color !== null && item.color.length > 40),
          )
        )
          return Response.json({ error: "Revise os produtos e quantidades." }, { status: 400 });
        const selectedShipping = body?.shipping;
        if (
          !selectedShipping ||
          typeof selectedShipping.provider !== "string" ||
          typeof selectedShipping.service !== "string" ||
          typeof selectedShipping.quote_token !== "string"
        )
          return Response.json(
            { error: "Selecione uma modalidade de frete calculada antes de pagar." },
            { status: 400 },
          );
        const isPickup = selectedShipping.provider === "pickup";
        const pickupAuthorization = {
          name: clean(body?.pickup_authorization?.name, 120),
          cpf: clean(body?.pickup_authorization?.cpf, 20).replace(/\D/g, ""),
          plate: clean(body?.pickup_authorization?.plate, 10)
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, ""),
        };
        if (isPickup && !pickupAuthorization.name)
          return Response.json(
            { error: "Para retirada, informe o nome completo de quem vai retirar." },
            { status: 400 },
          );
        if (!isPickup && body?.pickup_authorization)
          return Response.json(
            { error: "Dados de retirada não se aplicam a esta forma de entrega." },
            { status: 400 },
          );
        // Assinatura confere aqui; loja, preço, carrinho e validade conferem depois.
        const quote = readQuote(
          selectedShipping.quote_token,
          process.env["SHIPPING_QUOTE_SECRET"] || serviceRoleKey,
        );
        if (
          !quote ||
          quote.provider !== selectedShipping.provider ||
          quote.service !== selectedShipping.service
        )
          return Response.json(
            { error: "Cotação inválida. Calcule o frete de novo.", code: "quote_invalid" },
            { status: 400 },
          );
        // A cotação é por produto: cores do mesmo produto somam.
        const requested = sumByProduct(
          items.map((item) => ({ id: String(item.product_id), qty: Number(item.qty) })),
        );
        const cep = clean(body?.address?.cep, 12).replace(/[^0-9]/g, "");
        // Entrega (própria ou transportadora) exige endereço completo; retirada não.
        if (
          !isPickup &&
          (cep.length !== 8 ||
            !clean(body?.address?.street) ||
            !clean(body?.address?.number) ||
            !clean(body?.address?.district) ||
            !clean(body?.address?.city) ||
            clean(body?.address?.state).length !== 2)
        )
          return Response.json(
            { error: "Para entrega, informe o endereço completo com CEP." },
            { status: 400 },
          );
        const idempotencyKey =
          typeof body?.idempotency_key === "string" && UUID.test(body.idempotency_key)
            ? body.idempotency_key
            : crypto.randomUUID();
        const db = createClient(url, serviceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        // Pagamento da LOJA dos produtos: a venda cai na conta do lojista dela. Loja sem
        // conexão ativa não vende (nunca usa a conta de outra loja como reserva).
        const { data: firstProduct } = await db
          .from("products")
          .select("store_id")
          .eq("id", String(items[0]!.product_id))
          .maybeSingle();
        const storeId = (firstProduct as { store_id?: string } | null)?.store_id ?? "";
        if (!storeId)
          return Response.json({ error: "Revise os produtos do carrinho." }, { status: 400 });
        // Loja de demonstração não vende (o banco também recusa o pedido).
        const storeRow = await db.from("stores").select("demo").eq("id", storeId).maybeSingle();
        if ((storeRow.data as { demo?: boolean } | null)?.demo === true)
          return Response.json(
            { error: "Esta é uma loja de demonstração e não vende." },
            { status: 403 },
          );
        // Entregas da LOJA: CPF e placa na retirada só quando a loja exige.
        let shippingConfig: StoreShipping;
        try {
          shippingConfig = await loadStoreShipping(db, storeId);
        } catch {
          return Response.json(
            { error: "Entregas indisponíveis no momento. Tente de novo em instantes." },
            { status: 503 },
          );
        }
        if (isPickup) {
          const { pickupRequireCpf, pickupRequirePlate } = shippingConfig.settings;
          const cpfOk = /^[0-9]{11}$/.test(pickupAuthorization.cpf);
          const plateOk = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$|^[A-Z]{3}[0-9]{4}$/.test(
            pickupAuthorization.plate,
          );
          if ((pickupRequireCpf && !cpfOk) || (pickupAuthorization.cpf && !cpfOk))
            return Response.json(
              { error: "Para retirada, informe um CPF válido de quem vai retirar." },
              { status: 400 },
            );
          if ((pickupRequirePlate && !plateOk) || (pickupAuthorization.plate && !plateOk))
            return Response.json(
              { error: "Para retirada, informe a placa do veículo." },
              { status: 400 },
            );
        }
        let payment: CheckoutProvider;
        try {
          const resolved = await resolveCheckoutAccount(db, storeId);
          if (!resolved)
            return Response.json(
              {
                error:
                  "Esta loja ainda não ativou o pagamento online. Fale com a loja para concluir a compra.",
              },
              { status: 409 },
            );
          payment = checkoutFor(platform, resolved, db);
        } catch {
          return Response.json(
            { error: "Pagamento indisponível no momento. Tente de novo em instantes." },
            { status: 503 },
          );
        }
        const { data: orderId, error: createError } = await db.rpc("create_order", {
          p_user_id: auth.user.id,
          p_idempotency_key: idempotencyKey,
          p_items: items,
        });
        if (createError || typeof orderId !== "string") {
          return Response.json(
            {
              error:
                createError?.code === "23514"
                  ? "Um produto está indisponível, sem estoque ou teve seu preço alterado. Revise o carrinho."
                  : "Não foi possível criar o pedido. Confira os produtos, preços e estoque.",
            },
            { status: 400 },
          );
        }
        // Clube de pontos (da loja do pedido): o banco valida saldo, limite e elegibilidade e distribui o desconto nos itens.
        // Idempotente: numa nova tentativa com a mesma chave, devolve o que já foi aplicado.
        const loyaltyPoints =
          Number.isInteger(body?.loyalty_points) &&
          Number(body?.loyalty_points) > 0 &&
          Number(body?.loyalty_points) <= 10_000_000
            ? Number(body?.loyalty_points)
            : 0;
        if (loyaltyPoints > 0) {
          // Clube só nas lojas cujo plano inclui.
          const order = await db.from("orders").select("store_id").eq("id", orderId).maybeSingle();
          const storeId = (order.data as { store_id?: string } | null)?.store_id ?? "";
          const features = await db.rpc("store_features", { p_store: storeId }).maybeSingle();
          const allowed =
            !features.error && (features.data as { loyalty?: boolean } | null)?.loyalty === true;
          if (!allowed)
            return Response.json(
              { error: "O programa de pontos não está disponível nesta loja." },
              { status: 409 },
            );
          const { error: loyaltyErr } = await db.rpc("apply_loyalty_redemption", {
            p_order_id: orderId,
            p_user_id: auth.user.id,
            p_points: loyaltyPoints,
          });
          if (loyaltyErr) {
            const known = loyaltyError(loyaltyErr.message);
            return Response.json(
              {
                error:
                  known?.message ??
                  "Não foi possível usar seus pontos. Tente de novo ou finalize sem pontos.",
              },
              { status: known?.status ?? 503 },
            );
          }
        }
        const { data: order, error: orderError } = await db
          .from("orders")
          .select(
            "id,store_id,total,status,provider,payment_connection_id,provider_checkout_url,shipping_amount,loyalty_points_used,loyalty_discount_amount",
          )
          .eq("id", orderId)
          .eq("user_id", auth.user.id)
          .single();
        if (orderError || !order)
          return Response.json(
            { error: "Pedido criado, mas não foi possível carregar seus dados para pagamento." },
            { status: 503 },
          );
        if (order.status !== "pending_payment")
          return Response.json(
            { error: "Este pedido não está mais aguardando pagamento." },
            { status: 409 },
          );
        // O pedido é da loja cuja conta foi escolhida (um carrinho é sempre de uma loja só).
        if (order.store_id !== storeId)
          return Response.json(
            { error: "O carrinho tem produtos de outra loja. Revise o carrinho." },
            { status: 409 },
          );
        // Subtotal dos produtos já com desconto, antes do frete.
        const subtotalAfterDiscount = Number(
          (Number(order.total) - Number(order.shipping_amount ?? 0)).toFixed(2),
        );
        const closing = checkClosingOption({
          token: quote,
          storeId,
          cep,
          items: requested,
          config: shippingConfig,
          subtotal: subtotalAfterDiscount,
        });
        if (!closing.ok)
          return Response.json(
            { error: closing.error, code: closing.code, price: closing.price },
            { status: closing.status },
          );
        const shippingAmount = Number(closing.trustedPrice.toFixed(2));
        const updatedTotal = Number((subtotalAfterDiscount + shippingAmount).toFixed(2));
        const { data: savedShipping, error: shippingSaveError } = await db
          .from("orders")
          .update({
            shipping_amount: shippingAmount,
            shipping_provider: quote.provider,
            shipping_service: quote.service,
            shipping_quote_token: selectedShipping.quote_token,
            shipping_method_id: closing.option.methodId,
            shipping_snapshot: shippingSnapshot({
              option: closing.option,
              config: shippingConfig,
              originCep: shippingConfig.settings.originCep,
              destinationCep: cep,
            }),
            total: updatedTotal,
            provider_checkout_url: null,
            payment_link_created_at: null,
          })
          .eq("id", order.id)
          .eq("user_id", auth.user.id)
          .eq("status", "pending_payment")
          .select("id")
          .maybeSingle();
        if (shippingSaveError || !savedShipping)
          return Response.json(
            {
              error: "Não foi possível registrar o frete no pedido. Nenhum pagamento foi iniciado.",
            },
            { status: 503 },
          );
        order.total = updatedTotal;
        order.provider_checkout_url = null;
        if (
          order.provider &&
          (order.provider !== payment.name ||
            (order.payment_connection_id ?? null) !== payment.connectionId)
        )
          return Response.json(
            {
              error:
                "Este pedido já está vinculado a outro meio de pagamento. Refaça o carrinho para pagar.",
            },
            { status: 409 },
          );
        if (order.provider_checkout_url)
          return Response.json(
            {
              order_id: order.id,
              checkout_url: order.provider_checkout_url,
              total: Number(order.total),
              loyalty_discount: Number(order.loyalty_discount_amount ?? 0),
            },
            { status: 200 },
          );
        if (!order.provider) {
          const { error: providerError } = await db
            .from("orders")
            .update({
              provider: payment.name,
              provider_order_id: order.id,
              payment_connection_id: payment.connectionId,
            })
            .eq("id", order.id)
            .eq("status", "pending_payment")
            .is("provider", null);
          if (providerError)
            return Response.json(
              { error: "Não foi possível reservar o pedido para pagamento." },
              { status: 503 },
            );
        }

        const { data: orderItems, error: itemsError } = await db
          .from("order_items")
          .select("*")
          .eq("order_id", order.id)
          .order("name_snapshot");
        if (itemsError || !orderItems?.length)
          return Response.json(
            { error: "Não foi possível montar os itens do pagamento." },
            { status: 503 },
          );

        const customer = {
          name:
            clean(body?.customer?.name, 120) || clean(auth.user.user_metadata?.["full_name"], 120),
          document:
            clean(body?.customer?.document, 20) ||
            clean(auth.user.user_metadata?.["cpf"] ?? auth.user.user_metadata?.["cnpj"], 20),
          email: clean(body?.customer?.email, 254) || clean(auth.user.email, 254),
          phone: normalizeBrazilianPhone(
            clean(body?.customer?.phone, 30) || clean(auth.user.user_metadata?.["phone"], 30),
          ),
        };
        if (!customer.name || !customer.document || !customer.email || !customer.phone) {
          return Response.json(
            { error: "Informe nome, CPF/CNPJ, e-mail e telefone para faturamento e contato." },
            { status: 400 },
          );
        }
        const address = {
          cep: clean(body?.address?.cep, 12),
          street: clean(body?.address?.street, 180),
          number: clean(body?.address?.number, 30),
          complement: clean(body?.address?.complement, 100),
          district: clean(body?.address?.district, 100),
          city: clean(body?.address?.city, 100),
          state: clean(body?.address?.state, 2).toUpperCase(),
        };
        const { error: customerDataError } = await db
          .from("orders")
          .update({
            customer_name: customer.name,
            customer_document: customer.document.replace(/\D/g, ""),
            customer_email: customer.email,
            customer_phone: customer.phone,
            shipping_cep: address.cep.replace(/\D/g, ""),
            shipping_street: address.street,
            shipping_number: address.number,
            shipping_complement: address.complement || null,
            shipping_district: address.district,
            shipping_city: address.city,
            shipping_state: address.state,
            pickup_contact_name: isPickup ? pickupAuthorization.name : null,
            pickup_contact_cpf: isPickup ? pickupAuthorization.cpf || null : null,
            pickup_vehicle_plate: isPickup ? pickupAuthorization.plate || null : null,
          })
          .eq("id", order.id)
          .eq("user_id", auth.user.id);
        if (customerDataError)
          return Response.json(
            {
              error:
                "Não foi possível salvar os dados de faturamento e entrega. Seu carrinho foi preservado; tente novamente.",
            },
            { status: 503 },
          );

        let checkoutUrl: string;
        try {
          checkoutUrl = await payment.createCheckout({
            orderId: order.id,
            items: orderItems.map((item) => ({
              name: item.color ? `${item.name_snapshot} (cor ${item.color})` : item.name_snapshot,
              qty: item.qty,
              unitPrice: Number(item.unit_price),
              lineTotal: item.line_total == null ? null : Number(item.line_total),
            })),
            shippingAmount: Number(order.shipping_amount ?? 0),
            expectedTotal: Number(order.total),
            customer,
            address,
          });
        } catch {
          return Response.json(
            {
              error:
                "Não foi possível gerar o checkout. Seu pedido foi preservado; tente novamente.",
            },
            { status: 502 },
          );
        }
        const { error: saveError } = await db
          .from("orders")
          .update({
            provider_checkout_url: checkoutUrl,
            payment_link_created_at: new Date().toISOString(),
          })
          .eq("id", order.id)
          .eq("status", "pending_payment");
        if (saveError)
          return Response.json(
            {
              error:
                "O link foi criado, mas não foi possível registrar o pagamento. Tente novamente; o mesmo pedido será reutilizado.",
            },
            { status: 503 },
          );
        return Response.json(
          {
            order_id: order.id,
            checkout_url: checkoutUrl,
            total: Number(order.total),
            loyalty_discount: Number(order.loyalty_discount_amount ?? 0),
          },
          { status: 201 },
        );
      },
    },
  },
});
